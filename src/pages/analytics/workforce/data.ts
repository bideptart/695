import { useContext, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SocketEvents } from '@/context/socket-events-context';
import { useAgentDay } from '@/hooks/use-agent-day';
import { useAgentDuty, useBreakReasons } from '@/hooks/use-agent-duty';
import { useCompanyTimeZone } from '@/hooks/use-company-time-zone';
import { UsersDirectoryContext } from '@/context/users-directory-context';
import { directoryName } from '@/lib/agent-day-rows';
import { categoryOf } from '@/lib/break-reasons';
import { activityCategoriesOf, adherenceRequest, todayIn } from '@/lib/workforce';
import {
  isTimeOffDay,
  outMinutes,
  rtaRowOf,
  type BreakRowLike,
  type RtaRow,
  type ScheduleRowLike,
  type SummaryRowLike,
} from '@/lib/workforce-analytics';
import { listSchedules } from '@/services/api';
import { useAnalyticsTargets } from '../data/targets';
import { useViewerReach, type ViewerReach } from '../reach';

/**
 * The reads every Workforce page shares. Each one is a request the product
 * already makes elsewhere, under the same cache key where one exists, so two
 * pages (or a page and its dashboard widget) share one answer:
 *
 *  - schedules: POST /api/call-queue/workforce/schedule/list (key ['workforce', 'schedules', …]);
 *  - the live duty list: useAgentDuty (the header's duty chip runs the same
 *    request and socket feed, so a Workforce page adds no poller of its own);
 *  - the agent-day summary with include_scheduled + activity_categories
 *    (key ['agentDay', 'summary', …]), as Reports › Adherence asked for it;
 *  - activity codes from company settings `break_reasons`.
 *
 * Days are counted in the company's zone (the zone schedules are written in).
 *
 * Every per-person row is cut to the viewer's reach (../reach.ts) before a
 * page sees it: these services answer more people than a group or office
 * manager may see.
 */

/** 403: the server (gateway v5) refused people outside the caller's reach. Read as "nothing for you", not a failure. */
const refusedOf = (error: unknown) => Number((error as any)?.response?.status) === 403;

/** Rows of people inside the reach; none until the reach is known. */
const inReach = <T extends { user_uuid?: unknown }>(rows: T[], reach: ViewerReach): T[] =>
  reach.all ? rows : reach.ready ? rows.filter((r) => reach.has(r?.user_uuid)) : [];

const unwrap = (reply: any) => reply?.data?.data ?? reply?.data ?? reply;

/** The company's zone, today in it, and the minute of the day - re-read every 30 seconds, no request. */
export const useWfClock = (tickMs = 30000) => {
  const zone = useCompanyTimeZone();
  const tz = zone.timeZone;
  const [nowMs, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), tickMs);
    return () => window.clearInterval(id);
  }, [tickMs]);
  const { today, nowMin } = useMemo(() => {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(nowMs))
      .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
    return {
      today: todayIn(tz),
      nowMin: Number(parts.hour) * 60 + Number(parts.minute) + Number(parts.second) / 60,
    };
  }, [tz, nowMs]);
  return { tz, zoneLabel: zone.label, today, nowMin, nowMs };
};

/** Activity codes: their names, categories (what each expects) and break allowances. */
export const useWfCodes = () => {
  const { reasons, isPending } = useBreakReasons();
  return useMemo(() => {
    const categories = activityCategoriesOf(reasons);
    const allowances: Record<string, number> = {};
    reasons.forEach((r) => {
      if (r?.id && Number(r?.limit_minutes) > 0) allowances[r.id] = Number(r.limit_minutes);
    });
    const byId = new Map(reasons.map((r) => [String(r.id).toLowerCase(), r]));
    const nameOf = (code: string | null | undefined): string => {
      const c = String(code || '').toLowerCase();
      if (!c) return 'Not scheduled';
      if (c === 'on_queue') return 'On queue';
      return byId.get(c)?.name || c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
    };
    const categoryLabel = (code: string | null | undefined): string => {
      const c = String(code || '').toLowerCase();
      if (c === 'on_queue') return 'On queue';
      const r = byId.get(c);
      return r ? categoryOf(r.category).label : '';
    };
    return { reasons, categories, allowances, nameOf, categoryLabel, ready: !isPending };
  }, [reasons, isPending]);
};

