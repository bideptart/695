import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { CAPTAIN_API_BASE, captainFetch } from '@/lib/captain-api';
import { fetchAuthenticatedMedia } from '@/hooks/use-authenticated-media';
import { useDialpad } from '@/hooks/use-dialpad';
import { useUser } from '@/hooks/use-user';
import { MEDIA_URL } from '@/lib/utils';
import type { DialpadSession } from '@/context/dialpad-context';
import {
  hasStoredTranscript,
  sipCallIdFromCallRow,
  storedTranscriptFileOf,
  type ConsoleCallRow,
} from './call-list-column';
import { contactDisplayName, toConsoleTurns } from './copilot-adapter';
import { sipCallIdOf } from './copilot-client';
import { usableTranscriptSummary } from '../transcript-summary';

/**
 * Ask-Copilot, answered by captain-api.
 *
 * WHY THIS NO LONGER USES THE AI SOCKET
 *
 * It used to follow the dialpad's AI Assist contract: chat agent list → per-agent
 * token → `dialpadAiSocket` emit('question') / on('answer'). Every leg of that is
 * gone:
 *
 *   - the agent list comes from `chat-agent/list`, which default-api forwards to
 *     AI_API_V2_BASE_URL. Nothing listens on that port in production, so the list
 *     is always empty and the agent chips never render.
 *   - the token comes from `getAISettingToken`, a stub that resolves
 *     `tokenId: ''` and calls nothing. The real endpoint lives on the AI service's
 *     port 8443, whose origin has been returning Cloudflare 521 since at least
 *     10 Sep 2026 — unreachable from the platform's own servers as well as the
 *     public internet.
 *   - with no token the socket can never authenticate, so `emit('question')`
 *     was never reached.
 *
 * `canAsk` required all three, so the box has never been usable. It now asks
 * captain-api, which already backs the rest of this panel (context, recap,
 * feedback) over the same `/captain-api` prefix and the same session token.
 *
 * Live threads still live on `session.AiInfo.AiChat` in the same `{me, text}` /
 * `{answer}` shape, so the transcript of a conversation survives a tab switch
 * exactly as before. Past-call threads are keyed by the selected call id so
 * Ask Copilot still works after hangup when a recording transcription exists.
 *
 * The dialpad's own AI Assist tab still uses the socket directly and is
 * untouched by this.
 */

type AskMessage = { role: 'q' | 'a'; text: string; pending?: boolean };

/** Keep the preamble small — the backend has its own cap as well. */
const MAX_CONTEXT_TURNS = 12;
const MAX_CONTEXT_CHARS = 1800;
/** Recording transcripts are longer than a live snippet; stay under the backend cap. */
const MAX_STORED_TRANSCRIPT_CHARS = 8000;

/**
 * Past-call Ask threads live here rather than on a DialpadSession, because
 * there is no live session once the call has ended. A module map (not React
 * state on the pane) keeps the thread when the agent leaves Copilot and comes
 * back, the same way `AiChat` survives a tab switch on a live call.
 *
 * Keys carry the company uuid so a second sign-in in the same tab cannot read
 * back the previous account's thread, and the map is capped: an agent working
 * a queue browses hundreds of calls in a shift and this would otherwise only
 * ever grow.
 */
const MAX_PAST_THREADS = 20;
const pastAskThreads = new Map<string, AskMessage[]>();

const rememberPastThread = (key: string, messages: AskMessage[]) => {
  // Re-insert so Map iteration order is least-recently-used first.
  pastAskThreads.delete(key);
  pastAskThreads.set(key, messages);
  while (pastAskThreads.size > MAX_PAST_THREADS) {
    const oldest = pastAskThreads.keys().next();
    if (oldest.done) break;
    pastAskThreads.delete(oldest.value);
  }
};

/**
 * One in-flight fetch per transcript file. Switching away from a call and back
 * is the normal way an agent works, and without this each return refetches the
 * same recording transcript.
 */
const storedTranscriptCache = new Map<string, Promise<StoredTranscript>>();

