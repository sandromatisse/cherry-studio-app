import {
  DriveAppDataClient,
  type LocalSessionSummary,
  orderMessages,
  parseSyncSession,
  runSync,
  SYNC_FORMAT,
  SYNC_VERSION,
  type SyncMessage,
  type SyncSession,
  type SyncState,
  type SyncStore,
} from '../core';

/** In-memory Google Drive appDataFolder speaking the REST shapes the client uses. */
function createFakeDrive() {
  const files = new Map<
    string,
    { name: string; content: string; modifiedTime: string; appProperties: Record<string, string> }
  >();
  let clock = 0;
  let next = 0;
  const stamp = () => new Date(Date.UTC(2026, 0, 1) + (clock += 1000)).toISOString();
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const parseMultipart = (body: string) => {
    const sections = body.split('--matisse_sync_boundary').slice(1, 3);
    const [metadata, content] = sections.map((section) =>
      section.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, ''),
    );
    return {
      metadata: JSON.parse(metadata) as { name?: string; appProperties?: Record<string, string> },
      content,
    };
  };
  const view = (id: string) => {
    const file = files.get(id)!;
    return {
      id,
      name: file.name,
      modifiedTime: file.modifiedTime,
      appProperties: file.appProperties,
    };
  };
  const fetchImpl = async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const method = init.method ?? 'GET';
    if (url.pathname === '/drive/v3/files' && method === 'GET')
      return json({ files: [...files.keys()].map(view) });
    const download = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
    if (download && method === 'GET')
      return new Response(files.get(download[1])!.content, { status: 200 });
    if (url.pathname === '/upload/drive/v3/files' && method === 'POST') {
      const { metadata, content } = parseMultipart(String(init.body));
      const id = `file-${(next += 1)}`;
      files.set(id, {
        name: metadata.name!,
        content,
        modifiedTime: stamp(),
        appProperties: metadata.appProperties ?? {},
      });
      return json(view(id));
    }
    const update = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
    if (update && method === 'PATCH') {
      const { metadata, content } = parseMultipart(String(init.body));
      const file = files.get(update[1])!;
      files.set(update[1], {
        ...file,
        content,
        modifiedTime: stamp(),
        appProperties: metadata.appProperties ?? file.appProperties,
      });
      return json(view(update[1]));
    }
    return new Response('not found', { status: 404 });
  };
  return { files, client: new DriveAppDataClient(async () => 'token', fetchImpl) };
}

/** A device's conversations, reduced to what the sync core needs. */
function createMemoryStore() {
  const sessions = new Map<
    string,
    { name: string; trashed: boolean; messages: Map<string, SyncMessage> }
  >();
  const store: SyncStore = {
    async listSessions() {
      return [...sessions.keys()].map((id) => summary(id)!);
    },
    async getSummary(id) {
      return summary(id);
    },
    async exportSession(id) {
      const session = sessions.get(id);
      if (!session || session.trashed || session.messages.size === 0) return null;
      const messages = orderMessages([...session.messages.values()]);
      return {
        format: SYNC_FORMAT,
        v: SYNC_VERSION,
        id,
        name: session.name,
        nameEdited: false,
        createdAt: 1,
        lastActivityAt: 1,
        activeNodeId: messages.at(-1)!.id,
        origin: 'test',
        messages,
      };
    },
    async applyRemote(doc) {
      const session = sessions.get(doc.id) ?? {
        name: doc.name,
        trashed: false,
        messages: new Map(),
      };
      session.name = doc.name;
      for (const message of doc.messages)
        if (!session.messages.has(message.id)) session.messages.set(message.id, message);
      sessions.set(doc.id, session);
    },
    async trashSession(id) {
      sessions.get(id)!.trashed = true;
    },
  };
  function summary(id: string): LocalSessionSummary | null {
    const session = sessions.get(id);
    if (!session) return null;
    return {
      id,
      trashed: session.trashed,
      fingerprint: `${session.messages.size}:${session.name}`,
    };
  }
  let saved: SyncState = { version: 1, records: {} };
  const state = { load: async () => saved, save: async (next: SyncState) => void (saved = next) };
  const add = (sessionId: string, id: string, parentId: string | null, text: string) => {
    const session = sessions.get(sessionId) ?? {
      name: 'Chat',
      trashed: false,
      messages: new Map(),
    };
    session.messages.set(id, {
      id,
      parentId,
      role: parentId === null || id.startsWith('u') ? 'user' : 'assistant',
      status: 'success',
      createdAt: session.messages.size + 1,
      updatedAt: session.messages.size + 1,
      parts: [{ type: 'text', text }],
    });
    sessions.set(sessionId, session);
  };
  return { sessions, store, state, add };
}

