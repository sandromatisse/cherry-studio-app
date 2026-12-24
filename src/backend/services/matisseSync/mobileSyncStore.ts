import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';

import { storageMutationGate } from '@/backend/core/storage/StorageMutationGate';
import { publishDataApiChanges } from '@/backend/data/dataApiChanges';
import type { Database, DbService } from '@/backend/data/db/DbService';
import {
  agentSessionMessagePartTable,
  agentSessionMessageTable,
  agentSessionTable,
  agentTable,
} from '@/backend/data/db/schemas';
import { createOrderedUuid } from '@/backend/data/db/schemas/_columnHelpers';
import type { AgentService } from '@/backend/data/services/AgentService';
import { writeAgentSessionMessagePartsByIdTx } from '@/backend/data/services/utils/agentSessionMessageParts';
import { toSearchableText } from '@/backend/data/services/utils/searchSnippet';
import type { AgentMessagePart } from '@/shared/contracts/agent';

import {
  type LocalSessionSummary,
  SYNC_FORMAT,
  SYNC_VERSION,
  type SyncMessage,
  type SyncPart,
  type SyncSession,
  type SyncStatus,
  type SyncStore,
} from './core';

const TERMINAL = ['success', 'error', 'interrupted', 'cancelled'] as const;
const ACTIVE = ['pending', 'streaming'] as const;
const HTTP_URL = /^https?:\/\//i;

/** A conversation is answering right now; its new messages are merged on a later pass. */
export class SessionBusyError extends Error {
  constructor(sessionId: string) {
    super(`Session ${sessionId} is running`);
    this.name = 'SessionBusyError';
  }
}

export interface MobileSyncStoreDeps {
  dbService: DbService;
  agents: Pick<AgentService, 'createTx'>;
  deleteSession(sessionId: string): Promise<void>;
  /** Agent that receives conversations created on other devices. */
  getInboxAgentId(): string | null;
  setInboxAgentId(id: string): Promise<void>;
  inboxAgentName: string;
}

function toSyncStatus(status: string): SyncStatus {
  if (status === 'error') return 'error';
  if (status === 'interrupted' || status === 'cancelled') return 'interrupted';
  return 'success';
}

export function toSyncParts(parts: readonly AgentMessagePart[]): SyncPart[] {
  const out: SyncPart[] = [];
  for (const part of parts) {
    if (part.type === 'text') out.push({ type: 'text', text: part.text });
    else if (part.type === 'reasoning' && part.text)
      out.push({ type: 'reasoning', text: part.text });
    else if (part.type === 'source-url')
      out.push({ type: 'source-url', url: part.url, ...(part.title ? { title: part.title } : {}) });
    else if (part.type === 'file')
      out.push({ type: 'text', text: `📎 ${part.filename ?? part.mediaType}` });
  }
  return out;
}

export function fromSyncParts(
  parts: readonly SyncPart[],
  createId: () => string,
): AgentMessagePart[] {
  const out: AgentMessagePart[] = [];
  for (const part of parts) {
    const id = createId();
    if (part.type === 'text') out.push({ id, type: 'text', text: part.text, state: 'done' });
    else if (part.type === 'reasoning')
      out.push({ id, type: 'reasoning', text: part.text, state: 'done' });
    else if (HTTP_URL.test(part.url))
      out.push({
        id,
        type: 'source-url',
        sourceId: id,
        url: part.url,
        ...(part.title ? { title: part.title } : {}),
      });
  }
  return out;
}

export class MobileSyncStore implements SyncStore {
  constructor(private readonly deps: MobileSyncStoreDeps) {}

  private summaries(where?: string): Promise<LocalSessionSummary[]> {
    const s = agentSessionTable;
    const m = agentSessionMessageTable;
    return this.deps.dbService.withReadDb(async (db) => {
      const rows = await db
        .select({
          id: s.id,
          name: s.name,
          deletedAt: s.deletedAt,
          count: sql<number>`count(${m.id})`,
          latest: sql<number | null>`max(${m.updatedAt})`,
        })
        .from(s)
        .leftJoin(m, and(eq(m.sessionId, s.id), inArray(m.status, [...TERMINAL])))
        .where(where ? and(isNull(s.ownerSessionId), eq(s.id, where)) : isNull(s.ownerSessionId))
        .groupBy(s.id);
      return rows.map((row) => ({
        id: row.id,
        trashed: row.deletedAt !== null,
        fingerprint: `${row.count}:${row.latest ?? 0}:${row.name}`,
      }));
    });
  }

