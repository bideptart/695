import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  aiTopicsReport,
  callsRingsReport,
  coachingNoteCreate,
  coachingNoteDelete,
  coachingNoteUpdate,
  coachingNotesList,
  monitorSessionsReport,
  resultOf,
  smsByPersonReport,
  type CoachingNote,
  type MonitorSessionsBody,
  type RangeBody,
} from '@/services/api/analytics-api';
import { useAnalyticsCapabilities } from '../capabilities';
import { serverReportQuery } from '../speed';

/*
 * The reports that close the "Needs backend work" gaps
 * (server/analytics-kits/CONTRACT-backend-gaps.md). Every hook asks the
 * server only while /api/analytics/capabilities names its key, and says
 * `on: false` otherwise, so each page keeps today's fallback and its honest
 * note until the server kit is installed. Range reports share the Business
 * Phone report cache rules (serverReportQuery: shown at once on a revisit,
 * refreshed behind it when older than a minute).
 */

const useGated = <T,>(key: string, fetcher: (body: any) => Promise<any>, body: RangeBody, enabled = true) => {
  const caps = useAnalyticsCapabilities();
  const on = caps.has(key);
  const q = useQuery({ ...serverReportQuery<T>(key, fetcher, body), enabled: on && enabled });
  return {
    on,
    ready: caps.ready,
    data: on ? q.data : undefined,
    isPending: on && enabled && q.isPending,
    isError: q.isError,
  };
};

/* ---------- 1. rings offered to a person, per queue ---------- */

export interface RingRow {
  user_uuid: string;
  extension?: string;
  queue_uuid: string | null;
  route_type?: string;
  offered: number;
  answered: number;
  not_answered: number;
  avg_ring_seconds: number | null;
}

export const useCallsRings = (body: RangeBody, enabled = true) =>
  useGated<{ rows?: RingRow[]; totals?: Record<string, number> }>('calls-rings', callsRingsReport, body, enabled);

/* ---------- 4. texts per person ---------- */

export interface SmsPersonRow {
  user_uuid: string;
  pending?: number;
  sent: number;
  delivered: number;
  failed: number;
  received: number;
  cost: number | null;
}

export const useSmsByPerson = (body: RangeBody, enabled = true) =>
  useGated<{ rows?: SmsPersonRow[] }>('sms-by-person', smsByPersonReport, body, enabled);

/* ---------- 9. monitoring sessions ---------- */

export interface MonitorSession {
  id: string;
  actor_uuid: string;
  actor_name: string;
  action: string;
  call_id: string;
  target_agent_uuid: string | null;
  queue_uuid: string | null;
  started_at: string;
  ended_at: string | null;
}

export const useMonitorSessions = (body: MonitorSessionsBody, enabled = true) =>
  useGated<{ rows?: MonitorSession[]; totals?: Record<string, number> }>('monitor-sessions', monitorSessionsReport, body, enabled);

export const MONITOR_ACTION: Record<string, string> = {
  listen: 'Listen',
  whisper: 'Whisper',
  barge: 'Barge',
  intercept: 'Intercept',
  hangup: 'Hang up',
  'hang-up': 'Hang up',
  hang_up: 'Hang up',
};
export const monitorActionLabel = (a: string) => MONITOR_ACTION[String(a || '').toLowerCase()] || (a ? a.charAt(0).toUpperCase() + a.slice(1) : 'Monitor');

/** Seconds a session lasted, or null while it is still going or unreadable. */
export const sessionSeconds = (s: Pick<MonitorSession, 'started_at' | 'ended_at'>) => {
  const a = Date.parse(String(s.started_at));
  const b = s.ended_at ? Date.parse(String(s.ended_at)) : NaN;
  return Number.isFinite(a) && Number.isFinite(b) && b >= a ? (b - a) / 1000 : null;
};

/* ---------- 10. what calls were about ---------- */

export interface TopicRow {
  topic: string;
  calls: number;
  share: number | null;
  avg_sentiment: number | null;
}
export interface TopicsReport {
  rows?: TopicRow[];
  by_agent?: { user_uuid: string; name?: string; calls: number; top_topics: (string | { topic: string; calls?: number })[] }[];
  measured_calls?: number;
}

export const useAiTopics = (body: RangeBody, enabled = true) => useGated<TopicsReport>('ai-topics', aiTopicsReport, body, enabled);

export const topicName = (t: string | { topic: string }) => (typeof t === 'string' ? t : String(t?.topic || ''));

/** A topic's share as a percentage: the report sends a fraction of the measured calls (a call can have several topics). */
export const sharePct = (share: number | null | undefined) => {
  if (share == null || !Number.isFinite(Number(share))) return null;
  const n = Number(share);
  return n <= 1 ? n * 100 : n;
};

/* ---------- 2. coaching notes ---------- */

const NOTES_KEY = 'analyticsCoachingNotes';

export const useCoachingNotes = (userUuid: string, enabled = true) => {
  const caps = useAnalyticsCapabilities();
  const on = caps.has('coaching-notes');
  const client = useQueryClient();
  const q = useQuery({
    queryKey: [NOTES_KEY, userUuid],
    enabled: on && enabled && Boolean(userUuid),
    staleTime: 60 * 1000,
    retry: false,
    queryFn: async () => {
      const r = resultOf<{ rows?: CoachingNote[]; access?: { write?: boolean; as?: string } }>(await coachingNotesList({ user_uuid: userUuid }));
      return { rows: (Array.isArray(r?.rows) ? r.rows : []) as CoachingNote[], write: typeof r?.access?.write === 'boolean' ? r.access.write : null };
    },
  });
  const refresh = () => client.invalidateQueries({ queryKey: [NOTES_KEY, userUuid] });
  const create = useMutation({ mutationFn: (b: { note: string; tags?: string[]; sipcall_id?: string }) => coachingNoteCreate({ user_uuid: userUuid, ...b }), onSuccess: refresh });
  const update = useMutation({ mutationFn: (b: { id: string; note: string; tags?: string[] }) => coachingNoteUpdate(b), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => coachingNoteDelete({ id }), onSuccess: refresh });
  const rows = useMemo(() => [...(q.data?.rows || [])].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))), [q.data]);
  /** What the server says this viewer may do (list answers access.write); null when it does not say. */
  const write = q.data ? q.data.write : null;
  return { on, ready: caps.ready, rows, write, isPending: on && enabled && q.isPending, isError: q.isError, create, update, remove };
};

export const errorWords = (error: any, fallback: string) =>
  error?.response?.data?.message || error?.response?.data?.error?.message || (typeof error?.message === 'string' && !/status code/i.test(error.message) ? error.message : '') || fallback;
