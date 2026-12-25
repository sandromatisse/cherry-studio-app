import type { AgentMessageView } from '@/shared/contracts/agent';

import type { AgentSessionChatState } from '../runtime/AgentSessionChatClient';
import type { SentReply } from '../runtime/sentReplies';

type ObservedSessions = {
  getState(sessionId: string): AgentSessionChatState;
  subscribe(sessionId: string, listener: () => void): () => void;
};

function isSettled(message: AgentMessageView): boolean {
  return message.status !== 'pending' && message.status !== 'streaming';
}

/**
 * Resolves with the answer once it settles. Settled history can take a finished answer out of the
 * live rows before its last update is seen, so its last streamed form is kept as the answer.
 */
export function waitForReply(
  sessions: ObservedSessions,
  { sessionId, assistantMessageId }: SentReply,
  signal: AbortSignal,
): Promise<AgentMessageView> {
  return new Promise((resolve, reject) => {
    let latest: AgentMessageView | undefined;
    let unsubscribe = () => {};
    const finish = (outcome: () => void) => {
      unsubscribe();
      signal.removeEventListener('abort', abort);
      outcome();
    };
    const abort = () => finish(() => reject(signal.reason));
    const check = () => {
      const message = sessions
        .getState(sessionId)
        .liveMessages.find((candidate) => candidate.id === assistantMessageId);
      if (message) latest = message;
      const answer = latest;
      if (answer && (!message || isSettled(answer))) finish(() => resolve(answer));
    };
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    unsubscribe = sessions.subscribe(sessionId, check);
    check();
  });
}