/** Names for a person, from the people list first, then whatever the rows carried. */
export const useWfNames = (enabled = true) => {
  const directory = useContext(UsersDirectoryContext);
  const { ensureUsersDirectory, users } = directory;
  useEffect(() => {
    if (enabled) ensureUsersDirectory();
  }, [enabled, ensureUsersDirectory]);
  return useMemo(() => {
    const map = new Map<string, { name: string; extension: string }>();
    (users || []).forEach((u: any) => {
      if (u?.uuid) map.set(String(u.uuid), { name: directoryName(u), extension: String(u?.extension || u?.user_info?.extension || '') });
    });
    return (uuid: string, fallback?: string) => map.get(uuid)?.name || (fallback && fallback !== uuid ? fallback : '') || 'Unknown person';
  }, [users]);
};

/** Schedules for a span of days. Same key as the schedule editor, so they share one answer. */
export const useWfSchedules = (from: string, to: string, opts: { enabled?: boolean; refetchMs?: number } = {}) => {
  const reach = useViewerReach();
  const q = useQuery({
    queryKey: ['workforce', 'schedules', { date_from: from, date_to: to }],
    queryFn: async () => unwrap(await listSchedules({ date_from: from, date_to: to })),
    enabled: opts.enabled !== false && Boolean(from && to),
    staleTime: 30 * 1000,
    refetchInterval: opts.refetchMs,
    select: (d: any) => (Array.isArray(d?.rows) ? d.rows : []) as ScheduleRowLike[],
  });
  const refused = q.isError && refusedOf(q.error);
  const data = useMemo(() => (refused ? [] : q.data ? inReach(q.data, reach) : q.data), [q.data, reach, refused]);
  return {
    data,
    isPending: !refused && (q.isPending || (!reach.all && !reach.ready)),
    isError: q.isError && !refused,
    refused,
    fetchStatus: q.fetchStatus,
    refetch: q.refetch,
  };
};

/** The agent-day summary over a span, asked the way the adherence report asks it. */
export const useWfSummary = (from: string, to: string, tz: string, opts: { enabled?: boolean; refetchMs?: number } = {}) => {
  const codes = useWfCodes();
  const params = useMemo(() => ({ ...adherenceRequest(from, to, codes.reasons), timezone: tz }), [from, to, codes.reasons, tz]);
  const day = useAgentDay('summary', params, { enabled: opts.enabled !== false && codes.ready && Boolean(tz), refetchInterval: opts.refetchMs });
  const reach = useViewerReach();
  const refused = day.isError && refusedOf(day.error);
  const rows = useMemo(() => (refused ? [] : inReach(day.rows, reach)), [day.rows, reach, refused]);
  return { ...day, rows, refused, isError: day.isError && !refused, isPending: !refused && (day.isPending || (!reach.all && !reach.ready)) };
};

/** Every break in a span, each with its reason's allowance. */
export const useWfBreaks = (from: string, to: string, tz: string, opts: { enabled?: boolean } = {}) => {
  const codes = useWfCodes();
  const day = useAgentDay('breaks', { date_from: from, date_to: to, timezone: tz, allowances: codes.allowances }, { enabled: opts.enabled !== false && codes.ready && Boolean(tz) });
  const reach = useViewerReach();
  const refused = day.isError && refusedOf(day.error);
  const rows = useMemo(() => (refused ? [] : inReach(day.rows as BreakRowLike[], reach)), [day.rows, reach, refused]);
  return { ...day, rows, refused, isError: day.isError && !refused, isPending: !refused && (day.isPending || (!reach.all && !reach.ready)) };
};

/** user|date → schedule row, and whether a summary row is a time-off day. */
export const scheduleIndex = (rows: ScheduleRowLike[] | undefined) => {
  const map = new Map<string, ScheduleRowLike>();
  (rows || []).forEach((r) => map.set(`${r.user_uuid}|${r.date}`, r));
  return map;
};
export const timeOffTest = (index: Map<string, ScheduleRowLike>, categories: Record<string, string>) => (row: SummaryRowLike) => {
  const s = index.get(`${row.user_uuid}|${row.date}`);
  return Boolean(s?.published) && isTimeOffDay(s, categories);
};