  listSessions(): Promise<LocalSessionSummary[]> {
    return this.summaries();
  }

  async getSummary(id: string): Promise<LocalSessionSummary | null> {
    return (await this.summaries(id))[0] ?? null;
  }

  async exportSession(id: string): Promise<SyncSession | null> {
    return this.deps.dbService.withReadDb(async (db) => {
      const [session] = await db
        .select()
        .from(agentSessionTable)
        .where(eq(agentSessionTable.id, id));
      if (!session || session.deletedAt !== null) return null;
      const rows = await db
        .select({
          id: agentSessionMessageTable.id,
          parentId: agentSessionMessageTable.parentId,
          role: agentSessionMessageTable.role,
          status: agentSessionMessageTable.status,
          createdAt: agentSessionMessageTable.createdAt,
          updatedAt: agentSessionMessageTable.updatedAt,
        })
        .from(agentSessionMessageTable)
        .where(
          and(
            eq(agentSessionMessageTable.sessionId, id),
            inArray(agentSessionMessageTable.status, [...TERMINAL]),
          ),
        )
        .orderBy(asc(agentSessionMessageTable.pos));
      if (rows.length === 0) return null;
      const partRows = await db
        .select({
          messageId: agentSessionMessagePartTable.messageId,
          payload: agentSessionMessagePartTable.payload,
        })
        .from(agentSessionMessagePartTable)
        .where(eq(agentSessionMessagePartTable.sessionId, id))
        .orderBy(
          asc(agentSessionMessagePartTable.messageId),
          asc(agentSessionMessagePartTable.seq),
        );
      const parts = new Map<string, AgentMessagePart[]>();
      for (const row of partRows) {
        const list = parts.get(row.messageId) ?? [];
        list.push(row.payload as AgentMessagePart);
        parts.set(row.messageId, list);
      }
      const ids = new Set(rows.map((row) => row.id));
      const messages: SyncMessage[] = rows.map((row) => ({
        id: row.id,
        parentId: row.parentId,
        role: row.role as SyncMessage['role'],
        status: toSyncStatus(row.status),
        createdAt: Number(row.createdAt),
        updatedAt: Number(row.updatedAt),
        parts: toSyncParts(parts.get(row.id) ?? []),
      }));
      return {
        format: SYNC_FORMAT,
        v: SYNC_VERSION,
        id,
        name: session.name,
        nameEdited: session.isNameManuallyEdited,
        createdAt: Number(session.createdAt),
        lastActivityAt: Number(session.lastActivityAt),
        activeNodeId:
          session.activeNodeId && ids.has(session.activeNodeId)
            ? session.activeNodeId
            : rows.at(-1)!.id,
        origin: 'android',
        messages,
      } satisfies SyncSession;
    });
  }

