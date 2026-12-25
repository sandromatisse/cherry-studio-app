/** The answer a sent message will produce, announced once the Agent Host has admitted it. */
export type SentReply = Readonly<{ sessionId: string; assistantMessageId: string }>;

const listeners = new Set<(reply: SentReply) => void>();

/** Spoken conversation waits on the answer to the message it just sent. */
export function subscribeSentReplies(listener: (reply: SentReply) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function announceSentReply(reply: SentReply): void {
  for (const listener of [...listeners]) listener(reply);
}
