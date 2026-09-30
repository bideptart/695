import { useCallback, useEffect, useRef, useState } from 'react';
import { handleAlert } from '@/lib/utils';
import { CAPTAIN_API_BASE, captainErrorMessage, captainFetch } from '@/lib/captain-api';
import { AssistMessage, Sentiment, shouldAutoSuggest, unansweredCustomerMessageId } from './conversation-assist-rules';

export type ConversationSummary = {
  summary: string;
  intent: string;
  sentiment: Sentiment | null;
  key_points: string[];
  next_step: string;
  message_count: number;
  last_message_id: string | null;
  generated_at: string;
};

export type ReplySuggestions = {
  suggestions: string[];
  sources: string[];
  reply_to_message_id: string;
  last_message_id: string | null;
  generated_at: string;
};

export type AssistEntry = {
  summary: ConversationSummary | null;
  summaryLoading: boolean;
  summaryError: string;
  suggestions: ReplySuggestions | null;
  suggestLoading: boolean;
  suggestError: string;
  failedForMessageId: string | null;
};

const EMPTY: AssistEntry = {
  summary: null,
  summaryLoading: false,
  summaryError: '',
  suggestions: null,
  suggestLoading: false,
  suggestError: '',
  failedForMessageId: null,
};

const postAssist = async (conversationId: string, path: 'summary' | 'suggest-reply') => {
  const res = await captainFetch(`${CAPTAIN_API_BASE}/widget-conversations/${conversationId}/assist/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(captainErrorMessage(json, path === 'summary' ? 'Could not summarise this conversation.' : 'Could not draft a reply.'));
  }
  return json?.data;
};

// `thread` must belong to `conversationId`; pass null while it is still loading.
export const useConversationAssist = (conversationId: string | null, thread: AssistMessage[] | null) => {
  const [entries, setEntries] = useState<Record<string, AssistEntry>>({});
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const inFlight = useRef(new Set<string>());

  const patch = useCallback((id: string, next: Partial<AssistEntry>) => {
    setEntries((prev) => ({ ...prev, [id]: { ...EMPTY, ...prev[id], ...next } }));
  }, []);

  const summarize = useCallback(async () => {
    if (!conversationId || inFlight.current.has(`summary:${conversationId}`)) return;
    const id = conversationId;
    inFlight.current.add(`summary:${id}`);
    patch(id, { summaryLoading: true, summaryError: '' });
    try {
      patch(id, { summary: await postAssist(id, 'summary'), summaryLoading: false });
    } catch (e: any) {
      patch(id, { summaryLoading: false, summaryError: e?.message || 'Could not summarise this conversation.' });
    } finally {
      inFlight.current.delete(`summary:${id}`);
    }
  }, [conversationId, patch]);

  const suggest = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}): Promise<string | null> => {
      if (!conversationId || inFlight.current.has(`suggest:${conversationId}`)) return null;
      const id = conversationId;
      const waitingFor = thread ? unansweredCustomerMessageId(thread) : null;
      inFlight.current.add(`suggest:${id}`);
      patch(id, { suggestLoading: true, suggestError: '' });
      try {
        const data: ReplySuggestions = await postAssist(id, 'suggest-reply');
        patch(id, { suggestions: data, suggestLoading: false, failedForMessageId: null });
        return data.suggestions[0] ?? null;
      } catch (e: any) {
        const message = e?.message || 'Could not draft a reply.';
        patch(id, { suggestLoading: false, suggestError: message, failedForMessageId: waitingFor });
        if (!silent) handleAlert({ text: message, type: 'error' });
        return null;
      } finally {
        inFlight.current.delete(`suggest:${id}`);
      }
    },
    [conversationId, thread, patch],
  );

  // A suggestion still matching the customer's latest message is reused instead of redrafted.
  const bestReply = useCallback(async (): Promise<string | null> => {
    const current = conversationId ? entriesRef.current[conversationId]?.suggestions : null;
    const waitingFor = thread ? unansweredCustomerMessageId(thread) : null;
    if (current?.suggestions[0] && (!waitingFor || current.reply_to_message_id === waitingFor)) {
      return current.suggestions[0];
    }
    return suggest();
  }, [conversationId, thread, suggest]);

  useEffect(() => {
    if (!conversationId || !thread) return;
    const entry = entriesRef.current[conversationId] ?? EMPTY;
    const ready = shouldAutoSuggest(thread, {
      loading: entry.suggestLoading,
      replyToMessageId: entry.suggestions?.reply_to_message_id ?? null,
      failedForMessageId: entry.failedForMessageId,
    });
    if (ready) suggest({ silent: true });
  }, [conversationId, thread, suggest]);

  return {
    entry: (conversationId && entries[conversationId]) || EMPTY,
    summarize,
    suggest,
    bestReply,
  };
};
