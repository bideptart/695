import moment from 'moment';
import { pct } from '../kit/format';

/*
 * Captain's figures, worked out ONCE from captain-api's assistants report.
 *
 * Every Captain number Analytics shows - the Captain live tiles, the Overview
 * card, every Dashboards widget and the Assistants page - comes through
 * `captainFigures`, so the same range always gives the same numbers. The only
 * other Captain source is the live call feed, and it is used for one thing:
 * how many AI calls are going on right now (`aiLiveCalls`).
 *
 * The legacy AI board (campaign-api live_calls) is not read: it counts only
 * AI dialler calls still in progress, deletes them at the end of the call and
 * never records intent or sentiment, so its "today" totals contradicted these.
 */

interface ChatFigures {
  conversations: number;
  ai_only: number;
  handed: number;
  handed_by_ai: number;
  taken_over: number;
  no_message?: number;
  resolved?: number;
  open?: number;
  avg_seconds?: number | null;
  median_seconds: number | null;
  csat_avg: number | null;
  csat_count: number;
}

interface CallFigures {
  calls: number;
  calls_ai_resolved: number;
  calls_transferred: number;
  calls_unfinished: number;
  calls_no_exchange: number;
  call_avg_seconds?: number | null;
  call_median_seconds: number | null;
}

export interface Reason {
  reason: string;
  count: number;
}

export interface ServerAssistants {
  totals: ChatFigures & CallFigures & { leads: number };
  assistants: (ChatFigures & CallFigures & { id: string; name: string; leads: number })[];
  by_day: { day: string; conversations: number; ai_only: number; handed: number; calls: number; calls_ai_resolved: number; calls_transferred: number }[];
  /** Not sent today: the report counts by day. Read if a later server kit adds it. */
  by_hour?: { hour: string | number; conversations: number; ai_only: number; calls: number; calls_ai_resolved: number }[];
  handover: { chat: Reason[]; chat_ai_reasons: Reason[]; chat_ai_reasons_since: string | null; voice: Reason[] };
}

/* The goal "Solved by AI" is judged against is a company setting now:
   useAnalyticsTargets().targets.captainSolvedGoalPct (data/targets.ts). */

/** Solved without a person, chats and calls together: the AI's containment. */
export const solvedByAi = (r: Pick<ChatFigures, 'ai_only' | 'conversations'> & Pick<CallFigures, 'calls_ai_resolved' | 'calls'>) =>
  pct((r.ai_only || 0) + (r.calls_ai_resolved || 0), (r.conversations || 0) + (r.calls || 0));

/** "caller asked for a person" and "Customer asked for a person" are one reason. */
const reasonKey = (r: string) =>
  r
    .trim()
    .replace(/^(the )?(caller|customer|visitor) asked for a (person|human)$/i, 'Asked for a person')
    .replace(/^./, (c) => c.toUpperCase());

/** Hand-over reasons from chats and calls, merged into one list, largest first. */
export const mergeReasons = (...lists: (Reason[] | null | undefined)[]) => {
  const m = new Map<string, number>();
  lists.forEach((list) =>
    (Array.isArray(list) ? list : []).forEach((x) => {
      if (!x || !x.count) return;
      const k = reasonKey(String(x.reason || 'No reason given'));
      m.set(k, (m.get(k) || 0) + x.count);
    }),
  );
  return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
};