export type LiveRow = RtaRow & {
  name: string;
  duty: any;
  summary: SummaryRowLike | null;
  /** Today's adherence so far, from the summary (null when not measured). */
  today: number | null;
  onCall: boolean;
  outMin: number;
};

/**
 * Real-time adherence: today's published schedule joined in the browser with
 * the live duty list. No server route compares them live yet.
 */
export const useWfLive = (opts: { enabled?: boolean } = {}) => {
  const enabled = opts.enabled !== false;
  const viewer = useViewerReach();
  const clock = useWfClock();
  const codes = useWfCodes();
  const nameOf = useWfNames(enabled);
  const { targets } = useAnalyticsTargets();
  const duty = useAgentDuty();
  const schedules = useWfSchedules(clock.today, clock.today, { enabled, refetchMs: 60000 });
  const summary = useWfSummary(clock.today, clock.today, clock.tz, { enabled, refetchMs: 60000 });
  const { usersOnlineStatus } = useContext(SocketEvents) as any;

  const rows: LiveRow[] = useMemo(() => {
    const sched = new Map<string, ScheduleRowLike>();
    (schedules.data || []).forEach((r) => r.date === clock.today && sched.set(r.user_uuid, r));
    const sum = new Map<string, SummaryRowLike>();
    (summary.rows as SummaryRowLike[]).forEach((r) => sum.set(String(r.user_uuid), r));
    const people = new Set<string>();
    if (viewer.level === 'own') {
      if (duty.myUuid) people.add(duty.myUuid);
    } else {
      sched.forEach((_, k) => people.add(k));
      sum.forEach((_, k) => people.add(k));
      /* Everyone on the company's queues the viewer can see; schedules and
         figures above are already cut to the reach. */
      Object.keys(duty.byUser || {}).forEach((k) => viewer.has(k) && people.add(k));
    }
    const presenceByExt = new Map<string, any>();
    (usersOnlineStatus || []).forEach((u: any) => presenceByExt.set(String(u?.userId ?? '').trim(), u));
    return [...people].map((uuid) => {
      const d = (duty.byUser || {})[uuid] || null;
      const s = sum.get(uuid) || null;
      const row = rtaRowOf({ user_uuid: uuid, schedule: sched.get(uuid), duty: d, categories: codes.categories, nowMin: clock.nowMin, nowMs: clock.nowMs });
      const presence = d?.extension ? presenceByExt.get(String(d.extension).trim()) : null;
      const timeOffToday = sched.get(uuid) ? isTimeOffDay(sched.get(uuid), codes.categories) && Boolean(sched.get(uuid)?.published) : false;
      return {
        ...row,
        name: nameOf(uuid, d?.name || s?.name),
        duty: d,
        summary: s,
        today: !timeOffToday && typeof s?.adherence === 'number' ? s.adherence : null,
        onCall: Boolean(d?.on_call || presence?.onCall),
        outMin: outMinutes(row, clock.nowMs),
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [schedules.data, summary.rows, duty.byUser, duty.myUuid, viewer, codes.categories, clock, nameOf, usersOnlineStatus]);

  const scheduled = rows.filter((r) => r.judged);
  const out = scheduled.filter((r) => !r.ok).sort((a, b) => b.outMin - a.outMin);
  return {
    clock,
    codes,
    rows,
    scheduled,
    out,
    alerting: out.filter((r) => r.outMin >= targets.outOfAdherenceMinutes),
    inAdherence: scheduled.length - out.length,
    offDuty: scheduled.filter((r) => r.offNow),
    summaryRows: summary.rows as SummaryRowLike[],
    scheduleRows: schedules.data || [],
    pending: (schedules.isPending && schedules.fetchStatus !== 'idle') || (summary.isPending && enabled && codes.ready),
    failed: schedules.isError,
    myUuid: duty.myUuid,
    canDecide: duty.canManageOthers,
  };
};
