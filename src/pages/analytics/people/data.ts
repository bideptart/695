import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAgentDuty } from '@/hooks/use-agent-duty';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { getMonitoringLiveCalls, isActiveMonitoringCall } from '@/pages/monitoring/live-call-helpers';
import { occupancyTotals, rtaRowOf, type RtaRow, type ScheduleRowLike, type SummaryRowLike } from '@/lib/workforce-analytics';
import { queueKeyOf } from '@/lib/queue-service-target';
import { getUserList, callQueueList } from '@/services/api';
import { callsListReport, callsUsersReport, resultOf, type RangeBody } from '@/services/api/analytics-api';
import { useAnalyticsCapabilities } from '../capabilities';
import { liveRefreshFor, serverReportQuery } from '../speed';
import { usePhoneDepartments } from '../phone/live-sources';
import { todayBody, useScopedPeople, useViewerReach } from '../reach';
import {
  extensionOf,
  groupNamesByKey,
  groupsFrom,
  groupsOfPerson,
  nameOf,
  personNow,
  presenceFor,
  type PersonNow,
} from '../phone/presence-model';
import { useWfClock, useWfCodes, useWfSchedules, useWfSummary } from '../workforce/data';

/*
 * The reads behind People and a person's page. Every one is a request the
 * app already makes, under the same cache key, so People adds no poller:
 *
 *  - who: POST /api/user/list, cut here to the viewer's reach (the server
 *    answers the whole company; see ../reach.ts), departments for groups;
 *  - now: presence and the live-call board from the socket feed, the queue
 *    duty list (useAgentDuty, the header's own request and socket updates);
 *  - today: the agent-day summary for today (adherence, occupancy, handle
 *    time; the same request Real-time adherence makes) and today's published
 *    schedules; calls, missed and talk per person from report/calls/users
 *    (the same request People & groups makes for today);
 *  - one person's calls: report/calls/list with user_uuids (contract:
 *    server/analytics-kits/CONTRACT-calls-list.md - "narrows to calls those
 *    people took part in, never widens the caller's scope").
 */

export interface Usage {
  in: number;
  out: number;
  internal: number;
  missed: number;
  voicemail: number;
  talk: number;
  /** Every call they took part in: answered incoming, outgoing and internal. */
  calls: number;
}

export interface PersonRow {
  uuid: string;
  user: any;
  name: string;
  ext: string;
  email: string;
  role: string;
  groups: string[];
  office: string;
  officeId: string;
  now: PersonNow;
  presence: any;
  duty: any | null;
  rta: RtaRow | null;
  summary: SummaryRowLike | null;
  usage: Usage | null;
  /** Handle time per connected call today (talk + wrap-up on duty), from the agent-day summary. */
  aht: number | null;
  occupancy: number | null;
  adherence: number | null;
}

const str = (v: unknown) => String(v ?? '').trim();

const ROLE_WORDS: Record<string, string> = {
  ACCOUNT_OWNER: 'Account owner',
  ADMIN: 'Admin',
  MANAGER: 'Location admin',
  'SUB-ADMIN': 'Group admin',
  SUPERVISOR: 'Supervisor',
  AGENT: 'Agent',
  USER: 'User',
};

export const roleOf = (u: any) => {
  const custom = str(u?.custom_role_data?.name);
  if (custom) return custom;
  const key = str(u?.role_data?.name || u?.role).toUpperCase();
  return ROLE_WORDS[key] || (key ? key.charAt(0) + key.slice(1).toLowerCase() : '');
};

export const officeOf = (u: any) => ({
  name: str(u?.site?.name || u?.site_detail?.name || u?.site_name),
  id: str(u?.site_uuid || u?.site?.uuid),
});

export const usageOf = (r: any): Usage => {
  const n = (v: unknown) => Number(v) || 0;
  return {
    in: n(r?.in),
    out: n(r?.out),
    internal: n(r?.internal),
    missed: n(r?.missed),
    voicemail: n(r?.voicemail),
    talk: n(r?.talk_seconds),
    calls: n(r?.in) + n(r?.out) + n(r?.internal),
  };
};

/** Talk + wrap-up per connected call, from agent-day rows (null without a call). */
export const ahtOf = (rows: SummaryRowLike[]) => {
  const calls = rows.reduce((s, r) => s + (Number(r.connected_calls) || 0), 0);
  if (!calls) return null;
  return rows.reduce((s, r) => s + (Number(r.on_call_s) || 0) + (Number(r.wrapup_s) || 0), 0) / calls;
};

export { todayBody };

