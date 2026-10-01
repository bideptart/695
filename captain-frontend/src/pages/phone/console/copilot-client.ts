/* ============================================================================
 * COPILOT CLIENT — the frontend half of the agreed backend contract.
 *
 * Architecture decided with the team:
 *   - a dedicated `copilot` agent type (not the customer-facing chat agents)
 *   - past conversations live in a separate call store, queried at runtime
 *     (transcripts are NOT ingested into the marketing knowledge base)
 *   - proactive suggestions are pushed by a backend worker
 *   - transcript and suggested phrasings stay in the caller's language;
 *     coaching notes come back in the agent's UI language
 *
 * Two things differ from the original note, both because of where the backend
 * was actually built (captain-api):
 *
 *   - suggestions arrive on the NOTIFICATION socket, not the Ask-Copilot one.
 *     The worker follows the live transcript, and the transcript already
 *     reaches this console that way — so the cards travel the route their own
 *     input travels, and there is no second service to run or keep in step.
 *   - the routes are /api/captain/copilot/*, alongside every other captain
 *     endpoint, rather than /api/ai/*.
 *
 * Both were open questions; if the team decides otherwise, the socket is one
 * line here and the paths are three in @/services/api.
 *
 * `COPILOT_BACKEND_ENABLED` is the master switch. Either position is safe:
 *
 *   OFF (current) — the console runs entirely on its own derived output. The
 *     socket listener is not attached and no copilot request is made.
 *   ON — the `copilot.suggestion` listener attaches, so proactive cards and
 *     say-this-next render the moment the backend worker starts emitting, with
 *     no frontend release. `context` and `feedback` stay inert regardless until
 *     `copilotContext` / `copilotFeedback` exist in @/services/api — they are
 *     optional-chained, so they resolve to undefined rather than firing at a
 *     route that would 404 once per call.
 *
 * Live output always wins when present; the derived cards remain the fallback,
 * so a quiet backend degrades the panel rather than emptying it.
 *
 * Backend contract (captain-api: app/routers/copilot_assist.py):
 *   POST /api/captain/copilot/context   { sipCallId, phone, contactId }
 *        -> { brief: BriefRow[], facts: Record<string, string> }
 *   POST /api/captain/copilot/recap     { sipCallId, refresh? }
 *        -> { reason, happened, outcome[], outcomeNote, actions[], stats[],
 *             source: 'live'|'cached'|'measured'|'empty' }
 *   POST /api/captain/copilot/feedback  { sipCallId, suggestionId, vote, comment? }
 *   socket event `copilot.suggestion` on the notification socket
 *        -> { sipCallId, id, kind, level?, title, body, cites?, confidence,
 *             sayNext?: { text, language } }
 * ==========================================================================*/

import { useEffect, useMemo, useState } from 'react';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { getEnv } from '@/lib/utils';
import type { DialpadSession } from '@/context/dialpad-context';
import type { BriefRow, CopilotCard } from './copilot-adapter';

/**
 * Master switch for the copilot backend integration. See the header comment for
 * exactly what each position does.
 *
 * OFF UNLESS EXPLICITLY ENABLED, and deliberately so. captain-api cannot yet
 * tell which account a call belongs to — there is no domain-to-account map in
 * that service — so its copilot worker files every call under account 1, and
 * these requests carry no account identity of their own. Every tenant's console
 * would therefore read the same store, and "Why they are probably calling"
 * would show one customer's business to another.
 *
 * That is a data-protection problem, not a rough edge, so the switch is an
 * opt-in rather than a default. Enable it where the store holds a single
 * tenant's calls — a developer machine, or a single-tenant deployment — by
 * setting VITE_COPILOT_BACKEND_ENABLED=true. It must stay off on any shared
 * deployment until the account is resolved on both sides: see TODO(tenancy) in
 * captain-api's transcript_ingest_service.py.
 *
 * Off, the console runs on its own derived output, which is still built and is
 * the fallback whenever the backend is quiet either way.
 */
export const COPILOT_BACKEND_ENABLED =
  String(getEnv().VITE_COPILOT_BACKEND_ENABLED ?? '')
    .trim()
    .toLowerCase() === 'true';

export type CopilotSuggestion = CopilotCard & {
  confidence?: number;
  sayNext?: { text: string; language?: string };
};

/** The call id for a live session, derived the way the platform derives it. */
export const sipCallIdOf = (session: DialpadSession | null) => {
  if (!session) return '';
  const headers = session.headers || {};
  const header = (name: string) => {
    const entry = Object.entries(headers).find(
      ([k]) => k.trim().toLowerCase() === name.toLowerCase(),
    );
    const values = entry?.[1];
    return Array.isArray(values) && values.length ? String(values[0] || '').trim() : '';
  };
  return String(
    session.liveCallData?.sip_call_id || header('x-cid') || header('call-id') || '',
  ).trim();
};

/**
 * Compare two call ids the way the rest of the platform does.
 *
 * Each side of this feature derives the id differently and only some of them
 * normalise case — dialpad-context's own matcher lowercases, `sipCallIdOf`
 * above does not, and the backend stores and publishes it lowercased
 * (captain-api: app/services/copilot/ids.py). A case-sensitive comparison here
 * would silently drop every card for any call whose id carries an uppercase
 * character: no error, just a panel that never fills in.
 */
const sameCall = (a: unknown, b: unknown) =>
  String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/**
 * Proactive cards and say-this-next, pushed by the backend worker that follows
 * the transcript stream.
 *
 * Listens on the notification socket, which is where captain-api's worker
 * publishes: it relays through socket-api, the same hop the live transcript
 * takes to reach this console.
 */
