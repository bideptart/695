import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useCallStats } from '@/hooks/use-call-stats';
import { useQueueSeries } from '@/hooks/use-queue-series';
import {
  addServiceLevelCounts,
  describeTargets,
  emptyServiceLevelCounts,
  serviceLevelOf,
} from '@/lib/queue-series';
import { queueKeyOf, serviceLevelTargetOf, type ServiceLevelTarget } from '@/lib/queue-service-target';
import { callLogQueueListQuiet, callQueueCallbacksList, callQueueList, callReportAgentListQuiet, getUserList } from '@/services/api';
import {
  getMonitoringCallTimestamp,
  getMonitoringLiveCalls,
  isActiveMonitoringCall,
} from '@/pages/monitoring/live-call-helpers';

/**
 * The live contact-centre picture — queues, agents and the headline KPIs.
 *
 * Lifted verbatim out of `pages/performance/index.tsx` so Home and Performance
 * read the same numbers from the same sources. They used to be the same eight
 * KPIs computed in one place; putting Home on a private copy would have let the
 * two drift, and "Home says 86%, Performance says 84%" is the kind of bug
 * nobody reports and everybody stops trusting the product over.
 *
 * The commentary below is the original's and still applies — it records which
 * feeds turned out trustworthy and which did not.
 */

export const KPI_REFRESH_MS = 2000;

/* The per-agent day totals refresh on their own, slower clock. The report they
   come from runs one database query per extension, so it cannot ride the
   2-second live interval without putting the database under real load for a
   figure that only counts whole days. See the query for the full reasoning. */
export const AGENT_STATS_REFRESH_MS = 30000;
/** The service-level series is a grouped query over the range; a slower beat is plenty. */
const SERIES_REFRESH_MS = 30000;

const INTERACTING_STATUSES = ['answered', 'bridged', 'on_hold'];