/** The calls/users report for a range (the same cache entry People & groups uses). */
export const useCallsUsers = (body: RangeBody, enabled = true) => {
  const caps = useAnalyticsCapabilities();
  const on = caps.has('calls-users');
  const q = useQuery({ ...serverReportQuery<{ rows: any[] }>('calls-users', callsUsersReport, body), enabled: on && enabled });
  const byUser = useMemo(() => {
    const map = new Map<string, Usage>();
    (q.data?.rows || []).forEach((r: any) => r?.user_uuid && map.set(String(r.user_uuid), usageOf(r)));
    return map;
  }, [q.data]);
  return { on, ready: caps.ready, byUser, rows: q.data?.rows || [], isPending: on && q.isPending, isError: q.isError };
};

/** The signed-in person. */
export const useMeUuid = () => {
  const { user } = useUser() as any;
  return String(user?.uuid || user?.user_info?.uuid || '');
};

/** Live calls on the board, as Calls & presence reads them. */
export const useActiveCalls = () => {
  const { usersOnlineStatus, liveCalls, eventLiveCallsData } = useSocketEvents();
  const presence = useMemo(() => (Array.isArray(usersOnlineStatus) ? usersOnlineStatus : []), [usersOnlineStatus]);
  const calls = useMemo(() => (getMonitoringLiveCalls(liveCalls, eventLiveCallsData) || []).filter(isActiveMonitoringCall), [liveCalls, eventLiveCallsData]);
  return { presence, calls };
};

/** Everyone in scope, now and today. */
export const usePeopleFloor = ({ wfOn }: { wfOn: boolean }) => {
  const roster = useScopedPeople();
  const departments = usePhoneDepartments();
  const { presence, calls } = useActiveCalls();
  const duty = useAgentDuty();
  const clock = useWfClock();
  const codes = useWfCodes();
  const schedules = useWfSchedules(clock.today, clock.today, { enabled: wfOn, refetchMs: 60000 });
  const summary = useWfSummary(clock.today, clock.today, clock.tz, { refetchMs: 60000 });
  const usage = useCallsUsers(todayBody());

  const groups = useMemo(() => groupsFrom(departments.data || []), [departments.data]);

  const rows: PersonRow[] = useMemo(() => {
    const byKey = groupNamesByKey(groups);
    const sched = new Map<string, ScheduleRowLike>();
    (schedules.data || []).forEach((r) => r.date === clock.today && sched.set(String(r.user_uuid), r));
    const sum = new Map<string, SummaryRowLike>();
    (summary.rows as SummaryRowLike[]).forEach((r) => sum.set(String(r.user_uuid), r));
    return (roster.data?.rows || [])
      .filter((u: any) => u?.uuid)
      .map((u: any) => {
        const uuid = String(u.uuid);
        const ext = extensionOf(u);
        const d = (duty.byUser || {})[uuid] || null;
        const s = sum.get(uuid) || null;
        const office = officeOf(u);
        const rta = wfOn
          ? rtaRowOf({ user_uuid: uuid, schedule: sched.get(uuid), duty: d, categories: codes.categories, nowMin: clock.nowMin, nowMs: clock.nowMs })
          : null;
        const occ = s ? occupancyTotals([s]) : null;
        return {
          uuid,
          user: u,
          name: nameOf(u),
          ext,
          email: String(u?.email ?? u?.user_info?.email ?? '').trim(),
          role: roleOf(u),
          groups: groupsOfPerson(byKey, u),
          office: office.name,
          officeId: office.id,
          now: personNow(ext, presence, calls),
          presence: presenceFor(presence, ext),
          duty: d,
          rta,
          summary: s,
          /* Asked and answered: a person the report has no row for made no calls today. */
          usage: usage.on && !usage.isPending && !usage.isError ? usage.byUser.get(uuid) || usageOf({}) : null,
          aht: s ? ahtOf([s]) : null,
          occupancy: occ && occ.busy_s + occ.free_s > 0 ? occ.occupancy : null,
          adherence: s && typeof s.adherence === 'number' && !(rta?.timeOff ?? false) ? s.adherence : null,
        };
      });
  }, [roster.data, groups, presence, calls, duty.byUser, schedules.data, summary.rows, usage.on, usage.isPending, usage.isError, usage.byUser, codes.categories, clock, wfOn]);

  return { roster, departments, groups, rows, calls, presence, usage, clock, codes, summaryPending: summary.isPending };
};

export type Floor = ReturnType<typeof usePeopleFloor>;

/* ---------- is this person in the viewer's scope? ---------- */

const LOOKUP_PAGE = 200;
const LOOKUP_PAGES = 10;

/**
 * The person's row from the viewer's people list cut to their reach
 * (../reach.ts), or "out" when they are not in it. The first page is the one Calls & presence holds;
 * when the scope is longer than one page the rest is walked (at most ten
 * pages) before a person is said to be out of scope. An agent reaches only
 * themselves.
 */
