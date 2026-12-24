import { DatabaseSync } from 'node:sqlite';

import { createTestDb } from '@/backend/data/services/__tests__/_testDb';
import { createAgentData } from '@/backend/services/agents/agentData';

import { SYNC_FORMAT, SYNC_VERSION, type SyncSession } from '../core';
import { MobileSyncStore, SessionBusyError } from '../mobileSyncStore';

jest.mock('@/backend/data/dataApiChanges', () => ({ publishDataApiChanges: jest.fn() }));

let sqlite: DatabaseSync;
let db: ReturnType<typeof createTestDb>;
let inboxAgentId: string | null;
let deleted: string[];
let store: MobileSyncStore;

const remote = (messages: SyncSession['messages'], name = 'Dal PC'): SyncSession => ({
  format: SYNC_FORMAT,
  v: SYNC_VERSION,
  id: '0190a000-0000-7000-8000-000000000001',
  name,
  nameEdited: false,
  createdAt: 1000,
  lastActivityAt: 5000,
  activeNodeId: messages.at(-1)?.id ?? null,
  origin: 'windows',
  messages,
});

const user = (id: string, parentId: string | null, text: string, at: number) => ({
  id,
  parentId,
  role: 'user' as const,
  status: 'success' as const,
  createdAt: at,
  updatedAt: at,
  parts: [{ type: 'text' as const, text }],
});
const assistant = (id: string, parentId: string, text: string, at: number) => ({
  ...user(id, parentId, text, at),
  role: 'assistant' as const,
  parts: [
    { type: 'reasoning' as const, text: 'pensiero' },
    { type: 'text' as const, text },
    { type: 'source-url' as const, url: 'https://example.com', title: 'Fonte' },
  ],
});

beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  db = createTestDb(sqlite);
  inboxAgentId = null;
  deleted = [];
  store = new MobileSyncStore({
    dbService: db.dbService,
    agents: createAgentData(db.dbService, { get: async () => null } as never, () => ({}) as never),
    deleteSession: async (id) => void deleted.push(id),
    getInboxAgentId: () => inboxAgentId,
    setInboxAgentId: async (id) => void (inboxAgentId = id),
    inboxAgentName: 'Chat sincronizzate',
  });
});
afterEach(() => sqlite.close());

test('creates a conversation from another device and exports it unchanged', async () => {
  const doc = remote([user('u1', null, 'Ciao', 2000), assistant('a1', 'u1', 'Ciao Sandro', 3000)]);
  await store.applyRemote(doc);

  expect(inboxAgentId).not.toBeNull();
  const agent = sqlite.prepare('SELECT name FROM agent WHERE id = ?').get(inboxAgentId!) as {
    name: string;
  };
  expect(agent.name).toBe('Chat sincronizzate');
  const rows = sqlite
    .prepare(
      'SELECT id, parent_id, turn_id, reply_id, pos, role, searchable_text FROM agent_session_message ORDER BY pos',
    )
    .all() as Record<string, unknown>[];
  expect(rows).toEqual([
    {
      id: 'u1',
      parent_id: null,
      turn_id: 'u1',
      reply_id: null,
      pos: 1,
      role: 'user',
      searchable_text: 'Ciao',
    },
    {
      id: 'a1',
      parent_id: 'u1',
      turn_id: 'u1',
      reply_id: 'u1',
      pos: 2,
      role: 'assistant',
      searchable_text: 'Ciao Sandro',
    },
  ]);

  const exported = await store.exportSession(doc.id);
  expect(exported).toMatchObject({ id: doc.id, name: 'Dal PC', activeNodeId: 'a1' });
  expect(
    exported!.messages.map((message) => [message.id, message.parentId, message.parts]),
  ).toEqual([
    ['u1', null, [{ type: 'text', text: 'Ciao' }]],
    ['a1', 'u1', doc.messages[1].parts],
  ]);
  const summary = await store.getSummary(doc.id);
  expect(summary).toMatchObject({ trashed: false, fingerprint: '2:3000:Dal PC' });
});

test('adds only missing messages, keeps the agent and bumps the runtime revision', async () => {
  await store.applyRemote(
    remote([user('u1', null, 'Ciao', 2000), assistant('a1', 'u1', 'Ciao', 3000)]),
  );
  const agentId = inboxAgentId;
  await store.applyRemote(
    remote(
      [
        user('u1', null, 'Ciao', 2000),
        assistant('a1', 'u1', 'Ciao', 3000),
        user('u2', 'a1', 'Continua', 4000),
        assistant('a2', 'u2', 'Ecco', 5000),
      ],
      'Rinominata',
    ),
  );
  expect(inboxAgentId).toBe(agentId);
  const rows = sqlite
    .prepare('SELECT id, turn_id, reply_id, pos FROM agent_session_message ORDER BY pos')
    .all();
  expect(rows).toEqual([
    { id: 'u1', turn_id: 'u1', reply_id: null, pos: 1 },
    { id: 'a1', turn_id: 'u1', reply_id: 'u1', pos: 2 },
    { id: 'u2', turn_id: 'u2', reply_id: null, pos: 3 },
    { id: 'a2', turn_id: 'u2', reply_id: 'u2', pos: 4 },
  ]);
  const session = sqlite
    .prepare('SELECT name, active_node_id, last_pos, runtime_revision FROM agent_session')
    .get() as Record<string, unknown>;
  expect(session).toEqual({
    name: 'Rinominata',
    active_node_id: 'a2',
    last_pos: 4,
    runtime_revision: 1,
  });
  const parts = sqlite.prepare('SELECT count(*) AS n FROM agent_session_message_part').get() as {
    n: number;
  };
  expect(parts.n).toBe(8);
});

test('refuses to merge into a conversation that is still answering', async () => {
  await store.applyRemote(remote([user('u1', null, 'Ciao', 2000)]));
  sqlite.exec("UPDATE agent_session_message SET status = 'streaming'");
  await expect(
    store.applyRemote(remote([user('u1', null, 'Ciao', 2000), assistant('a1', 'u1', 'x', 3000)])),
  ).rejects.toBeInstanceOf(SessionBusyError);
});

test('reports trashed conversations and leaves them untouched', async () => {
  const doc = remote([user('u1', null, 'Ciao', 2000)]);
  await store.applyRemote(doc);
  sqlite.prepare('UPDATE agent_session SET deleted_at = 9000').run();
  expect(await store.getSummary(doc.id)).toMatchObject({ trashed: true });
  expect(await store.exportSession(doc.id)).toBeNull();
  await store.applyRemote(
    remote([user('u1', null, 'Ciao', 2000), user('u9', 'u1', 'nuovo', 3000)]),
  );
  expect(
    (sqlite.prepare('SELECT count(*) AS n FROM agent_session_message').get() as { n: number }).n,
  ).toBe(1);
  await store.trashSession(doc.id);
  expect(deleted).toEqual([doc.id]);
});