describe('Matisse sync core', () => {
  it('converges two devices without re-uploading the same conversation', async () => {
    const drive = createFakeDrive();
    const phone = createMemoryStore();
    const pc = createMemoryStore();
    const sync = (device: ReturnType<typeof createMemoryStore>, origin: string) =>
      runSync({ drive: drive.client, store: device.store, state: device.state, origin });

    phone.add('s1', 'u1', null, 'Ciao');
    phone.add('s1', 'a1', 'u1', 'Ciao Sandro');
    expect(await sync(phone, 'android')).toMatchObject({ uploaded: 1, downloaded: 0 });

    expect(await sync(pc, 'windows')).toMatchObject({ downloaded: 1, uploaded: 0 });
    expect([...pc.sessions.get('s1')!.messages.keys()]).toEqual(['u1', 'a1']);

    pc.add('s1', 'u2', 'a1', 'Continua');
    pc.add('s1', 'a2', 'u2', 'Ecco');
    expect(await sync(pc, 'windows')).toMatchObject({ uploaded: 1 });
    expect(await sync(phone, 'android')).toMatchObject({ downloaded: 1, uploaded: 0 });
    expect(phone.sessions.get('s1')!.messages.size).toBe(4);

    // Nothing changed anywhere: no traffic in either direction.
    expect(await sync(phone, 'android')).toMatchObject({ uploaded: 0, downloaded: 0 });
    expect(await sync(pc, 'windows')).toMatchObject({ uploaded: 0, downloaded: 0 });
    expect(drive.files.size).toBe(1);
  });

  it('merges messages written on both devices before either synced', async () => {
    const drive = createFakeDrive();
    const phone = createMemoryStore();
    const pc = createMemoryStore();
    phone.add('s1', 'u1', null, 'Domanda');
    await runSync({
      drive: drive.client,
      store: phone.store,
      state: phone.state,
      origin: 'android',
    });
    await runSync({ drive: drive.client, store: pc.store, state: pc.state, origin: 'windows' });
    phone.add('s1', 'a-phone', 'u1', 'Risposta dal telefono');
    pc.add('s1', 'a-pc', 'u1', 'Risposta dal PC');
    await runSync({
      drive: drive.client,
      store: phone.store,
      state: phone.state,
      origin: 'android',
    });
    await runSync({ drive: drive.client, store: pc.store, state: pc.state, origin: 'windows' });
    await runSync({
      drive: drive.client,
      store: phone.store,
      state: phone.state,
      origin: 'android',
    });
    expect([...phone.sessions.get('s1')!.messages.keys()].sort()).toEqual([
      'a-pc',
      'a-phone',
      'u1',
    ]);
    expect([...pc.sessions.get('s1')!.messages.keys()].sort()).toEqual(['a-pc', 'a-phone', 'u1']);
    expect(
      await runSync({ drive: drive.client, store: pc.store, state: pc.state, origin: 'windows' }),
    ).toMatchObject({
      uploaded: 0,
      downloaded: 0,
    });
  });

  it('moves a conversation to the trash on the other device after deletion', async () => {
    const drive = createFakeDrive();
    const phone = createMemoryStore();
    const pc = createMemoryStore();
    phone.add('s1', 'u1', null, 'Da cancellare');
    await runSync({
      drive: drive.client,
      store: phone.store,
      state: phone.state,
      origin: 'android',
    });
    await runSync({ drive: drive.client, store: pc.store, state: pc.state, origin: 'windows' });
    phone.sessions.get('s1')!.trashed = true;
    expect(
      await runSync({
        drive: drive.client,
        store: phone.store,
        state: phone.state,
        origin: 'android',
      }),
    ).toMatchObject({
      deletedRemote: 1,
    });
    expect(
      await runSync({ drive: drive.client, store: pc.store, state: pc.state, origin: 'windows' }),
    ).toMatchObject({
      trashedLocal: 1,
    });
    expect(pc.sessions.get('s1')!.trashed).toBe(true);
    expect(
      await runSync({ drive: drive.client, store: pc.store, state: pc.state, origin: 'windows' }),
    ).toMatchObject({
      uploaded: 0,
      trashedLocal: 0,
    });
  });

  it('retries a conversation whose local write failed', async () => {
    const drive = createFakeDrive();
    const phone = createMemoryStore();
    const pc = createMemoryStore();
    phone.add('s1', 'u1', null, 'Ciao');
    await runSync({
      drive: drive.client,
      store: phone.store,
      state: phone.state,
      origin: 'android',
    });
    const apply = pc.store.applyRemote;
    pc.store.applyRemote = async () => {
      throw new Error('busy');
    };
    expect(
      await runSync({ drive: drive.client, store: pc.store, state: pc.state, origin: 'windows' }),
    ).toMatchObject({ failed: 1 });
    pc.store.applyRemote = apply;
    expect(
      await runSync({ drive: drive.client, store: pc.store, state: pc.state, origin: 'windows' }),
    ).toMatchObject({ downloaded: 1 });
  });

  it('rejects foreign or newer documents and keeps parents before children', () => {
    expect(parseSyncSession('{"format":"other"}')).toBeNull();
    expect(
      parseSyncSession(
        JSON.stringify({ format: SYNC_FORMAT, v: SYNC_VERSION + 1, id: 'x', messages: [] }),
      ),
    ).toBeNull();
    const doc: SyncSession = {
      format: SYNC_FORMAT,
      v: SYNC_VERSION,
      id: 's',
      name: 'n',
      nameEdited: false,
      createdAt: 1,
      lastActivityAt: 1,
      activeNodeId: null,
      origin: 'test',
      messages: [
        {
          id: 'child',
          parentId: 'parent',
          role: 'assistant',
          status: 'success',
          createdAt: 1,
          updatedAt: 1,
          parts: [],
        },
        {
          id: 'parent',
          parentId: null,
          role: 'user',
          status: 'success',
          createdAt: 5,
          updatedAt: 5,
          parts: [{ type: 'text', text: 'q' }],
        },
      ],
    };
    expect(parseSyncSession(JSON.stringify(doc))!.messages.map((message) => message.id)).toEqual([
      'parent',
      'child',
    ]);
  });
});