const loadStoredTranscript = (url: string): Promise<StoredTranscript> => {
  const cached = storedTranscriptCache.get(url);
  if (cached) return cached;

  const pending = fetchAuthenticatedMedia(url)
    .then(async (res) => {
      if (!res.ok) throw new Error(`transcript_${res.status}`);
      const raw = await res.text();
      try {
        return flattenRecordingTranscript(JSON.parse(raw));
      } catch {
        return { summary: '', dialogue: raw.trim() };
      }
    })
    .catch((error) => {
      // A failure must not be cached as an answer — the next selection of this
      // call should be able to try again.
      storedTranscriptCache.delete(url);
      throw error;
    });

  storedTranscriptCache.set(url, pending);
  if (storedTranscriptCache.size > MAX_PAST_THREADS) {
    const oldest = storedTranscriptCache.keys().next();
    if (!oldest.done) storedTranscriptCache.delete(oldest.value);
  }
  return pending;
};

/**
 * Compose the call context sent alongside a question.
 *
 * This stays on the client because the console holds the dialpad session and
 * captain-api does not: the caller's name, the queue and the campaign are known
 * here and nowhere else. The backend adds any live-ingested turns to whatever
 * this sends. Without it the agent asks "what do I say next?" and the model has
 * no idea who is on the line.
 *
 * The model receives this; the agent-facing thread shows only the question.
 */
export const buildAskContext = (session: DialpadSession | null): string => {
  if (!session) return '';

  const facts: string[] = [];
  const name = contactDisplayName(session);
  if (name) facts.push(`Caller: ${name}`);
  if (session.remoteNumber) facts.push(`Number: ${session.remoteNumber}`);
  if (session.contactInfo?.company) facts.push(`Company: ${session.contactInfo.company}`);
  facts.push(`Direction: ${session.direction === 'incoming' ? 'inbound' : 'outbound'}`);
  const queue = session.queueMetaData?.response?.name;
  if (queue) facts.push(`Queue: ${queue}`);
  const campaign = session.campaignMetaData?.response?.name || session.liveCallData?.campaign_name;
  if (campaign) facts.push(`Campaign: ${campaign}`);
  if (!session.contactInfo) facts.push('This number is not in the contact book.');

  const turns = toConsoleTurns(session.transcriptionMessages, 'Agent', name || 'Customer')
    .filter((t) => !t.isSummary && t.text.trim())
    .slice(-MAX_CONTEXT_TURNS);

  let transcript = turns
    .map((t) => `${t.speaker === 'agent' ? 'Agent' : 'Customer'}: ${t.text.trim()}`)
    .join('\n');
  if (transcript.length > MAX_CONTEXT_CHARS) {
    transcript = `…${transcript.slice(-MAX_CONTEXT_CHARS)}`;
  }

  const parts = [`Call facts:\n${facts.join('\n')}`];
  if (transcript) {
    // The console's own live transcript. The backend adds any turns it has
    // stored; on a call where ASR never started this is the only one there is.
    parts.push(`Transcript seen by the console:\n${transcript}`);
  }
  return parts.join('\n\n');
};

/**
 * Summary and dialogue are kept apart because only the dialogue is trimmed to
 * fit the prompt. The summary is the most compressed thing in the file, so it
 * must never be the part that falls out of the window.
 */
export type StoredTranscript = { summary: string; dialogue: string };

export const EMPTY_STORED_TRANSCRIPT: StoredTranscript = { summary: '', dialogue: '' };

/**
 * Whether `buildAskContext` put any call speech in the context for this
 * session. Mirrors the condition there, so the flag sent to the backend and
 * the text actually sent cannot drift apart.
 */
export const hasLiveTranscript = (session: DialpadSession | null): boolean => {
  if (!session) return false;
  const name = contactDisplayName(session);
  return toConsoleTurns(session.transcriptionMessages, 'Agent', name || 'Customer').some(
    (t) => !t.isSummary && t.text.trim(),
  );
};