const parseQueueMembers = (members: any) => {
  try {
    const parsed = typeof members === 'string' ? JSON.parse(members || '[]') : members;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export type LiveQueue = {
  uuid: string;
  name: string;
  membersCount: number;
  memberKeys: string[];
  members: any[];
  /** What this queue is measured against, from its own settings. */
  target: ServiceLevelTarget;
};

export type LiveContactCentreOptions = {
  /** False sends none of this hook's requests (for a screen that shows no
      presence, queue or call figure). Defaults to true. */
  enabled?: boolean;
};

export const useLiveContactCentre = (
  selectedRange: any,
  { enabled = true }: LiveContactCentreOptions = {},
) => {
  const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const { liveCalls, eventLiveCallsData, usersOnlineStatus, liveQueueCalls, campaignLiveCallsData } =
    useSocketEvents();
  const liveSummary = campaignLiveCallsData?.data?.summary;

  const activeQueueCalls = useMemo(
    () => getMonitoringLiveCalls(liveCalls, eventLiveCallsData).filter(isActiveMonitoringCall),
    [liveCalls, eventLiveCallsData],
  );

  const { data: queueRows = [], isPending: isQueuesLoading } = useQuery({
    queryKey: ['performanceQueueList'],
    queryFn: () => callQueueList({ page: 1, limit: 200, filters: [], search: '' }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
    refetchInterval: KPI_REFRESH_MS,
    enabled,
  });

  const queues: LiveQueue[] = useMemo(
    () =>
      queueRows.map((row: any) => {
        const members = parseQueueMembers(row?.members);
        const memberKeys = members
          .map((member: any) => String(member?.user_uuid || member?.uuid || member?.extension || ''))
          .filter(Boolean);
        return {
          uuid: queueKeyOf(row),
          name: row?.name || 'Untitled queue',
          membersCount: members.length,
          memberKeys,
          members,
          target: serviceLevelTargetOf(row),
        };
      }),
    [queueRows],
  );

  /* Each queue's own answering seconds, for the call-log arithmetic below. The
     server-side Queue report already measures every queue against its own
     number; this hands the same numbers to the client-side figures so
     Performance and the report cannot disagree about one queue. */
  const targetsByQueueUuid = useMemo(() => {
    const map: Record<string, ServiceLevelTarget> = {};
    queues.forEach((queue) => {
      if (queue.uuid) map[queue.uuid] = queue.target;
    });
    return map;
  }, [queues]);
  const targetSecondsByQueue = useMemo(() => {
    const map: Record<string, number> = {};
    Object.entries(targetsByQueueUuid).forEach(([uuid, target]) => {
      map[uuid] = target.seconds;
    });
    return map;
  }, [targetsByQueueUuid]);

  /* Callers who asked to be called back and are keeping their place. They
     are not on a channel, so the live-call feed cannot see them; the queue
     service's ledger is the only source. Ten seconds is the same cadence the
     other summaries here use. */
  const { data: callbacks = { count: 0, by_queue: {}, rows: [] } } = useQuery({
    queryKey: ['performanceQueueCallbacks'],
    queryFn: () => callQueueCallbacksList({}),
    select: (res: any) => {
      const result = res?.data?.data?.result || {};
      return {
        count: Number(result?.count) || 0,
        by_queue: (result?.by_queue || {}) as Record<string, number>,
        rows: (result?.rows || []) as any[],
      };
    },
    refetchInterval: 10000,
    enabled,
  });

  const { data: roster = [], isPending: isRosterLoading } = useQuery({
    queryKey: ['performanceUserRoster'],
    queryFn: () => getUserList({ page: 1, limit: 200 }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
    refetchInterval: KPI_REFRESH_MS,
    enabled,
  });

  /* The report is computed one extension at a time and it will not guess:
     `extensions` is REQUIRED by its schema, and a body without it is refused
     with 422 "Extensions is required" before the request even reaches auth.
     This screen never sent it, so the call failed on every load and every
     per-agent figure below - handled, average handle time, incoming, outgoing,
     talk time - has been showing zero for everyone. The failure was invisible
     because the gateway answers 200 with an empty body rather than passing the
     422 on, so nothing ever turned red. Proven against the running service on
     16 Sep 2026: without this key 422, with it the request gets as far as auth. */
  const rosterExtensions = useMemo(
    () =>
      Array.from(
        new Set(
          roster
            .map((user: any) => String(user?.extension ?? '').trim())
            .filter((extension: string) => extension.length > 0),
        ),
      ),
    [roster],
  );

  const { data: agentStatsRows = [], isError: agentReportFailed } = useQuery({
    /* The extensions are part of the key: ask for a different set of people and
       that is a different answer, not a cached one. */
    queryKey: ['performanceAgentReportList', selectedRange, rosterExtensions],
    /* Nothing to ask about until the roster has arrived, and an empty array is
       refused by the same schema rule. */
    enabled: enabled && rosterExtensions.length > 0,
    queryFn: () =>
      callReportAgentListQuiet({
        page: 1,
        limit: 200,
        timezone: browserTimezone,
        filter_date: selectedRange,
        extensions: rosterExtensions,
        /* No `filter` key. The agents report rejects it outright - the screen
           showed a red '"filter" is not allowed' every time this view opened -
           and an empty array filtered nothing anyway. */
      }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
    /* NOT the 2-second KPI interval. The report runs ONE database query per
       extension, so at 2 seconds a fifteen-person company would issue about
       seven queries a second per open tab, and a two-hundred-person one about
       a hundred - multiplied by every supervisor watching. These are whole-day
       totals; they do not change meaningfully inside half a minute, and the
       live part of this screen (who is on a call, who is available) comes from
       the socket feed, not from here. Switching the call on at the KPI rate
       would have turned a silently broken feature into a database problem. */
    refetchInterval: AGENT_STATS_REFRESH_MS,
    staleTime: AGENT_STATS_REFRESH_MS,
  });

  /* Keyed by EXTENSION, which is what the report is computed per and what
     uniquely identifies somebody. This used to key on the person's full name,
     which is not unique: this one company has five accounts called "Test", so
     all five collapsed onto one entry and showed each other's figures.

     The report returns its numbers at the top level of the row. An older shape
     nested them under `stats`, so both are read rather than assuming one and
     silently reporting zero against the other. */
  const agentStatsByExtension = useMemo(() => {
    const map: Record<string, any> = {};
    agentStatsRows.forEach((row: any) => {
      const key = String(row?.extension ?? '').trim();
      if (key) map[key] = row?.stats && typeof row.stats === 'object' ? row.stats : row;
    });
    return map;
  }, [agentStatsRows]);

  const agentRows = useMemo(
    () =>
      roster.map((user: any) => ({
        ...user,
        stats: agentStatsByExtension[String(user?.extension ?? '').trim()] || {},
      })),
    [roster, agentStatsByExtension],
  );
  const isAgentsLoading = isRosterLoading;

  const { data: queueStatsRows = [], isError: queueReportFailed } = useQuery({
    queryKey: ['performanceQueueStatsList', selectedRange],
    queryFn: () =>
      callLogQueueListQuiet({
        page: 1,
        limit: 200,
        timezone: browserTimezone,
        filter_date: selectedRange,
      }),
    select: (res: any) => res?.data?.rows || res?.data?.data?.result?.rows || [],
    refetchInterval: KPI_REFRESH_MS,
    enabled,
  });

  const queueStatsByUuid = useMemo(() => {
    const map: Record<string, any> = {};
    queueStatsRows.forEach((row: any) => {
      if (row?.uuid) map[row.uuid] = row?.queue_stats || {};
    });
    return map;
  }, [queueStatsRows]);

  // A queue that has not been offered a call has no service level yet. The
  // feed still sends 0% for it (the percentage is forced to zero when
  // total_calls is zero), and read as a figure that 0% is a breach — Home
  // raised a red "breaching service level" for a queue nobody had rung. Such
  // queues are left out here, so every reader sees "no data" rather than 0.
  const liveSlaByName = useMemo(() => {
    const map: Record<string, number> = {};
    (liveQueueCalls || []).forEach((queue: any) => {
      if (!queue?.name || typeof queue?.sla_within_20_sec_percent !== 'number') return;
      if (typeof queue?.total_calls === 'number' && queue.total_calls <= 0) return;
      map[String(queue.name).toLowerCase()] = queue.sla_within_20_sec_percent;
    });
    return map;
  }, [liveQueueCalls]);

  // callLogQueueList (queueStatsByUuid) turned out unreliable for today's
  // handled/ASA counts — the live socket feed (same source already proven
  // correct for SLA above) reports real total_calls/avg_wait_time_sec per
  // queue, so use that instead.
  const liveQueueStatsByName = useMemo(() => {
    const map: Record<string, { totalCalls: number; avgWaitSec: number; availableCount: number }> =
      {};
    (liveQueueCalls || []).forEach((queue: any) => {
      if (!queue?.name) return;
      map[String(queue.name).toLowerCase()] = {
        totalCalls: typeof queue?.total_calls === 'number' ? queue.total_calls : 0,
        avgWaitSec: typeof queue?.avg_wait_time_sec === 'number' ? queue.avg_wait_time_sec : 0,
        availableCount: typeof queue?.available_count === 'number' ? queue.available_count : 0,
      };
    });
    return map;
  }, [liveQueueCalls]);

  const waitingCalls = useMemo(
    () => activeQueueCalls.filter((call: any) => call?.status === 'waiting'),
    [activeQueueCalls],
  );
  const interactingCalls = useMemo(
    () =>
      activeQueueCalls.filter((call: any) =>
        INTERACTING_STATUSES.includes(String(call?.status || '')),
      ),
    [activeQueueCalls],
  );
  const longestWaitingCall = useMemo(
    () =>
      waitingCalls.reduce((longest: any, call: any) => {
        if (!longest) return call;
        const callTimestamp = getMonitoringCallTimestamp(call) ?? Infinity;
        const longestTimestamp = getMonitoringCallTimestamp(longest) ?? Infinity;
        return callTimestamp < longestTimestamp ? call : longest;
      }, null),
    [waitingCalls],
  );

  // Volume figures (answered / abandoned / AHT) come from the call log for the
  // selected range. The live queue feed only carries a right-now snapshot and
  // the per-queue REST report reads near-zero for today, so neither matched
  // the call volume actually visible in Call History.
  const callStats = useCallStats(enabled ? selectedRange : null, { targetSecondsByQueue });

  const totals = useMemo(
    () => ({ answered: callStats.answeredCalls, total: callStats.totalCalls }),
    [callStats.answeredCalls, callStats.totalCalls],
  );

  const onlineAgentsCount = (usersOnlineStatus || []).filter((user: any) => user?.online).length;

  /* The headline service level, across every queue, from totals.

     It used to be the arithmetic mean of each queue's live percentage under a
     caption that promised "80% in 20s" whatever the queues had asked for. A
     mean of percentages is not a service level - a queue that took 2 calls
     at 100% and one that took 200 at 40% did not run at 70% - and the caption
     was wrong for any queue with its own target. Now the counts come from the
     series report (answered within target, judged answered, abandoned beyond
     the floor, summed over the selected range and every queue) and the
     caption is whatever the queues actually ask for. Until that report is
     reachable the same sum is taken from the call-log rows already fetched,
     which is total-based too, just capped at the page the log returns. */
  const queueUuids = useMemo(() => queues.map((queue) => queue.uuid).filter(Boolean), [queues]);
  const { data: seriesForRange } = useQueueSeries(selectedRange, {
    granularity: 'day',
    queueUuids,
    enabled: enabled && queueUuids.length > 0,
    refetchMs: SERIES_REFRESH_MS,
  });
  const serviceLevel = useMemo(() => {
    const target = describeTargets(queues.map((queue) => queue.target));
    const reported = seriesForRange?.totals?.totals;
    if (reported) {
      return {
        percent: reported.service_level_percent,
        targetText: target.text,
        targetPercent: target.percent,
        targetsDiffer: target.differ,
        answeredUnmeasured: reported.answered_unmeasured,
        source: 'report' as const,
      };
    }
    const counts = emptyServiceLevelCounts();
    let unmeasured = 0;
    Object.values(callStats.byQueueUuid).forEach((queue) => {
      addServiceLevelCounts(counts, {
        answeredWithinTarget: queue.answeredWithinTarget,
        answeredMeasured: queue.answeredMeasured,
        abandoned: queue.missed,
      });
      unmeasured += Math.max(0, queue.answered - queue.answeredMeasured);
    });
    return {
      percent: serviceLevelOf(counts),
      targetText: target.text,
      targetPercent: target.percent,
      targetsDiffer: target.differ,
      answeredUnmeasured: unmeasured,
      source: 'call-log' as const,
    };
  }, [queues, seriesForRange, callStats.byQueueUuid]);
  const avgHandleTime =
    callStats.avgHandleSec ??
    (typeof liveSummary?.avg_handle_time === 'number' ? liveSummary.avg_handle_time : null);
  const abandonRate = callStats.abandonRate;
  /* How many of the people on queue are on a call this second.
     This is NOT occupancy. Occupancy is the share of an agent's DUTY time spent
     on calls over a period, and it needs a record of how long each person spent
     in each status — which nothing kept until agent_status_history was added.
     Shown under the industry's 75–85% occupancy target, an instantaneous
     snapshot invited a comparison that means nothing: a quiet minute reads 0%
     and a busy one reads 100%, and neither says anything about how hard anyone
     is working. Named for what it measures. */
  const agentsOnCallPct = onlineAgentsCount
    ? (interactingCalls.length / onlineAgentsCount) * 100
    : null;

  const longestWaitTimestamp = longestWaitingCall
    ? getMonitoringCallTimestamp(longestWaitingCall)
    : null;
  const longestWaitSecs = longestWaitTimestamp
    ? Math.max(0, Math.round((Date.now() - longestWaitTimestamp) / 1000))
    : 0;

  return {
    // raw feeds
    activeQueueCalls,
    usersOnlineStatus: usersOnlineStatus || [],
    liveQueueCalls: liveQueueCalls || [],
    // collections
    queues,
    agentRows,
    queueStatsByUuid,
    /* Polled quietly (no toast per poll), so screens can say on the page that
       the report did not load. */
    queueReportFailed,
    agentReportFailed,
    liveSlaByName,
    liveQueueStatsByName,
    // slices
    waitingCalls,
    callbacksWaiting: callbacks.rows as any[],
    callbacksWaitingCount: callbacks.count,
    callbacksByQueueUuid: callbacks.by_queue,
    interactingCalls,
    longestWaitingCall,
    longestWaitTimestamp,
    longestWaitSecs,
    // headline figures
    totals,
    onlineAgentsCount,
    serviceLevel,
    avgHandleTime,
    abandonRate: abandonRate as number | null,
    agentsOnCallPct,
    // call-log derived (date-ranged)
    callStats,
    cdrByQueueUuid: callStats.byQueueUuid,
    targetsByQueueUuid,
    isCdrSampled: callStats.isQueueBreakdownSampled,
    // loading
    isQueuesLoading,
    isAgentsLoading,
  };
};
