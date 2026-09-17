// Pure rules for the agent copilot panel; no imports so node:test can load it.

export type AssistMessage = {
  id: string;
  role: string;
  message_type: string;
  pending?: boolean;
};

export type Sentiment = 'positive' | 'neutral' | 'negative';

const COUNTED_TYPES = new Set(['text', 'note']);

const numericId = (id: string): number | null => (/^\d+$/.test(id) ? Number(id) : null);

// Chat messages and notes saved on the server after the given message id.
export const messagesSince = (thread: AssistMessage[], lastMessageId: string | null | undefined): number => {
  const since = lastMessageId ? numericId(lastMessageId) : null;
  if (since === null) return 0;
  return thread.filter((m) => {
    const n = numericId(m.id);
    return n !== null && n > since && COUNTED_TYPES.has(m.message_type);
  }).length;
};

// The customer message still waiting for an answer, if the customer spoke last.
export const unansweredCustomerMessageId = (thread: AssistMessage[]): string | null => {
  for (let i = thread.length - 1; i >= 0; i -= 1) {
    const m = thread[i];
    if (m.message_type !== 'text') continue;
    if (m.pending) return null;
    return m.role === 'visitor' && numericId(m.id) !== null ? m.id : null;
  }
  return null;
};

// Auto-draft once per customer message; never retry a message that already failed.
export const shouldAutoSuggest = (
  thread: AssistMessage[],
  state: { loading: boolean; replyToMessageId: string | null; failedForMessageId: string | null },
): boolean => {
  const waiting = unansweredCustomerMessageId(thread);
  if (!waiting || state.loading) return false;
  return waiting !== state.replyToMessageId && waiting !== state.failedForMessageId;
};

export const sentimentLabel = (s: Sentiment | null | undefined): string | null =>
  s === 'positive' ? 'Positive' : s === 'negative' ? 'Frustrated' : s === 'neutral' ? 'Neutral' : null;