  async applyRemote(doc: SyncSession): Promise<void> {
    const now = Date.now();
    const result = await this.deps.dbService.withWriteTx(async (tx) => {
      storageMutationGate.assertWritable();
      const [existing] = await tx
        .select()
        .from(agentSessionTable)
        .where(eq(agentSessionTable.id, doc.id));
      if (existing?.deletedAt != null) return null;
      const local = existing
        ? await tx
            .select({
              id: agentSessionMessageTable.id,
              role: agentSessionMessageTable.role,
              status: agentSessionMessageTable.status,
              turnId: agentSessionMessageTable.turnId,
              replyId: agentSessionMessageTable.replyId,
            })
            .from(agentSessionMessageTable)
            .where(eq(agentSessionMessageTable.sessionId, doc.id))
        : [];
      if (local.some((row) => (ACTIVE as readonly string[]).includes(row.status)))
        throw new SessionBusyError(doc.id);
      const known = new Map(local.map((row) => [row.id, row]));
      const incoming = doc.messages.filter((message) => !known.has(message.id));
      let createdAgentId: string | null = null;

      if (!existing) {
        const agentId = await this.ensureInboxAgent(tx, (id) => (createdAgentId = id));
        await tx.insert(agentSessionTable).values({
          id: doc.id,
          agentId,
          name: doc.name,
          isNameManuallyEdited: doc.nameEdited,
          activeNodeId: null,
          lastActivityAt: doc.lastActivityAt,
          lastPos: 0,
          createdAt: doc.createdAt,
          updatedAt: now,
        });
      }
      let lastPos = existing?.lastPos ?? 0;
      for (const message of incoming) {
        const parentId = message.parentId && known.has(message.parentId) ? message.parentId : null;
        const parent = parentId ? known.get(parentId) : undefined;
        const isUser = message.role === 'user';
        const turnId = isUser
          ? message.id
          : parent?.role === 'user'
            ? (parent.turnId ?? parent.id)
            : (parent?.turnId ?? message.id);
        const replyId = isUser
          ? null
          : parent?.role === 'user'
            ? parent.id
            : (parent?.replyId ?? null);
        const parts = fromSyncParts(message.parts, createOrderedUuid);
        lastPos += 1;
        await tx.insert(agentSessionMessageTable).values({
          id: message.id,
          sessionId: doc.id,
          parentId,
          siblingsGroupId: 0,
          turnId,
          role: message.role,
          status: message.status,
          data: {},
          modelId: null,
          searchableText: toSearchableText(parts),
          pos: lastPos,
          replyId,
          createdAt: message.createdAt,
          updatedAt: message.updatedAt,
        });
        await writeAgentSessionMessagePartsByIdTx(tx, {
          sessionId: doc.id,
          messageId: message.id,
          parts,
          timestampMs: message.createdAt,
          updateSearchableText: false,
        });
        known.set(message.id, {
          id: message.id,
          role: message.role,
          status: message.status,
          turnId,
          replyId,
        });
      }
      const takeName = !existing || doc.nameEdited || !existing.isNameManuallyEdited;
      const activeNodeId =
        incoming.length > 0
          ? doc.activeNodeId && known.has(doc.activeNodeId)
            ? doc.activeNodeId
            : incoming.at(-1)!.id
          : (existing?.activeNodeId ?? null);
      await tx
        .update(agentSessionTable)
        .set({
          ...(takeName ? { name: doc.name, isNameManuallyEdited: doc.nameEdited } : {}),
          activeNodeId,
          lastPos,
          lastActivityAt: Math.max(Number(existing?.lastActivityAt ?? 0), doc.lastActivityAt),
          ...(existing && incoming.length > 0
            ? { runtimeRevision: sql`${agentSessionTable.runtimeRevision} + 1` }
            : {}),
        })
        .where(eq(agentSessionTable.id, doc.id));
      return { createdAgentId, changed: !existing || incoming.length > 0 || takeName };
    });
    if (!result?.changed) return;
    const paths = [
      '/agent-sessions',
      `/agent-sessions/${doc.id}`,
      `/agent-sessions/${doc.id}/messages`,
    ];
    if (result.createdAgentId) paths.push('/agents', `/agents/${result.createdAgentId}`);
    publishDataApiChanges(paths);
  }

  trashSession(id: string): Promise<void> {
    return this.deps.deleteSession(id);
  }

  private async ensureInboxAgent(tx: Database, onCreated: (id: string) => void): Promise<string> {
    const savedId = this.deps.getInboxAgentId();
    if (savedId) {
      const [agent] = await tx
        .select({ id: agentTable.id, deletedAt: agentTable.deletedAt })
        .from(agentTable)
        .where(eq(agentTable.id, savedId));
      if (agent && agent.deletedAt === null) return agent.id;
    }
    const created = await this.deps.agents.createTx(tx, { name: this.deps.inboxAgentName });
    await this.deps.setInboxAgentId(created.id);
    onCreated(created.id);
    return created.id;
  }
}