const flattenRecordingTranscript = (data: unknown): StoredTranscript => {
  if (typeof data === 'string') return { summary: '', dialogue: data.trim() };
  if (!data || typeof data !== 'object') return EMPTY_STORED_TRANSCRIPT;

  const rec = data as Record<string, unknown>;
  const summary = usableTranscriptSummary(rec.summary);

  const speakers = Array.isArray(rec.speaker) ? rec.speaker : [];
  const lines = speakers
    .map((item) => {
      if (!item || typeof item !== 'object') return '';
      const row = item as Record<string, any>;
      const who = String(row?.speakerDetails?.userName || row?.speaker || 'Speaker').trim();
      const text = String(row?.text || '').trim();
      return text ? `${who}: ${text}` : '';
    })
    .filter(Boolean);

  const dialogue = lines.length
    ? lines.join('\n')
    : typeof rec.transcript === 'string'
      ? rec.transcript.trim()
      : '';

  return { summary, dialogue };
};

export const buildPastCallAskContext = (
  call: ConsoleCallRow,
  storedTranscript: StoredTranscript,
): string => {
  const facts = [
    call.name ? `Caller: ${call.name}` : '',
    call.number ? `Number: ${call.number}` : '',
    `Direction: ${
      call.direction === 'out' ? 'outbound' : call.direction === 'miss' ? 'missed' : 'inbound'
    }`,
    call.time ? `When: ${call.time}` : '',
    call.duration && call.duration !== '—' ? `Duration: ${call.duration}` : '',
    !call.contactId ? 'This number is not in the contact book.' : '',
  ].filter(Boolean);

  const parts = [`Call facts:\n${facts.join('\n')}`];

  const summary = storedTranscript.summary.trim();
  if (summary) parts.push(`Call recording summary:\n${summary}`);

  // Only the dialogue is trimmed, and from the front: the end of a call carries
  // what was agreed. The summary above is never part of this window.
  let dialogue = storedTranscript.dialogue.trim();
  const room = Math.max(0, MAX_STORED_TRANSCRIPT_CHARS - summary.length);
  if (room === 0) {
    // A summary that fills the budget on its own. Guarded explicitly because
    // `slice(-0)` is `slice(0)` — it would return the whole dialogue.
    dialogue = '';
  } else if (dialogue.length > room) {
    dialogue = `…${dialogue.slice(-room)}`;
  }
  if (dialogue) parts.push(`Stored call recording transcript:\n${dialogue}`);

  return parts.join('\n\n');
};

const resolveAiChatMessageText = (message: any): string => {
  if (!message) return '';
  const isUser = Boolean(message?.me) || String(message?.role || '').toLowerCase() === 'user';
  const candidate = isUser
    ? message?.text
    : message?.answer || message?.text || message?.message || message?.content;
  if (typeof candidate === 'string') return candidate;
  if (candidate === null || candidate === undefined) return '';
  if (typeof candidate === 'object') {
    if (typeof candidate?.text === 'string') return candidate.text;
    try {
      return JSON.stringify(candidate);
    } catch {
      return String(candidate);
    }
  }
  return String(candidate);
};

/**
 * Turn a backend `reason` into something an agent can act on.
 *
 * The endpoint answers 200 with an empty `answer` rather than an error status,
 * because the agent is mid-call and a thrown toast over the dialpad is worse
 * than a sentence in the thread.
 */
const answerForReason = (reason: string): string => {
  if (reason === 'llm_unavailable') {
    return 'Copilot has no language model configured on this account, so it cannot answer yet.';
  }
  if (reason === 'llm_failed') {
    return 'Copilot could not reach the model just now. Please try again.';
  }
  return 'Copilot could not answer that.';
};

