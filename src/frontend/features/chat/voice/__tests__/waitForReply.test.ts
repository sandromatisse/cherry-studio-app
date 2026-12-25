import type { AgentMessageView } from '@/shared/contracts/agent';

import type { AgentSessionChatState } from '../../runtime/AgentSessionChatClient';
import { waitForReply } from '../waitForReply';

const reply = { sessionId: 's1', assistantMessageId: 'a1' };

function answer(status: AgentMessageView['status'], text: string): AgentMessageView {
  return {
    id: 'a1',
    sessionId: 's1',
    turnId: 't1',
    role: 'assistant',
    status,
    parts: [{ type: 'text', text }],
    stats: null,
    modelId: null,
    inferenceSnapshot: null,
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
  } as AgentMessageView;
}

function sessions() {
  let liveMessages: AgentMessageView[] = [];
  const listeners = new Set<() => void>();
  return {
    getState: () => ({ liveMessages }) as unknown as AgentSessionChatState,
    subscribe: jest.fn((_sessionId: string, listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }),
    set(messages: AgentMessageView[]) {
      liveMessages = messages;
      for (const listener of [...listeners]) listener();
    },
    listeners,
  };
}

test('waits through streaming and resolves with the settled answer', async () => {
  const store = sessions();
  const settled = jest.fn();
  void waitForReply(store, reply, new AbortController().signal).then(settled);
  store.set([answer('pending', '')]);
  store.set([answer('streaming', 'Buon')]);
  await Promise.resolve();
  expect(settled).not.toHaveBeenCalled();

  store.set([answer('success', 'Buongiorno a lei.')]);
  await Promise.resolve();
  expect(settled).toHaveBeenCalledWith(expect.objectContaining({ status: 'success' }));
  expect(store.listeners.size).toBe(0);
});

test('keeps the last streamed answer when settled history takes it out of the live rows', async () => {
  const store = sessions();
  const done = waitForReply(store, reply, new AbortController().signal);
  store.set([answer('streaming', 'Buongiorno a lei.')]);
  store.set([]);
  await expect(done).resolves.toEqual(
    expect.objectContaining({ parts: [{ type: 'text', text: 'Buongiorno a lei.' }] }),
  );
});

test('ending the conversation stops waiting', async () => {
  const store = sessions();
  const controller = new AbortController();
  const done = waitForReply(store, reply, controller.signal);
  store.set([answer('streaming', 'Buon')]);
  controller.abort(new DOMException('ended', 'AbortError'));
  await expect(done).rejects.toThrow('ended');
  expect(store.listeners.size).toBe(0);
});