export const useCopilotSuggestions = (session: DialpadSession | null) => {
  const { socketEventsManager } = useSocketEvents();
  const [suggestions, setSuggestions] = useState<CopilotSuggestion[]>([]);
  const sipCallId = sipCallIdOf(session);

  // a new call starts a clean slate
  useEffect(() => {
    setSuggestions([]);
  }, [session?.id]);

  useEffect(() => {
    if (!COPILOT_BACKEND_ENABLED || !socketEventsManager || !sipCallId) return;

    const onSuggestion = (payload: any) => {
      const data = Array.isArray(payload) ? payload[1] : payload;
      if (!data || typeof data !== 'object') return;
      // An agent can be on a second call while the first is wrapping up, so a
      // card for another call must not land on this one's panel.
      if (!sameCall(data.sipCallId, sipCallId)) return;

      setSuggestions((prev) => {
        const next: CopilotSuggestion = {
          id: String(data.id || `${Date.now()}`),
          kind: data.kind || 'context',
          level: data.level,
          title: String(data.title || 'Copilot'),
          body: String(data.body || ''),
          src: 'Copilot · live',
          source: 'live',
          cites: Array.isArray(data.cites) ? data.cites : undefined,
          confidence: typeof data.confidence === 'number' ? data.confidence : undefined,
          sayNext: data.sayNext,
        };
        // suggestions are replaced by id, so a refined one supersedes its draft
        const without = prev.filter((s) => s.id !== next.id);
        return [...without, next];
      });
    };

    socketEventsManager.on('copilot.suggestion', onSuggestion);
    return () => {
      socketEventsManager.off('copilot.suggestion', onSuggestion);
    };
  }, [socketEventsManager, sipCallId]);

  const sayNext = useMemo(() => {
    const withSay = suggestions.filter((s) => s.sayNext?.text);
    const latest = withSay[withSay.length - 1];
    return latest?.sayNext
      ? { text: latest.sayNext.text, src: 'Copilot · live', source: 'live' as const }
      : null;
  }, [suggestions]);

  return {
    /** empty until the backend ships — callers fall back to derived cards */
    cards: COPILOT_BACKEND_ENABLED ? suggestions : [],
    sayNext: COPILOT_BACKEND_ENABLED ? sayNext : null,
    isLive: COPILOT_BACKEND_ENABLED,
  };
};

/**
 * Pre-call brief rows from the call store.
 *
 * Returns only the rows the console cannot work out for itself — in practice
 * "Why they are probably calling", which needs a summary of earlier calls.
 * Null on any failure, so `buildBrief()`'s honest "not connected" row stands
 * rather than the section disappearing.
 *
 * This request is also how the call store learns the caller's number: nothing
 * in a transcript event carries one, and the backend stamps it on the call
 * from `phone` here. Prior-call lookups for this number depend on it, so the
 * request is worth making even when the answer comes back empty.
 */
export const useCopilotContext = (session: DialpadSession | null) => {
  const [brief, setBrief] = useState<BriefRow[] | null>(null);
  const sipCallId = sipCallIdOf(session);
  const phone = String(session?.remoteNumber || '').trim();

  useEffect(() => {
    if (!COPILOT_BACKEND_ENABLED || (!sipCallId && !phone)) {
      setBrief(null);
      return;
    }
    let cancelled = false;
    // Deliberately lazy: the endpoint is only imported when the flag is on, so
    // no dead route reference ships while the backend is pending.
    import('@/services/api')
      .then((api: any) => api.copilotContext?.({ sipCallId, phone }))
      .then((res: any) => {
        if (cancelled) return;
        const rows = res?.data?.data?.result?.brief || res?.data?.brief;
        setBrief(Array.isArray(rows) ? rows : null);
      })
      .catch(() => {
        if (!cancelled) setBrief(null);
      });
    return () => {
      cancelled = true;
    };
  }, [sipCallId, phone]);

  return brief;
};

/**
 * The post-call recap for the Summary tab.
 *
 * Two parts arrive together and are trusted differently. `stats` — talk ratio,
 * turn count, duration — is measured from the stored transcript and is exact.
 * The prose is a model's reading of the call, and comes back empty rather than
 * invented when no model is configured; `source` says which happened:
 *
 *   live      prose generated for this call just now
 *   cached    the same prose, read back rather than regenerated
 *   measured  stats only — no model configured, or it failed
 *   empty     no such call in the store
 *
 * Recap is only fetched once a call has something to summarise, so it is keyed
 * on the id of the call being looked at rather than fired while one is live.
 */
export const useCopilotRecap = (sipCallId: string, enabled = true) => {
  const [recap, setRecap] = useState<any | null>(null);
  const [isLoading, setLoading] = useState(false);

  useEffect(() => {
    if (!COPILOT_BACKEND_ENABLED || !enabled || !sipCallId) {
      setRecap(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    import('@/services/api')
      .then((api: any) => api.copilotRecap?.({ sipCallId }))
      .then((res: any) => {
        if (cancelled) return;
        const data = res?.data?.data?.result || res?.data;
        // `empty` means the store has never seen this call — treated as no
        // recap at all, so the caller falls back rather than rendering blanks.
        setRecap(data && data.source !== 'empty' ? data : null);
      })
      .catch(() => {
        if (!cancelled) setRecap(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sipCallId, enabled]);

  return { recap, isLoading };
};

/** Thumbs up/down on a suggestion — the training signal for the copilot. */
export const sendCopilotFeedback = async (input: {
  sipCallId: string;
  suggestionId: string;
  vote: 'up' | 'down';
  comment?: string;
}) => {
  if (!COPILOT_BACKEND_ENABLED) return false;
  try {
    const api: any = await import('@/services/api');
    await api.copilotFeedback?.(input);
    return true;
  } catch {
    return false;
  }
};