export const useCopilotAsk = (
  session: DialpadSession | null,
  selectedCall: ConsoleCallRow | null = null,
) => {
  const { patchSessionAiInfo } = useDialpad();
  const { user } = useUser();
  const [thinking, setThinking] = useState(false);
  const [pastTick, setPastTick] = useState(0);
  const [storedTranscript, setStoredTranscript] = useState<StoredTranscript>(
    EMPTY_STORED_TRANSCRIPT,
  );
  const [storedTranscriptLoading, setStoredTranscriptLoading] = useState(false);
  const sessionRef = useRef<DialpadSession | null>(null);
  const selectedCallRef = useRef<ConsoleCallRow | null>(null);
  const storedTranscriptRef = useRef<StoredTranscript>(EMPTY_STORED_TRANSCRIPT);
  const thinkingRef = useRef(false);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);
  useEffect(() => {
    selectedCallRef.current = selectedCall;
  }, [selectedCall]);
  useEffect(() => {
    storedTranscriptRef.current = storedTranscript;
  }, [storedTranscript]);
  useEffect(() => {
    thinkingRef.current = thinking;
  }, [thinking]);

  const companyUuid = String(user?.company_info?.uuid || '').trim();
  const pastCallKey =
    !session?.id && selectedCall?.id ? `${companyUuid}|${selectedCall.id}` : '';
  const canAskPast = Boolean(!session?.id && hasStoredTranscript(selectedCall));

  const transcriptFile = canAskPast ? storedTranscriptFileOf(selectedCall) : '';
  const transcriptUrl =
    transcriptFile && companyUuid ? `${MEDIA_URL}/${companyUuid}/recording/${transcriptFile}` : '';

  useEffect(() => {
    if (!transcriptUrl) {
      setStoredTranscript(EMPTY_STORED_TRANSCRIPT);
      setStoredTranscriptLoading(false);
      return;
    }

    let cancelled = false;
    setStoredTranscriptLoading(true);
    loadStoredTranscript(transcriptUrl)
      .then((parsed) => {
        if (!cancelled) {
          setStoredTranscript(parsed);
          setStoredTranscriptLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStoredTranscript(EMPTY_STORED_TRANSCRIPT);
          setStoredTranscriptLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [transcriptUrl]);

  // A question in flight belongs to the call it was asked on. Switching calls
  // must not leave the next one showing a spinner it never started.
  useEffect(() => {
    thinkingRef.current = false;
    setThinking(false);
  }, [session?.id, pastCallKey]);

  const messages: AskMessage[] = useMemo(() => {
    if (session?.id) {
      const chat = Array.isArray(session?.AiInfo?.AiChat) ? session.AiInfo.AiChat : [];
      const mapped = chat
        .map((m: any) => {
          const isUser = Boolean(m?.me) || String(m?.role || '').toLowerCase() === 'user';
          return {
            role: isUser ? ('q' as const) : ('a' as const),
            text: resolveAiChatMessageText(m),
          };
        })
        .filter((m: AskMessage) => m.text);
      return thinking ? [...mapped, { role: 'a' as const, text: '', pending: true }] : mapped;
    }

    const mapped = pastCallKey ? pastAskThreads.get(pastCallKey) || [] : [];
    return thinking ? [...mapped, { role: 'a' as const, text: '', pending: true }] : mapped;
  }, [session?.id, session?.AiInfo?.AiChat, thinking, pastCallKey, pastTick]);

  const canAsk = Boolean(session?.id) || canAskPast;

  /* Only the send button waits for an answer. The box stays typable: an agent
     on a call composes the next question while the last one is still coming
     back, and disabling the textarea mid-answer would blank a draft they are
     part-way through. */
  const canSend = canAsk && !thinking && !storedTranscriptLoading;

  const askDisabledReason = useMemo(() => {
    if (session?.id || canAskPast) return null;
    if (selectedCall) return 'Available when this call has a transcript';
    return 'Available once a call is connected';
  }, [session?.id, canAskPast, selectedCall]);

  const appendToThread = useCallback(
    (sessionId: string, entry: Record<string, any>) => {
      const current = sessionRef.current;
      const existingChat = Array.isArray(current?.AiInfo?.AiChat) ? current.AiInfo.AiChat : [];
      patchSessionAiInfo(sessionId, {
        AiAgentId: String(current?.AiInfo?.AiAgentId || '').trim(),
        AiToken: String(current?.AiInfo?.AiToken || '').trim(),
        AiChat: [...existingChat, entry],
      });
    },
    [patchSessionAiInfo],
  );

  const appendToPastThread = useCallback((key: string, entry: AskMessage) => {
    rememberPastThread(key, [...(pastAskThreads.get(key) || []), entry]);
    setPastTick((tick) => tick + 1);
  }, []);

  const ask = useCallback(
    async (question: string) => {
      const text = question.trim();
      if (!text) return;
      // One question at a time: the thread renders a single pending bubble, and
      // a second send would resolve them out of order.
      if (thinkingRef.current) return;

      const current = sessionRef.current;
      const sessionId = String(current?.id || '').trim();
      const past = selectedCallRef.current;
      const pastKey = !sessionId && past?.id ? past.id : '';
      const askingPast = Boolean(pastKey && hasStoredTranscript(past));

      if (!sessionId && !askingPast) {
        toast.error(
          past ? 'Copilot needs a transcript for this call.' : 'Copilot needs a connected call.',
        );
        return;
      }

      thinkingRef.current = true;
      setThinking(true);

      const finishPast = (answer: string) => {
        if (pastKey) appendToPastThread(pastKey, { role: 'a', text: answer });
      };

      try {
        if (sessionId) {
          appendToThread(sessionId, { me: true, text });
        } else if (pastKey) {
          appendToPastThread(pastKey, { role: 'q', text });
        }

        const sipCallId = sessionId ? sipCallIdOf(current) : sipCallIdFromCallRow(past);
        const stored = storedTranscriptRef.current;
        const context = sessionId
          ? buildAskContext(current)
          : past
            ? buildPastCallAskContext(past, stored)
            : '';

        // Say outright whether `context` carries call speech, rather than
        // leaving the backend to infer it from the wording of this file.
        const hasTranscript = sessionId
          ? hasLiveTranscript(current)
          : Boolean(stored.summary || stored.dialogue);

        const response = await captainFetch(`${CAPTAIN_API_BASE}/copilot/ask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: text,
            sipCallId,
            context,
            hasTranscript,
          }),
        });

        if (!response.ok) {
          // 401 is the one worth naming: it means the signed-in session did not
          // reach captain-api, which is a different problem from a bad answer.
          throw new Error(response.status === 401 ? 'unauthorized' : `http_${response.status}`);
        }

        const data = await response.json();
        const answer = String(data?.answer || '').trim() || answerForReason(String(data?.reason || ''));
        if (sessionId) {
          appendToThread(sessionId, { answer });
        } else {
          finishPast(answer);
        }
      } catch (error: any) {
        const unauthorized = String(error?.message || '') === 'unauthorized';
        const answer = unauthorized
          ? 'Copilot could not verify your session. Please sign in again.'
          : 'Copilot is unavailable right now. Please try again.';
        if (sessionId) {
          appendToThread(sessionId, { answer });
        } else {
          finishPast(answer);
        }
      } finally {
        thinkingRef.current = false;
        setThinking(false);
      }
    },
    [appendToPastThread, appendToThread],
  );

  const contextSummary = useMemo(() => {
    if (session) {
      const turnCount = Array.isArray(session.transcriptionMessages)
        ? session.transcriptionMessages.filter((m) => String(m?.msg || '').trim()).length
        : 0;
      return {
        hasContact: Boolean(session.contactInfo),
        turns: Math.min(turnCount, MAX_CONTEXT_TURNS),
        storedTranscript: false,
        loadingTranscript: false,
      };
    }
    if (canAskPast && selectedCall) {
      return {
        hasContact: Boolean(selectedCall.contactId),
        turns: 0,
        // What actually loaded — the CDR row saying a transcript file exists is
        // not the same as having it, and the chip must not claim one is being
        // sent when the fetch failed.
        storedTranscript: Boolean(storedTranscript.summary || storedTranscript.dialogue),
        loadingTranscript: storedTranscriptLoading,
      };
    }
    return null;
  }, [session, selectedCall, canAskPast, storedTranscript, storedTranscriptLoading]);

  return {
    ask,
    askDisabledReason,
    contextSummary,
    messages,
    canAsk,
    canSend,
    thinking,
    isPastCall: canAskPast,
  };
};