export const usePersonInScope = (uuid: string) => {
  const reach = useViewerReach();
  const me = useMeUuid();
  const { user } = useUser() as any;
  const roster = useScopedPeople();
  /* Only themselves: an agent, or anyone the server cuts to their own calls. */
  const own = reach.level === 'own';
  const listed = (roster.data?.rows || []).find((u: any) => String(u?.uuid) === uuid) || null;
  const total = roster.data?.total || 0;
  const capped = Boolean(reach.all && roster.data && total > (roster.data.rows || []).length);
  const lookup = useQuery({
    queryKey: ['analyticsPersonLookup', uuid],
    enabled: !own && Boolean(uuid) && Boolean(roster.data) && !listed && capped,
    staleTime: 5 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const pages = Math.min(LOOKUP_PAGES, Math.ceil(total / LOOKUP_PAGE));
      for (let page = 2; page <= pages; page += 1) {
        const res: any = await getUserList({ page, limit: LOOKUP_PAGE }, { hideToastOnError: true });
        const rows: any[] = res?.data?.data?.result?.rows || [];
        const hit = rows.find((u) => String(u?.uuid) === uuid);
        if (hit) return hit;
        if (rows.length < LOOKUP_PAGE) break;
      }
      return null;
    },
  });

  if (own) {
    if (!uuid || uuid !== me) return { state: 'out' as const, user: null };
    const info = user?.user_info || {};
    const self = listed || { ...info, uuid: me, extension: info.extension, first_name: info.first_name, last_name: info.last_name };
    return { state: 'in' as const, user: { ...info, ...self, uuid: me } };
  }
  if (listed) return { state: 'in' as const, user: listed };
  if (roster.isPending || (capped && lookup.isPending)) return { state: 'loading' as const, user: null };
  if (lookup.data && reach.hasUser(lookup.data)) return { state: 'in' as const, user: lookup.data };
  if (roster.isError) return { state: 'error' as const, user: null };
  return { state: 'out' as const, user: null };
};

/* ---------- one person's calls ---------- */

const CALL_PAGE = 100;

/**
 * The person's calls in a range from the exact call list, newest first, read
 * a page of 100 at a time up to `pages` pages. Says how many there were in
 * all, so a figure counted from the rows can say it is a sample.
 */
type CallDirection = 'all' | 'missed' | 'voicemail';

/** The query behind usePersonCallRows, so the page can ask it before a tab that needs it is opened. */
export const personCallsQuery = (uuid: string, body: RangeBody, pages: number, direction: CallDirection) => ({
  queryKey: ['analyticsPersonCalls', uuid, { from: body.from, to: body.to, tz: body.tz }, pages, direction] as const,
  staleTime: 60 * 1000,
  retry: false as const,
  /* Missed calls to return / Returned follow new calls while the range holds today. */
  ...liveRefreshFor(body.from, body.to),
  queryFn: async () => {
    const rows: any[] = [];
    let total = 0;
    for (let page = 1; page <= pages; page += 1) {
      const res: any = resultOf(
        await callsListReport({ from: body.from, to: body.to, tz: body.tz, user_uuids: [uuid], page, limit: CALL_PAGE, sort: 'time_desc', direction }),
      );
      const batch: any[] = Array.isArray(res?.rows) ? res.rows : [];
      total = Number(res?.total) || 0;
      rows.push(...batch);
      if (batch.length < CALL_PAGE || rows.length >= total) break;
    }
    return { rows, total };
  },
});

export const usePersonCallRows = (
  uuid: string,
  body: RangeBody,
  { pages = 3, enabled = true, direction = 'all' }: { pages?: number; enabled?: boolean; direction?: CallDirection } = {},
) => {
  const caps = useAnalyticsCapabilities();
  const on = caps.has('calls-list');
  const q = useQuery({
    ...personCallsQuery(uuid, body, pages, direction),
    enabled: on && enabled && Boolean(uuid && body.from && body.to),
  });
  return { on, ready: caps.ready, rows: q.data?.rows || [], total: q.data?.total ?? 0, isPending: on && enabled && q.isPending, isError: q.isError };
};

/* ---------- queues ---------- */

/** The company's queues with their members (the same list and key Contact centre's live pages read). */
export const useQueueList = (enabled: boolean) =>
  useQuery({
    queryKey: ['performanceQueueList'],
    queryFn: () => callQueueList({ page: 1, limit: 200, filters: [], search: '' }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
    staleTime: 60 * 1000,
    enabled,
  });

export const queueMembers = (row: any): any[] => {
  try {
    const parsed = typeof row?.members === 'string' ? JSON.parse(row.members || '[]') : row?.members;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

/** The queues a person is a member of, by uuid or extension. */
export const queuesOf = (queues: any[], uuid: string, ext: string) =>
  queues.filter((q) =>
    queueMembers(q).some((m: any) => {
      const keys = [str(m?.user_uuid), str(m?.uuid), str(m?.extension), str(m?.value)].filter(Boolean);
      return keys.includes(uuid) || (ext ? keys.includes(ext) : false);
    }),
  );

export const queueIdOf = (q: any) => queueKeyOf(q) || '';