/** Every hand-over reason the report has, chats and calls in one list. */
export const handoverReasons = (data: ServerAssistants) => {
  const chat = (data.handover?.chat || []).filter((x) => x.count > 0);
  const ai = data.handover?.chat_ai_reasons || [];
  /* The AI's own reasons replace "The AI handed the chat over" when they were logged. */
  const chatList = ai.length ? [...ai, ...chat.filter((x) => !/^The AI handed/i.test(x.reason))] : chat;
  return mergeReasons(chatList, data.handover?.voice);
};

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export interface CaptainFigures {
  /** AI chats (website and messaging) in the range. */
  chats: number;
  /** Of those, still open. */
  chatsOpen: number;
  /** AI calls answered by an assistant. */
  calls: number;
  /** Of those, transferred to a person. */
  callsTransferred: number;
  /** Chats answered by AI only + calls resolved by AI. */
  solved: number;
  /** solved ÷ (chats + calls), as a percentage; null when there was nothing. */
  solvedPct: number | null;
  /** Chats handed over + calls transferred. */
  handed: number;
  handedChats: number;
  handedCalls: number;
  leads: number;
  reasons: { label: string; value: number }[];
  /** Per day: conversations (chats + calls) and the solved share. */
  byDay: { day: string; label: string; conversations: number; chats: number; calls: number; solvedPct: number | null }[];
  /** Per hour, only if the report sends it (it does not today). */
  byHour: { label: string; conversations: number }[] | null;
  assistants: { id: string; name: string; conversations: number; solvedPct: number | null; handed: number; leads: number }[];
}

/** The one place a Captain total is worked out. */
export const captainFigures = (data: ServerAssistants): CaptainFigures => {
  const t = (data?.totals || {}) as ServerAssistants['totals'];
  const days = Array.isArray(data?.by_day) ? data.by_day : [];
  const hours = Array.isArray(data?.by_hour) ? data.by_hour : null;
  return {
    chats: n(t.conversations),
    chatsOpen: n(t.open),
    calls: n(t.calls),
    callsTransferred: n(t.calls_transferred),
    solved: n(t.ai_only) + n(t.calls_ai_resolved),
    solvedPct: solvedByAi(t),
    handed: n(t.handed) + n(t.calls_transferred),
    handedChats: n(t.handed),
    handedCalls: n(t.calls_transferred),
    leads: n(t.leads),
    reasons: data ? handoverReasons(data) : [],
    byDay: days.map((d) => ({
      day: d.day,
      label: moment(d.day).format('D MMM'),
      conversations: n(d.conversations) + n(d.calls),
      chats: n(d.conversations),
      calls: n(d.calls),
      solvedPct: solvedByAi(d),
    })),
    byHour: hours
      ? hours.map((h) => ({ label: typeof h.hour === 'number' ? `${String(h.hour).padStart(2, '0')}:00` : String(h.hour), conversations: n(h.conversations) + n(h.calls) }))
      : null,
    assistants: (Array.isArray(data?.assistants) ? data.assistants : []).map((r) => ({
      id: String(r.id),
      name: String(r.name || 'Assistant'),
      conversations: n(r.conversations) + n(r.calls),
      solvedPct: solvedByAi(r),
      handed: n(r.handed) + n(r.calls_transferred),
      leads: n(r.leads),
    })),
  };
};

/* ---------- right now, from the live call feed ---------- */

const AI_CONTEXTS = new Set(['ai', 'ai-conference']);

/** A live call the switch routed to an AI assistant (the same test esl-manager uses). */
export const isAiLiveCall = (c: any) => {
  if (!c) return false;
  const path: unknown[] = Array.isArray(c.context_path) ? c.context_path : [];
  return (
    String(c.call_type || '').toLowerCase() === 'ai' ||
    String(c.forward_type || '').toUpperCase() === 'AI' ||
    AI_CONTEXTS.has(String(c.current_context || '').toLowerCase()) ||
    path.some((p) => AI_CONTEXTS.has(String(p).toLowerCase()))
  );
};

/** AI calls in progress now. A call the AI has already passed to a person is no longer the AI's. */
export const aiLiveCalls = (liveCalls: unknown): any[] =>
  (Array.isArray(liveCalls) ? liveCalls : []).filter(
    (c: any) => isAiLiveCall(c) && String(c?.ai_agent_status || '').toLowerCase() !== 'transferred' && String(c?.status || '').toLowerCase() !== 'ended',
  );
