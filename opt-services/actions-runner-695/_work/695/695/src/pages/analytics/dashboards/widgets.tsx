import { useContext, useEffect, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { SocketEvents } from '@/context/socket-events-context';
import { UsersDirectoryContext } from '@/context/users-directory-context';
import { useViewerReach } from '../reach';
import { callHandleSeconds, callTalkSeconds, isInboundCall, isMissedCall, useCallStats } from '@/hooks/use-call-stats';
import { useLiveContactCentre } from '@/hooks/use-live-contact-centre';
import { useQueueSeries } from '@/hooks/use-queue-series';
import { formatMoney } from '@/lib/billing-money';
import { normalizeCallNumber } from '@/lib/call-number';
import { readQualityFigures } from '@/lib/call-quality';
import { bucketLabel, type QueueSeriesResponse } from '@/lib/queue-series';
import { buildAgentRows, AGENT_STATES, normalizePresenceStatus } from '@/pages/performance/agent-rows';
import buildCampaignRows, { ABANDON_CAP_PERCENT, type ComplianceDayRow } from '@/pages/performance/campaign-rows';
import { getMonitoringCallTimestamp, isMonitoringCallForForwardValue } from '@/pages/monitoring/live-call-helpers';
import { campaignList, fetchPhone, getCampaignComplianceReport, getSmsLogList, meetingList } from '@/services/api';
import { smsDateFilter } from '../data/sms-figures';
import {
  callsCostReport,
  callsQualityReport,
  meetingsReport,
  resultOf,
  type RangeBody,
} from '@/services/api/analytics-api';
import { filterInboxApiConversations } from '@/services/api/inbox-api';
import { useAnalyticsAccess } from '../access';
import { useAnalyticsCapabilities } from '../capabilities';
import { RANGE_TYPES, analyticsDates } from '../kit/range';
import { withRange } from '../phone/history-link';
import { fmtN, fmtP, fmtPhone, mmss } from '../kit/format';
import { HBars, LineGoal, StackBars } from '../kit/charts';
import { FigureOrSkel, Pill, SampleNote, SkelBlock, Spark, isLoadingWord } from '../kit/ui';
import { useMe } from '../data/phone-data';
import { useAiCallsNow, useCaptainRangeReport, useCaptainToday } from '../data/captain-data';
import { goalTone, mosTone, useAnalyticsTargets } from '../data/targets';
import type { DashSection, WidgetSize } from '../shared/analytics-store';
import { useWfBreaks, useWfClock, useWfLive, useWfNames, useWfSchedules, useWfSummary, scheduleIndex, timeOffTest } from '../workforce/data';
import { useCoverageDays } from '../workforce/coverage';
import { ActPill, DutyNow, Timeline, blockSegs, hrs, dayText } from '../workforce/parts';
import { adherenceTotals, bucketAt, breakFigures, datesBetween, hm, occupancyTotals, rangeWindow, type CoverageBucketLike, type SummaryRowLike } from '@/lib/workforce-analytics';
import { listTimeOff } from '@/services/api';

/**
 * The widgets a dashboard can hold. Each one reads a feed an Analytics page
 * already reads - the call log, the SMS log, the live queue feed, the queue
 * report, the campaign compliance report, the inbox, the AI board and the
 * optional server reports - and names the page it comes from, so a person
 * without that page sees a locked tile instead of its figures. Nothing here is
 * typed in by hand: a figure with no source says so on its tile.
 *
 * A board loads only what its own (unlocked) widgets need.
 */

export const RANGE_LABELS: Record<string, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
};
export const DASH_RANGES = ['today', 'yesterday', '7d', '30d'] as const;

const FOR_WHOM: Record<string, string> = { company: 'everyone', location: 'your offices', group: 'your groups', self: 'you' };

export const SECTION_TEXT: Record<DashSection, { label: string; blurb: string; desc: (reach: string) => string }> = {
  phone: {
    label: 'Business Phone',
    blurb: 'Calls, voicemail and who is reachable.',
    desc: (reach) => `Calls, voicemail, messages, call quality and cost for ${FOR_WHOM[reach] || 'everyone'}.`,
  },
  cc: {
    label: 'Contact centre',
    blurb: 'Queues, agents, callbacks and service level.',
    desc: () => 'Queues, agents, callbacks, campaigns and digital channels.',
  },
  captain: {
    label: 'Captain',
    blurb: 'AI calls and how much they solve.',
    desc: () => 'AI assistants, knowledge gaps and Copilot.',
  },
  wfm: {
    label: 'Workforce',
    blurb: 'Adherence, occupancy, breaks and staffing.',
    desc: (reach) => (reach === 'self' ? 'Your schedule, adherence, breaks and time off.' : 'Adherence, occupancy, breaks, schedules, coverage and time off.'),
  },
};

const SMS_LIMIT = 1000;
/* Not failures: the same statuses the SMS log itself shows as normal. */
const SMS_OK = new Set(['Delivered', 'Success', 'Pending', 'Reset']);
/* One message per row: its own direction first (see sms-figures). */
const smsDirection = (row: any): 'out' | 'in' => {
  const said = String(row?.direction ?? row?.messages?.[0]?.metaData?.direction ?? '').toLowerCase();
  return said.includes('out') || said.includes('mt') ? 'out' : 'in';
};

const money = (v: number | null | undefined) => formatMoney(v ?? 0) ?? '0.00';

/** Counts per hour of the day (short ranges) or per day, from call rows. Used for the small trend lines. */
export const perBucket = (rows: any[], short: boolean, pick: (r: any) => boolean = () => true): number[] => {
  const map = new Map<string, number>();
  rows.forEach((r) => {
    if (!pick(r)) return;
    const t = new Date(r?.start_stamp);
    if (Number.isNaN(t.getTime())) return;
    const key = short ? String(t.getHours()).padStart(2, '0') : t.toISOString().slice(0, 10);
    map.set(key, (map.get(key) || 0) + 1);
  });
  if (!map.size) return [];
  const keys = [...map.keys()].sort();
  if (short) {
    const lo = Number(keys[0]);
    const hi = Number(keys[keys.length - 1]);
    return Array.from({ length: hi - lo + 1 }, (_, i) => map.get(String(lo + i).padStart(2, '0')) || 0);
  }
  const out: number[] = [];
  const cur = new Date(`${keys[0]}T00:00:00Z`);
  const end = keys[keys.length - 1];
  while (cur.toISOString().slice(0, 10) <= end && out.length < 400) {
    out.push(map.get(cur.toISOString().slice(0, 10)) || 0);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
};

type ReportState = 'loading' | 'failed' | 'off' | 'ready';

/** Where a Captain report stands: still asking, did not answer, not on captain-api, or here. */
const reportState = (r: { ready: boolean; on: boolean; capsFailed: boolean; isPending: boolean; isError: boolean; data: unknown }): ReportState =>
  !r.ready ? 'loading' : !r.on ? (r.capsFailed ? 'failed' : 'off') : r.isPending ? 'loading' : r.isError || !r.data ? 'failed' : 'ready';

/* ---------- the data a dashboard loads, once, for all its widgets ---------- */

export const useDashData = (rangeKey: string, need: (id: string) => boolean) => {
  const range = useMemo(() => analyticsDates(RANGE_TYPES[rangeKey] || 'Today'), [rangeKey]);
  const short = rangeKey === 'today' || rangeKey === 'yesterday';
  const gran = short ? 'hour' : 'day';
  const caps = useAnalyticsCapabilities();
  const { reach } = useAnalyticsAccess();
  const me = useMe();
  const any = (...ids: string[]) => ids.some(need);
  const body: RangeBody = { from: range.from, to: range.to, tz: range.timezone, interval: gran };

  /* ----- Business Phone ----- */
  const qualityServerOn = need('ph-quality') && caps.has('calls-quality');
  const costServerOn = need('ph-cost') && caps.has('calls-cost');
  const meetServerOn = need('ph-meetings') && caps.has('meetings-report');
  const callsOn =
    any('ph-calls', 'ph-missed', 'ph-return', 'ph-by-hour', 'ph-latest', 'my-calls', 'my-aht', 'my-trend') ||
    (need('ph-quality') && caps.ready && !qualityServerOn) ||
    (need('ph-cost') && caps.ready && !costServerOn);

  const calls = useCallStats(callsOn ? range : (null as any));
  const { data: voicemails } = useQuery({
    queryKey: ['analyticsDashVoicemails', range.from, range.to],
    queryFn: () =>
      fetchPhone({
        page: 1,
        limit: 1,
        type: 'voicemail',
        filter: [],
        filter_date: { from: range.from, to: range.to },
        sort: { key: 'start_stamp', desc: true },
      }),
    select: (res: any) => Number(res?.data?.data?.result?.totalItems ?? res?.data?.data?.result?.totalRecords) || 0,
    refetchInterval: 30000,
    enabled: need('ph-voicemail'),
  });

  /* Same keys as the report pages, so a board and its page share one answer. */
  const qualityServer = useQuery({
    queryKey: ['analyticsPhoneReport', 'calls-quality', body],
    queryFn: async () => resultOf<any>(await callsQualityReport(body)),
    enabled: qualityServerOn,
    staleTime: 60 * 1000,
    retry: false,
  });
  const costServer = useQuery({
    queryKey: ['analyticsPhoneReport', 'calls-cost', body],
    queryFn: async () => resultOf<any>(await callsCostReport(body)),
    enabled: costServerOn,
    staleTime: 60 * 1000,
    retry: false,
  });
  const meetServer = useQuery({
    queryKey: ['analyticsPhoneReport', 'meetings-report', body],
    queryFn: async () => resultOf<any>(await meetingsReport(body)),
    enabled: meetServerOn,
    staleTime: 60 * 1000,
    retry: false,
  });
  const meetOwn = useQuery({
    queryKey: ['analyticsPhoneMyMeetings', range.from, range.to],
    queryFn: () => meetingList({ listType: 'past', page: 1, limit: 200, filter_date: { from: range.from, to: range.to } }),
    select: (res: any) => {
      const result = res?.data?.data?.result || {};
      const rows = (Array.isArray(result.rows) ? result.rows : []) as any[];
      return { rows, total: Number(result.totalItems ?? result.total ?? 0) || rows.length };
    },
    enabled: need('ph-meetings') && caps.ready && !meetServerOn,
    staleTime: 60 * 1000,
  });
  const sms = useQuery({
    queryKey: ['analyticsPhoneSms', range.from, range.to],
    queryFn: () =>
      getSmsLogList({ page: 1, limit: SMS_LIMIT, filter_date: { from: range.from, to: range.to, timezone: range.timezone }, filter: smsDateFilter(range.from, range.to) }),
    select: (res: any) => {
      const result = res?.data?.data?.result || {};
      return {
        rows: (Array.isArray(result.rows) ? result.rows : []) as any[],
        total: Number(result.totalItems ?? result.total ?? 0) || 0,
      };
    },
    /* The cost report counts calls only, so the Spend tile always reads texts here. */
    enabled: need('ph-sms') || (need('ph-cost') && caps.ready),
    staleTime: 60 * 1000,
  });

  /* Team presence: the switch's presence feed joined to the people list, cut to the viewer's reach. */
  const viewer = useViewerReach();
  const directory = useContext(UsersDirectoryContext);
  const presenceOn = need('ph-presence');
  const { ensureUsersDirectory } = directory;
  useEffect(() => {
    if (presenceOn) ensureUsersDirectory();
  }, [presenceOn, ensureUsersDirectory]);
  const { usersOnlineStatus } = useContext(SocketEvents);
  const presence = useMemo(() => {
    if (!presenceOn) return [] as { name: string; status: string }[];
    const byExt = new Map<string, any>();
    (usersOnlineStatus || []).forEach((u: any) => byExt.set(String(u?.userId ?? '').trim(), u));
    return (directory.users || [])
      .filter((u: any) => String(u?.extension || '').trim() && (viewer.all || (viewer.ready && viewer.hasUser(u))))
      .map((u: any) => {
        const p = byExt.get(String(u.extension).trim());
        const status = !p?.online ? 'Offline' : p?.onCall ? 'On Call' : normalizePresenceStatus(p?.status);
        return { name: `${u?.first_name || ''} ${u?.last_name || ''}`.trim() || u?.email || '', status };
      });
  }, [presenceOn, usersOnlineStatus, directory.users, viewer]);

  /* ----- Contact centre ----- */
  const seriesOn = any('cc-sl', 'cc-abandon', 'cc-sl-trend', 'cc-offered', 'cc-asa', 'cc-calls', 'cc-queuesl');
  const liveOn = seriesOn || any('cc-waiting', 'cc-online', 'cc-callbacks', 'cc-queues', 'cc-team', 'cc-top');
  const live = useLiveContactCentre(range, { enabled: liveOn });
  const queueUuids = useMemo(() => live.queues.map((q: any) => q.uuid).filter(Boolean) as string[], [live.queues]);
  const series = useQueueSeries(range, {
    granularity: gran,
    queueUuids,
    enabled: seriesOn && queueUuids.length > 0,
    refetchMs: 60000,
  });

  const agents = useMemo(
    () =>
      liveOn
        ? buildAgentRows({
            agentRows: viewer.all ? live.agentRows : viewer.ready ? live.agentRows.filter((r: any) => viewer.hasUser(r)) : [],
            queues: live.queues,
            usersOnlineStatus: live.usersOnlineStatus,
            activeQueueCalls: live.activeQueueCalls,
          })
        : [],
    [liveOn, live.agentRows, live.queues, live.usersOnlineStatus, live.activeQueueCalls, viewer],
  );

  /* Campaign totals are the whole company's: not asked for a viewer cut to their own calls. */
  const campaignsOn = need('cc-campaigns') && viewer.level !== 'own';
  const timezone = range.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const { data: campaignRowsRaw = [] } = useQuery({
    queryKey: ['performanceCampaignActivityList'],
    queryFn: () => campaignList({ page: 1, limit: 500, filters: [] }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
    staleTime: 30 * 1000,
    enabled: campaignsOn,
  });
  const compliance = useQuery({
    queryKey: ['performanceCampaignCompliance', range.from, range.to, timezone],
    queryFn: () => getCampaignComplianceReport({ from: range.from, to: range.to, timezone, abandonCapPercent: ABANDON_CAP_PERCENT }),
    select: (res: any) => res?.data?.data?.result || null,
    staleTime: 60 * 1000,
    enabled: campaignsOn,
  });
  const campaigns = useMemo(
    () =>
      campaignsOn
        ? buildCampaignRows({
            byDay: (compliance.data?.byDay || []) as ComplianceDayRow[],
            campaigns: campaignRowsRaw,
            liveBoardFor: () => null,
          }).filter((r) => r.calls > 0 || r.isRunning)
        : [],
    [campaignsOn, compliance.data, campaignRowsRaw],
  );

  const ownOnly = reach === 'self';
  const openConvs = useQuery({
    queryKey: ['analyticsDashOpenConversations', ownOnly ? me.uuid : 'all'],
    queryFn: async () => {
      const conds = [
        { attribute_key: 'status', filter_operator: 'equal_to' as const, values: ['open'] },
        ...(ownOnly && me.uuid ? [{ attribute_key: 'assignee_id', filter_operator: 'equal_to' as const, values: [me.uuid] }] : []),
      ].map((c, i, all) => (i < all.length - 1 ? { ...c, query_operator: 'AND' as const } : c));
      const res = await filterInboxApiConversations(conds);
      const n = Number(res.data?.meta?.all_count);
      /* A reply without the count is not "nobody waiting". */
      if (!Number.isFinite(n)) throw new Error('inbox count missing');
      return n;
    },
    enabled: need('cc-open') && (!ownOnly || Boolean(me.uuid)),
    refetchInterval: 60000,
    retry: false,
  });

  /* ----- Captain -----
     The same hooks the Captain pages and the Overview card read, for this
     board's range, so a board and its page share one answer. Which reports
     exist is asked of captain-api (the main API has no Captain capabilities). */
  const captainBody = { from: range.from, to: range.to, tz: range.timezone };
  const { targets } = useAnalyticsTargets();
  const aiLiveNow = useAiCallsNow().length;
  const aiAssist = useCaptainToday(captainBody, { enabled: any('ai-today', 'ai-chats', 'ai-solved', 'ai-hand', 'ai-leads', 'ai-assist') });
  const aiKnow = useCaptainRangeReport<any>('captain-knowledge', 'knowledge', captainBody, { enabled: need('ai-gaps') });
  /* As the Copilot page: only the owner reads everyone's use. */
  const aiCopilot = useCaptainRangeReport<any>('captain-copilot', 'copilot', captainBody, {
    enabled: need('ai-copilot'),
    extra: reach !== 'company' ? { mine: true } : {},
  });

  /* ----- Workforce -----
     The same reads (and cache keys) as the Workforce pages: today's published
     schedules against the live duty list, the agent-day summary and breaks for
     the board's range, today's coverage and the time-off requests. */
  const wfClock = useWfClock();
  const wfLive = useWfLive({ enabled: any('wf-k-now', 'wf-k-out', 'wf-t-out', 'wf-my-next', 'wf-my-sched') });
  const wfSumOn = any('wf-k-adh', 'wf-k-conf', 'wf-k-occ', 'wf-c-adh');
  const wfSum = useWfSummary(range.from, range.to, wfClock.tz, { enabled: wfSumOn });
  const wfSched = useWfSchedules(range.from, range.to, { enabled: any('wf-k-adh', 'wf-k-conf', 'wf-c-adh') });
  const wfBrk = useWfBreaks(range.from, range.to, wfClock.tz, { enabled: any('wf-k-brk', 'wf-c-brk') });
  const wfCovOn = any('wf-k-gap', 'wf-c-cov');
  const [wfCov] = useCoverageDays([wfClock.today], wfClock.tz, { occupancy: targets.occupancyTargetPct, enabled: wfCovOn });
  const wfTimeOff = useQuery({
    queryKey: ['workforce', 'timeoff', {}],
    queryFn: async () => {
      const reply: any = await listTimeOff({});
      return reply?.data?.data ?? reply?.data ?? reply;
    },
    enabled: any('wf-t-to', 'wf-my-to'),
    staleTime: 30 * 1000,
  });
  const wfNameOf = useWfNames(any('wf-t-to'));
  const wfIndex = useMemo(() => scheduleIndex(wfSched.data), [wfSched.data]);
  const wfIsTimeOff = useMemo(() => timeOffTest(wfIndex, wfLive.codes.categories), [wfIndex, wfLive.codes.categories]);
  const wfRows = wfSum.rows as SummaryRowLike[];
  const wfDays = useMemo(() => datesBetween(range.from, range.to).filter((d) => d <= wfClock.today), [range.from, range.to, wfClock.today]);
  const wf = {
    targets,
    clock: wfClock,
    live: wfLive,
    codes: wfLive.codes,
    nameOf: wfNameOf,
    summaryPending: wfSumOn && wfSum.isPending,
    adherence: adherenceTotals(wfRows, wfIsTimeOff),
    adherenceByDay: wfDays.map((d) => ({ label: dayText(d), date: d, ...(() => { const t = adherenceTotals(wfRows.filter((r) => r.date === d), wfIsTimeOff); return { adh: t.adherence, conf: t.conformance }; })() })),
    occupancy: occupancyTotals(wfRows),
    /* Counted on the day a break began, as the Breaks page counts it. */
    breaks: breakFigures(wfBrk.rows, rangeWindow(range.from, range.to, wfClock.tz)),
    breaksPending: wfBrk.isPending && any('wf-k-brk', 'wf-c-brk'),
    coverage: (Array.isArray((wfCov?.data as any)?.buckets) ? (wfCov?.data as any).buckets : []) as CoverageBucketLike[],
    coveragePending: wfCovOn && Boolean(wfCov?.isPending),
    coverageFailed: Boolean(wfCov?.isError),
    timeOff: ((wfTimeOff.data as any)?.rows || []) as any[],
    timeOffPending: wfTimeOff.isPending && wfTimeOff.fetchStatus !== 'idle',
  };

  return {
    rangeKey,
    short,
    caps,
    targets,
    wf,
    calls,
    voicemails: voicemails as number | undefined,
    quality: { server: qualityServerOn, data: qualityServer.data, pending: qualityServerOn && qualityServer.isPending, failed: qualityServer.isError },
    cost: { server: costServerOn, data: costServer.data, pending: costServerOn && costServer.isPending, failed: costServer.isError },
    meetings: {
      server: meetServerOn,
      data: meetServer.data,
      own: meetOwn.data,
      pending: meetServerOn ? meetServer.isPending : meetOwn.isPending,
      failed: meetServerOn ? meetServer.isError : meetOwn.isError,
    },
    sms: { data: sms.data, pending: sms.isPending },
    presence,
    presencePending: directory.isLoading,
    live,
    agents,
    series: series.data as QueueSeriesResponse | null | undefined,
    seriesPending: series.isPending && series.fetchStatus !== 'idle',
    campaigns,
    campaignsPending: compliance.isPending,
    campaignsFailed: compliance.isError,
    openConvs: { value: openConvs.data, pending: openConvs.isPending && openConvs.fetchStatus !== 'idle', failed: openConvs.isError },
    aiLiveNow,
    captain: {
      assistants: { state: aiAssist.state, figures: aiAssist.figures },
      knowledge: { state: reportState(aiKnow), data: aiKnow.data },
      copilot: { state: reportState(aiCopilot), data: aiCopilot.data },
    },
  };
};

export type DashData = ReturnType<typeof useDashData>;

/* ---------- small renderers ---------- */

type Tone = 'warn' | 'crit' | 'good' | '';

/** A small widget's figure, as the prototype draws it: value, trend line, one quiet line under. */
const Kv = ({ value, sub, tone, spark }: { value: ReactNode; sub?: ReactNode; tone?: Tone; spark?: (number | null)[] }) => (
  <div className={`ab-d-kv ${tone || ''}`}>
    <div className="ab-d-kvv">
      <b>
        <FigureOrSkel value={value} />
      </b>
      {spark ? <Spark values={spark} /> : null}
    </div>
    <small>{sub ?? ' '}</small>
  </div>
);

/** A trend line only when there is more than one point. */
const sparkOf = (values: number[]) => (values.length > 1 ? values : undefined);

/** "1 chat", "3 chats". */
const capCount = (n: number, one: string) => `${fmtN(n)} ${n === 1 ? one : `${one}s`}`;

const Empty = ({ children }: { children: ReactNode }) =>
  isLoadingWord(children) ? <SkelBlock rows={3} /> : <p className="ab-muted ab-small ab-d-empty">{children}</p>;

/** Said on a tile whose figure only a server report can give. */
const NeedsReport = ({ what }: { what: string }) => (
  <Empty>No figure yet: {what} comes from a server report that is not installed, so nothing is shown rather than a guess.</Empty>
);

/** A Captain tile: Loading while captain-api is asked, a short note when it did not answer, never a 0 in their place. */
const captainTile = (state: ReportState, what: string, ready: () => ReactNode) =>
  state === 'loading' ? (
    <Kv value="Loading" />
  ) : state === 'failed' ? (
    <Empty>The Captain report did not answer, so {what} is not shown. Try again in a moment.</Empty>
  ) : state === 'off' ? (
    <NeedsReport what={what} />
  ) : (
    ready()
  );

/* Near-goal band from Analytics › Settings. */
const toneOf = (value: number | null | undefined, goal: number | null | undefined, nearPts: number): Tone => goalTone(value, goal, nearPts);

/* A MOS figure's tone: good shows plain, as before. */
const mosTileTone = (mos: number, t: { mosGood: number; mosPoor: number }): Tone => {
  const tone = mosTone(mos, t);
  return tone === 'good' ? '' : tone;
};

export const STATE_COLOUR: Record<string, string> = {
  'On Call': 'var(--ab-s1)',
  Ringing: 'var(--ab-s3)',
  'On Hold': 'var(--ab-s2)',
  Available: 'var(--ab-good)',
  Busy: 'var(--warn)',
  'Do Not Disturb': 'var(--crit)',
  Offline: 'var(--surface-3)',
};

/** One bar for a group of people, split by status, with its key. */
export const PeopleStrip = ({ states }: { states: string[] }) => {
  const counts = AGENT_STATES.map((s) => ({ s, n: states.filter((x) => x === s).length })).filter((x) => x.n > 0);
  return (
    <>
      <div className="ab-d-strip" role="img" aria-label={counts.map((c) => `${c.s}: ${c.n}`).join(', ')}>
        {counts.map((c) => (
          <span key={c.s} style={{ flex: c.n, background: STATE_COLOUR[c.s] }} title={`${c.s}: ${c.n}`} />
        ))}
      </div>
      <div className="ab-legend ab-d-legend">
        {counts.map((c) => (
          <span key={c.s}>
            <i style={{ background: STATE_COLOUR[c.s] }} />
            {c.s} {c.n}
          </span>
        ))}
      </div>
    </>
  );
};

const whenOf = (row: any) => {
  const d = new Date(row?.start_stamp);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const dirWord = (row: any) => {
  const d = String(row?.direction || '').toLowerCase();
  return isInboundCall(row) ? 'Incoming' : d === 'outbound' ? 'Outgoing' : 'Internal';
};

/** Abandon rate against a campaign's cap, written to one decimal so 2.6% never reads as 3%. */
const CapMeter = ({ value, cap }: { value: number | null; cap: number }) => {
  if (value == null || !Number.isFinite(value)) return <span className="ab-muted ab-small">Nothing answered</span>;
  const max = Math.max(cap * 2, value);
  const over = value > cap;
  return (
    <span className="ab-meter">
      <span className="ab-meter-tr">
        <span className={`ab-meter-fl ${over ? 'crit' : 'good'}`} style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
        <span className="ab-meter-gl" style={{ left: `${(cap / max) * 100}%` }} title={`Cap ${cap}%`} />
      </span>
      <b>{value.toFixed(1)}%</b>
    </span>
  );
};

const seriesOf = (d: DashData) => d.series?.totals?.series || [];

/* ---------- the catalogue ---------- */

export interface WidgetDef {
  id: string;
  section: DashSection;
  name: string;
  desc: string;
  size: WidgetSize;
  /** The Analytics page the figures come from (nav.ts id); its access decides the tile. */
  item: string;
  /** Names or ranks colleagues, so a person who sees only their own figures cannot have it. */
  broad?: boolean;
  /** The viewer's own figures: it works only for a person who sees only their own. */
  only?: 'self';
  /** What the chip says: live feed, today only, or the dashboard's date range. */
  chip: 'live' | 'today' | 'range';
  /** When the figure's period depends on which source answered. */
  chipFor?: (d: DashData) => 'live' | 'today' | 'range';
  render: (d: DashData) => ReactNode;
}

/* 'N in · M out' that adds up to the figure above it. The legacy inbound_calls
   counts answered incoming calls only (missed and voicemail are their own
   buckets), so "in" is every logged call that was not made. The call list
   these totals come from leaves internal calls out, and the line says so. */
const callsInOut = (c: { totalCalls: number; outboundCalls: number }) =>
  `${fmtN(Math.max(0, c.totalCalls - c.outboundCalls))} in · ${fmtN(c.outboundCalls)} out · internal not counted`;

export const WIDGETS: WidgetDef[] = [
  /* ----- Business Phone ----- */
  {
    id: 'ph-calls', section: 'phone', name: 'Calls logged', desc: 'Every call in your scope, all directions', size: 's', item: 'phone-history', chip: 'range',
    render: (d) => (
      <Kv
        value={d.calls.isPending ? 'Loading' : fmtN(d.calls.totalCalls)}
        sub={d.calls.isPending ? ' ' : callsInOut(d.calls)}
        spark={perBucket(d.calls.rows, d.short)}
      />
    ),
  },
  {
    id: 'ph-missed', section: 'phone', name: 'Missed calls', desc: 'Incoming calls nobody answered', size: 's', item: 'phone-history', chip: 'range',
    render: (d) => (
      <Kv
        value={d.calls.isPending ? 'Loading' : fmtN(d.calls.missedCalls)}
        sub={d.calls.totalCalls ? `${fmtP(d.calls.abandonRate, 1)} of all calls` : 'No calls yet'}
        tone={d.calls.missedCalls > 0 ? 'warn' : ''}
      />
    ),
  },
  {
    id: 'ph-voicemail', section: 'phone', name: 'Voicemails', desc: 'Voicemails left in the range', size: 's', item: 'phone-history', chip: 'range',
    render: (d) => <Kv value={d.voicemails === undefined ? 'Loading' : fmtN(d.voicemails)} sub={RANGE_LABELS[d.rangeKey]} />,
  },
  {
    id: 'ph-quality', section: 'phone', name: 'Call quality', desc: 'Average MOS of answered calls', size: 's', item: 'phone-quality', chip: 'range',
    render: (d) => {
      if (!d.caps.ready || d.quality.pending || (!d.quality.server && d.calls.isPending)) return <Kv value="Loading" />;
      if (d.quality.server) {
        if (d.quality.failed || !d.quality.data) return <Empty>The call quality report did not answer. Try again in a moment.</Empty>;
        const mos = d.quality.data.avg_mos as number | null;
        if (mos == null || !d.quality.data.measured) return <Empty>No measured calls in this range.</Empty>;
        return (
          <Kv
            value={mos.toFixed(2)}
            sub={`${d.targets.mosGood.toFixed(1)} or more is good · ${fmtN(d.quality.data.measured)} calls`}
            tone={mosTileTone(mos, d.targets)}
          />
        );
      }
      const scores = d.calls.rows.map((r: any) => readQualityFigures(r).mos).filter((m: unknown): m is number => typeof m === 'number');
      if (!scores.length) return <Empty>{d.calls.rows.length ? 'None of the latest calls carry a quality score.' : 'No calls in this range.'}</Empty>;
      const mos = scores.reduce((a: number, b: number) => a + b, 0) / scores.length;
      return (
        <Kv
          value={mos.toFixed(2)}
          sub={`${d.targets.mosGood.toFixed(1)} or more is good · ${fmtN(scores.length)} ${d.calls.isQueueBreakdownSampled ? 'of the latest ' : ''}calls`}
          tone={mosTileTone(mos, d.targets)}
        />
      );
    },
  },
  {
    id: 'ph-by-hour', section: 'phone', name: 'Calls by hour', desc: 'Incoming, outgoing and internal, by hour of the day', size: 'm', item: 'phone-calls', chip: 'range',
    render: (d) => {
      const rows = d.calls.rows;
      if (!rows.length) return <Empty>{d.calls.isPending ? 'Loading' : 'No calls in this range.'}</Empty>;
      const hours = Array.from({ length: 24 }, (_, h) => ({ label: `${String(h).padStart(2, '0')}:00`, in: 0, out: 0, internal: 0 }));
      rows.forEach((r: any) => {
        const t = new Date(r.start_stamp);
        if (Number.isNaN(t.getTime())) return;
        const dir = String(r.direction || '').toLowerCase();
        hours[t.getHours()][isInboundCall(r) ? 'in' : dir === 'outbound' ? 'out' : 'internal'] += 1;
      });
      const used = hours.filter((h) => h.in + h.out + h.internal > 0);
      const first = hours.indexOf(used[0]);
      const last = hours.indexOf(used[used.length - 1]);
      return (
        <>
          <StackBars
            data={hours.slice(first, last + 1)}
            keys={[
              { key: 'in', label: 'Incoming' },
              { key: 'out', label: 'Outgoing' },
              { key: 'internal', label: 'Internal' },
            ]}
            height={190}
          />
          {d.calls.isQueueBreakdownSampled ? <SampleNote shown={d.calls.sampledRowCount} total={d.calls.totalCount} /> : null}
        </>
      );
    },
  },
  {
    id: 'ph-presence', section: 'phone', name: 'Team presence', desc: 'Everyone in your scope, not only queue agents', size: 'm', item: 'phone-live', chip: 'live', broad: true,
    render: (d) => {
      if (!d.presence.length) return <Empty>{d.presencePending ? 'Loading' : 'There is nobody with an extension to show.'}</Empty>;
      const online = d.presence.filter((p) => p.status !== 'Offline').length;
      return (
        <>
          <p className="ab-d-line">
            <b>{fmtN(online)}</b> of {fmtN(d.presence.length)} people signed in
          </p>
          <PeopleStrip states={d.presence.map((p) => p.status)} />
        </>
      );
    },
  },
  {
    id: 'ph-return', section: 'phone', name: 'Missed calls to return', desc: 'The latest missed calls and voicemails', size: 'm', item: 'phone-history', chip: 'range',
    render: (d) => {
      const list = d.calls.rows
        .filter((r: any) => (isMissedCall(r) || Number(r?.is_voicemail)) && isInboundCall(r))
        .sort((a: any, b: any) => new Date(b.start_stamp).getTime() - new Date(a.start_stamp).getTime())
        .slice(0, 5);
      if (!list.length) return <Empty>{d.calls.isPending ? 'Loading' : 'No missed calls in this range.'}</Empty>;
      return (
        <div className="ab-tw ab-d-flush">
          <table className="ab-table">
            <thead>
              <tr>
                <th>Caller</th>
                <th>When</th>
                <th>What</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r: any, i: number) => {
                const number = fmtPhone(normalizeCallNumber(r.display_caller_number || r.caller_id_number || ''));
                const vm = Boolean(Number(r.is_voicemail));
                return (
                  <tr key={`${r.id ?? i}-${r.start_stamp}`}>
                    <td>
                      <Link to={withRange(`/analytics/phone/history?tab=${vm ? 'voicemail' : 'missed'}`, '', d.rangeKey)} className="ab-d-who">
                        <b>{r.contact_name || number || 'Number withheld'}</b>
                        {r.contact_name && number ? <small>{number}</small> : null}
                      </Link>
                    </td>
                    <td className="ab-tnum">{whenOf(r)}</td>
                    <td>
                      <Pill tone={vm ? 'info' : 'crit'}>{vm ? 'Voicemail' : 'Missed'}</Pill>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    },
  },
  {
    id: 'ph-cost', section: 'phone', name: 'Spend', desc: 'Call and SMS charges', size: 's', item: 'phone-cost', chip: 'range',
    render: (d) => {
      if (!d.caps.ready || d.cost.pending) return <Kv value="Loading" />;
      if (d.cost.server) {
        if (d.cost.failed || !d.cost.data) return <Empty>The cost report did not answer. Try again in a moment.</Empty>;
        const callC = Number(d.cost.data.call_charge) || 0;
        if (d.cost.data.sms_charge == null) {
          if (d.sms.pending) return <Kv value="Loading" />;
          const rows = d.sms.data?.rows || [];
          const smsC = rows.reduce((s: number, r: any) => s + (Number(r?.messageCost) || 0), 0);
          const sampled = (d.sms.data?.total || 0) > rows.length;
          return (
            <Kv
              value={money(callC + smsC)}
              sub={`${money(callC)} calls · ${money(smsC)} texts${sampled ? ` (latest ${fmtN(rows.length)} texts)` : ''}`}
            />
          );
        }
        const smsC = Number(d.cost.data.sms_charge) || 0;
        return <Kv value={money(callC + smsC)} sub={`${money(callC)} calls · ${money(smsC)} texts`} />;
      }
      if (d.calls.isPending || d.sms.pending) return <Kv value="Loading" />;
      const smsRows = d.sms.data?.rows || [];
      const smsC = smsRows.reduce((s: number, r: any) => s + (Number(r?.messageCost) || 0), 0);
      const smsSampled = (d.sms.data?.total || 0) > smsRows.length;
      return (
        <Kv
          value={money(d.calls.totalCharge + smsC)}
          sub={`${money(d.calls.totalCharge)} calls · ${money(smsC)} texts${smsSampled ? ` (latest ${fmtN(smsRows.length)} texts)` : ''}`}
        />
      );
    },
  },
  {
    id: 'ph-meetings', section: 'phone', name: 'Meetings', desc: 'Video meetings held', size: 's', item: 'phone-meetings', chip: 'range',
    render: (d) => {
      if (!d.caps.ready || d.meetings.pending) return <Kv value="Loading" />;
      if (d.meetings.failed) return <Empty>The meetings list did not answer. Try again in a moment.</Empty>;
      if (d.meetings.server)
        return <Kv value={fmtN(Number(d.meetings.data?.total) || 0)} sub={`${fmtN(Number(d.meetings.data?.recorded) || 0)} recorded`} />;
      return <Kv value={fmtN(d.meetings.own?.total || 0)} sub="Yours only: everyone's needs the meetings report" />;
    },
  },
  {
    id: 'ph-sms', section: 'phone', name: 'Text messages', desc: 'SMS sent and received', size: 's', item: 'phone-sms', chip: 'range',
    render: (d) => {
      if (d.sms.pending) return <Kv value="Loading" />;
      const rows = d.sms.data?.rows || [];
      const total = d.sms.data?.total || rows.length;
      const sent = rows.filter((r: any) => smsDirection(r) === 'out').length;
      const failed = rows.filter((r: any) => {
        const st = String(r?.dlrStatus || '').trim();
        return st && !SMS_OK.has(st);
      }).length;
      return (
        <Kv
          value={fmtN(total)}
          sub={`${fmtN(sent)} sent · ${fmtN(failed)} failed${total > rows.length ? ` of the latest ${fmtN(rows.length)}` : ''}`}
          tone={failed > 0 ? 'warn' : ''}
        />
      );
    },
  },
  {
    id: 'ph-latest', section: 'phone', name: 'Latest calls', desc: 'The most recent calls, each opening in Call history', size: 'l', item: 'phone-history', chip: 'range',
    render: (d) => {
      const list = [...d.calls.rows]
        .sort((a: any, b: any) => new Date(b.start_stamp).getTime() - new Date(a.start_stamp).getTime())
        .slice(0, 6);
      if (!list.length) return <Empty>{d.calls.isPending ? 'Loading' : 'No calls in this range.'}</Empty>;
      return (
        <div className="ab-tw ab-d-flush">
          <table className="ab-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Caller</th>
                <th>Direction</th>
                <th>Outcome</th>
                <th className="n">Talk time</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r: any, i: number) => {
                const number = String(r.display_caller_number || r.caller_id_number || r.destination_number || '');
                const missed = isMissedCall(r);
                const vm = Boolean(Number(r.is_voicemail));
                return (
                  <tr key={`${r.id ?? i}-${r.start_stamp}`}>
                    <td className="ab-tnum">{whenOf(r)}</td>
                    <td>
                      <Link to={withRange('/analytics/phone/history', '', d.rangeKey)} className="ab-d-who">
                        <b>{r.contact_name || number || 'Number withheld'}</b>
                        {r.contact_name && number ? <small>{number}</small> : null}
                      </Link>
                    </td>
                    <td>{dirWord(r)}</td>
                    <td>
                      <Pill tone={vm ? 'info' : missed ? 'crit' : 'good'}>{vm ? 'Voicemail' : missed ? 'Missed' : 'Answered'}</Pill>
                    </td>
                    <td className="n">{mmss(callTalkSeconds(r))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    },
  },

  /* ----- Contact centre ----- */
  {
    id: 'cc-waiting', section: 'cc', name: 'Waiting now', desc: 'Callers holding in your queues', size: 's', item: 'cc-queues-live', chip: 'live',
    render: (d) => (
      <Kv
        value={fmtN(d.live.waitingCalls.length)}
        sub={d.live.waitingCalls.length ? `Longest ${mmss(d.live.longestWaitSecs)}` : 'Nobody waiting'}
        tone={d.live.waitingCalls.length > 0 ? 'warn' : ''}
      />
    ),
  },
  {
    id: 'cc-online', section: 'cc', name: 'Agents online', desc: 'Signed in now, and how many are on a call', size: 's', item: 'cc-agents-live', chip: 'live', broad: true,
    render: (d) => (
      <Kv
        value={
          <>
            {fmtN(d.live.onlineAgentsCount)}
            <small> / {fmtN(d.agents.length)}</small>
          </>
        }
        sub={`${fmtN(d.live.interactingCalls.length)} on a call`}
      />
    ),
  },
  {
    id: 'cc-callbacks', section: 'cc', name: 'Callbacks waiting', desc: 'Callers waiting to be called back', size: 's', item: 'cc-callbacks', chip: 'live',
    render: (d) => <Kv value={fmtN(d.live.callbacksWaitingCount)} sub={d.live.callbacksWaitingCount ? 'Keeping their place' : 'None waiting'} />,
  },
  {
    id: 'cc-open', section: 'cc', name: 'Open conversations', desc: 'Digital conversations waiting for a person', size: 's', item: 'cc-digital', chip: 'live',
    render: (d) => {
      if (d.openConvs.pending) return <Kv value="Loading" />;
      if (d.openConvs.failed || d.openConvs.value === undefined) return <Empty>The inbox did not answer, so no count is shown.</Empty>;
      return <Kv value={fmtN(d.openConvs.value)} sub="WhatsApp, email, chat, SMS" />;
    },
  },
  {
    id: 'cc-offered', section: 'cc', name: 'Offered', desc: 'Calls that reached your queues', size: 's', item: 'cc-queues', chip: 'range',
    render: (d) => {
      const t = d.series?.totals?.totals;
      if (!t) return d.seriesPending ? <Kv value="Loading" /> : <Empty>No queue figures for this range yet.</Empty>;
      return <Kv value={fmtN(t.offered)} sub={`${fmtN(t.answered)} answered`} spark={seriesOf(d).map((b) => b.offered)} />;
    },
  },
  {
    id: 'cc-sl', section: 'cc', name: 'Service level', desc: 'Calls answered within each queue’s goal', size: 's', item: 'cc-queues', chip: 'range',
    render: (d) => {
      const sl = d.live.serviceLevel;
      return (
        <Kv
          value={fmtP(sl.percent, 0, 'No calls yet')}
          sub={
            sl.source === 'call-log' && d.live.isCdrSampled
              ? `Counted from the latest ${fmtN(d.live.callStats.sampledRowCount)} calls`
              : sl.targetPercent != null
                ? `Goal ${sl.targetPercent}%`
                : 'No goal set'
          }
          tone={toneOf(sl.percent, sl.targetPercent, d.targets.nearGoalPts)}
          spark={seriesOf(d).filter((b) => b.offered > 0).map((b) => b.service_level_percent)}
        />
      );
    },
  },
  {
    id: 'cc-abandon', section: 'cc', name: 'Abandon rate', desc: 'Callers who gave up', size: 's', item: 'cc-queues', chip: 'range',
    render: (d) => (
      <Kv
        value={fmtP(d.live.abandonRate, 1, 'No calls yet')}
        sub={RANGE_LABELS[d.rangeKey]}
        spark={seriesOf(d).filter((b) => b.offered > 0).map((b) => b.abandon_percent)}
      />
    ),
  },
  {
    id: 'cc-asa', section: 'cc', name: 'Avg speed of answer', desc: 'Wait before an answer', size: 's', item: 'cc-queues', chip: 'range',
    render: (d) => {
      const t = d.series?.totals?.totals;
      if (!t) return d.seriesPending ? <Kv value="Loading" /> : <Empty>No queue figures for this range yet.</Empty>;
      return (
        <Kv
          value={t.asa_seconds == null ? 'No calls' : mmss(t.asa_seconds)}
          sub="Answered calls"
          spark={seriesOf(d).filter((b) => b.answered > 0).map((b) => b.asa_seconds)}
        />
      );
    },
  },
  {
    id: 'cc-queues', section: 'cc', name: 'Queues right now', desc: 'Waiting, longest wait and free members per queue', size: 'm', item: 'cc-queues-live', chip: 'live',
    render: (d) => {
      const queues: any[] = d.live.queues;
      if (!queues.length) return <Empty>{d.live.isQueuesLoading ? 'Loading' : 'There are no queues to show.'}</Empty>;
      return (
        <div className="ab-tw ab-d-flush">
          <table className="ab-table">
            <thead>
              <tr>
                <th>Queue</th>
                <th className="n">Waiting</th>
                <th className="n">Longest</th>
                <th className="n">Free</th>
              </tr>
            </thead>
            <tbody>
              {queues.map((q) => {
                const waiting = d.live.waitingCalls.filter((c: any) => isMonitoringCallForForwardValue(c, q.uuid));
                const oldest = waiting.reduce((min: number, c: any) => Math.min(min, getMonitoringCallTimestamp(c) ?? Infinity), Infinity);
                const free = d.live.liveQueueStatsByName[String(q.name).toLowerCase()]?.availableCount;
                return (
                  <tr key={q.uuid}>
                    <td><b>{q.name}</b></td>
                    <td className="n">{fmtN(waiting.length)}</td>
                    <td className="n">{waiting.length && Number.isFinite(oldest) ? mmss(Math.max(0, Math.round((Date.now() - oldest) / 1000))) : 'Nobody'}</td>
                    <td className="n">{free === undefined ? 'Not reported' : fmtN(free)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    },
  },
  {
    id: 'cc-team', section: 'cc', name: 'Team status', desc: 'Who is on a call, free, busy or offline', size: 'm', item: 'cc-agents-live', chip: 'live', broad: true,
    render: (d) => {
      if (!d.agents.length) return <Empty>{d.live.isAgentsLoading ? 'Loading' : 'There are no agents to show.'}</Empty>;
      return <PeopleStrip states={d.agents.map((a) => a.status)} />;
    },
  },
  {
    id: 'cc-campaigns', section: 'cc', name: 'Campaigns against the cap', desc: 'Abandon rate per campaign against its cap', size: 'm', item: 'cc-campaigns-live', chip: 'range',
    render: (d) => {
      if (d.campaignsPending) return <Empty>Loading</Empty>;
      if (d.campaignsFailed) return <Empty>The campaign report did not answer. Try again in a moment.</Empty>;
      if (!d.campaigns.length) return <Empty>No campaign dialled or ran in this range.</Empty>;
      return (
        <div className="ab-tw ab-d-flush">
          <table className="ab-table">
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Status</th>
                <th>Abandon vs cap</th>
              </tr>
            </thead>
            <tbody>
              {d.campaigns.slice(0, 6).map((c) => (
                <tr key={c.id}>
                  <td><b>{c.name}</b></td>
                  <td>{c.status || 'Not recorded'}</td>
                  <td>
                    {c.paced ? <CapMeter value={c.abandonRatePct} cap={c.capPercent} /> : <span className="ab-muted ab-small">Preview calls cannot abandon</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    },
  },
  {
    id: 'cc-calls', section: 'cc', name: 'Queue calls by hour', desc: 'Answered, abandoned and sent elsewhere', size: 'm', item: 'cc-queues', chip: 'range',
    render: (d) => {
      const gran = d.short ? 'hour' : 'day';
      const data = seriesOf(d).map((b) => ({ label: bucketLabel(b.bucket, gran), answered: b.answered, abandoned: b.abandoned, other: b.flow_outs ?? 0 }));
      if (!data.some((x) => x.answered + x.abandoned + x.other > 0))
        return <Empty>{d.seriesPending ? 'Loading' : 'No queue calls in this range yet.'}</Empty>;
      return (
        <>
          <StackBars
            data={data}
            keys={[
              { key: 'answered', label: 'Answered' },
              { key: 'abandoned', label: 'Abandoned' },
              { key: 'other', label: 'Sent elsewhere' },
            ]}
            height={190}
          />
        </>
      );
    },
  },
  {
    id: 'cc-sl-trend', section: 'cc', name: 'Service level trend', desc: 'Against the goal line', size: 'm', item: 'cc-queues', chip: 'range',
    render: (d) => {
      const gran = d.short ? 'hour' : 'day';
      const data = seriesOf(d)
        .filter((b) => b.offered > 0 && b.service_level_percent != null)
        .map((b) => ({ label: bucketLabel(b.bucket, gran), serviceLevel: b.service_level_percent }));
      if (!data.length)
        return <Empty>{d.seriesPending ? 'Loading' : 'No service level history for this range yet.'}</Empty>;
      return (
        <>
          <LineGoal data={data} yKey="serviceLevel" label="Service level" goal={d.live.serviceLevel.targetPercent} min={0} height={190} />
        </>
      );
    },
  },
  {
    id: 'cc-queuesl', section: 'cc', name: 'Queues by service level', desc: 'Answered, service level and abandon rate per queue', size: 'm', item: 'cc-queues', chip: 'range',
    render: (d) => {
      const qs = d.series?.queues || [];
      if (!qs.length) return <Empty>{d.seriesPending ? 'Loading' : 'No queue figures for this range yet.'}</Empty>;
      const names = new Map<string, string>(d.live.queues.map((q: any) => [String(q.uuid), String(q.name)]));
      return (
        <div className="ab-tw ab-d-flush">
          <table className="ab-table">
            <thead>
              <tr>
                <th>Queue</th>
                <th className="n">Answered</th>
                <th>Service level</th>
                <th className="n">Abandon</th>
              </tr>
            </thead>
            <tbody>
              {qs.map((q) => {
                const sl = q.totals.service_level_percent;
                const goal = q.target?.percent ?? null;
                const t = toneOf(sl, goal, d.targets.nearGoalPts);
                return (
                  <tr key={q.queue_uuid}>
                    <td><b>{q.queue_name || names.get(q.queue_uuid) || 'Queue'}</b></td>
                    <td className="n">{fmtN(q.totals.answered)}</td>
                    <td>
                      {sl == null ? (
                        <span className="ab-muted ab-small">No calls</span>
                      ) : (
                        <span className="ab-meter">
                          <span className="ab-meter-tr">
                            <span className={`ab-meter-fl ${t}`} style={{ width: `${Math.min(100, sl)}%` }} />
                            {goal != null ? <span className="ab-meter-gl" style={{ left: `${goal}%` }} title={`Goal ${goal}%`} /> : null}
                          </span>
                          <b>{sl.toFixed(0)}%</b>
                        </span>
                      )}
                    </td>
                    <td className="n">{fmtP(q.totals.abandon_percent, 1)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    },
  },
  {
    id: 'cc-top', section: 'cc', name: 'Most calls answered', desc: 'Top people by queue calls answered', size: 'm', item: 'cc-agents', chip: 'range', broad: true,
    render: (d) => {
      const top = [...d.agents].filter((a) => a.handledToday > 0).sort((a, b) => b.handledToday - a.handledToday).slice(0, 6);
      if (!top.length) return <Empty>{d.live.isAgentsLoading ? 'Loading' : 'Nobody has answered a queue call in this range.'}</Empty>;
      return <HBars items={top.map((a) => ({ label: a.name, value: a.handledToday }))} />;
    },
  },
  {
    id: 'my-calls', section: 'cc', name: 'My calls', desc: 'Calls you took and made', size: 's', item: 'cc-agents', chip: 'range', only: 'self',
    render: (d) => (
      <Kv
        value={d.calls.isPending ? 'Loading' : fmtN(d.calls.totalCalls)}
        sub={d.calls.isPending ? ' ' : callsInOut(d.calls)}
        spark={perBucket(d.calls.rows, d.short)}
      />
    ),
  },
  {
    id: 'my-aht', section: 'cc', name: 'My handle time', desc: 'Your average talk time per answered call', size: 's', item: 'cc-agents', chip: 'range', only: 'self',
    render: (d) => {
      if (d.calls.isPending) return <Kv value="Loading" />;
      const answered = d.calls.rows.filter((r: any) => callHandleSeconds(r) > 0);
      if (!answered.length) return <Empty>No answered calls in this range.</Empty>;
      const avg = answered.reduce((s: number, r: any) => s + callHandleSeconds(r), 0) / answered.length;
      return <Kv value={mmss(avg)} sub={`over ${fmtN(answered.length)} ${d.calls.isQueueBreakdownSampled ? 'of the latest ' : ''}answered calls`} />;
    },
  },
  {
    id: 'my-trend', section: 'cc', name: 'My calls by hour', desc: 'Calls you answered and made', size: 'l', item: 'cc-agents', chip: 'range', only: 'self',
    render: (d) => {
      const rows = d.calls.rows;
      if (!rows.length) return <Empty>{d.calls.isPending ? 'Loading' : 'No calls in this range.'}</Empty>;
      const hours = Array.from({ length: 24 }, (_, h) => ({ label: `${String(h).padStart(2, '0')}:00`, a: 0, m: 0 }));
      rows.forEach((r: any) => {
        const t = new Date(r.start_stamp);
        if (Number.isNaN(t.getTime())) return;
        const dir = String(r.direction || '').toLowerCase();
        if (dir === 'outbound') hours[t.getHours()].m += 1;
        else if (callTalkSeconds(r) > 0) hours[t.getHours()].a += 1;
      });
      const used = hours.filter((h) => h.a + h.m > 0);
      if (!used.length) return <Empty>No answered or made calls in this range.</Empty>;
      const first = hours.indexOf(used[0]);
      const last = hours.indexOf(used[used.length - 1]);
      return (
        <>
          <StackBars data={hours.slice(first, last + 1)} keys={[{ key: 'a', label: 'Answered' }, { key: 'm', label: 'Made' }]} height={190} grouped />
        </>
      );
    },
  },

  /* ----- Captain -----
     Every figure but "live now" is the Captain report for the board's range,
     worked out by captainFigures - the same numbers as the Captain pages and
     the Overview card. */
  {
    id: 'ai-now', section: 'captain', name: 'AI calls live now', desc: 'Calls an assistant is on this moment', size: 's', item: 'ai-live', chip: 'live',
    render: (d) => <Kv value={fmtN(d.aiLiveNow)} sub="in progress, from the live call feed" />,
  },
  {
    id: 'ai-chats', section: 'captain', name: 'AI chats', desc: 'Website and messaging chats an assistant answered', size: 's', item: 'ai-live', chip: 'range',
    render: (d) =>
      captainTile(d.captain.assistants.state, 'the AI chat count', () => {
        const f = d.captain.assistants.figures!;
        return <Kv value={fmtN(f.chats)} sub={`${fmtN(f.chatsOpen)} still open`} spark={sparkOf(f.byDay.map((x) => x.chats))} />;
      }),
  },
  {
    id: 'ai-today', section: 'captain', name: 'AI calls', desc: 'Calls an assistant answered', size: 's', item: 'ai-live', chip: 'range',
    render: (d) =>
      captainTile(d.captain.assistants.state, 'the AI call count', () => {
        const f = d.captain.assistants.figures!;
        return <Kv value={fmtN(f.calls)} sub={`${fmtN(f.callsTransferred)} transferred`} spark={sparkOf(f.byDay.map((x) => x.calls))} />;
      }),
  },
  {
    id: 'ai-solved', section: 'captain', name: 'Solved by AI', desc: 'Chats and calls finished without a person', size: 's', item: 'ai-live', chip: 'range',
    render: (d) =>
      captainTile(d.captain.assistants.state, 'the solved share', () => {
        const f = d.captain.assistants.figures!;
        return (
          <Kv
            value={fmtP(f.solvedPct, 0, 'No conversations')}
            sub={`${fmtN(f.solved)} of ${fmtN(f.chats + f.calls)} chats and calls · goal ${d.targets.captainSolvedGoalPct}%`}
            tone={f.solvedPct != null && f.solvedPct < d.targets.captainSolvedGoalPct ? 'warn' : ''}
          />
        );
      }),
  },
  {
    id: 'ai-hand', section: 'captain', name: 'Handed to people', desc: 'AI chats and calls passed to a person', size: 's', item: 'ai-live', chip: 'range',
    render: (d) =>
      captainTile(d.captain.assistants.state, 'the hand-over count', () => {
        const f = d.captain.assistants.figures!;
        return <Kv value={fmtN(f.handed)} sub={`${capCount(f.handedChats, 'chat')}, ${capCount(f.handedCalls, 'call')}`} />;
      }),
  },
  {
    id: 'ai-leads', section: 'captain', name: 'Leads captured', desc: 'Leads an assistant collected', size: 's', item: 'ai-leads', chip: 'range',
    render: (d) =>
      captainTile(d.captain.assistants.state, 'the lead count', () => <Kv value={fmtN(d.captain.assistants.figures!.leads)} sub="collected by an assistant" />),
  },
  {
    id: 'ai-copilot', section: 'captain', name: 'Copilot used', desc: 'Times people asked Copilot, and suggestions marked helpful', size: 's', item: 'ai-copilot', chip: 'range',
    render: (d) =>
      captainTile(d.captain.copilot.state, 'Copilot use', () => {
        const c = d.captain.copilot.data || {};
        const cards = c.cards || { shown: 0, up: 0 };
        return (
          <Kv
            value={fmtN(Number(c.requests) || 0)}
            sub={`requests · ${fmtN(cards.up)} of ${fmtN(cards.shown)} suggestions helpful`}
            spark={sparkOf((Array.isArray(c.by_day) ? c.by_day : []).map((x: any) => Number(x?.requests) || 0))}
          />
        );
      }),
  },
  {
    id: 'ai-assist', section: 'captain', name: 'Assistants', desc: 'Share solved without a person, per assistant', size: 'm', item: 'ai-assistants', chip: 'range',
    render: (d) =>
      captainTile(d.captain.assistants.state, "each assistant's solved share", () => {
        const rows = d.captain.assistants.figures!.assistants.filter((x) => x.conversations > 0);
        if (!rows.length) return <Empty>No AI conversations in this range.</Empty>;
        return <HBars color="var(--ai)" format={(v) => `${v.toFixed(0)}%`} items={rows.map((x) => ({ label: x.name, value: x.solvedPct || 0 }))} />;
      }),
  },
  {
    id: 'ai-gaps', section: 'captain', name: 'Top knowledge gaps', desc: 'Questions Captain could not answer', size: 'm', item: 'ai-knowledge', chip: 'range',
    render: (d) =>
      captainTile(d.captain.knowledge.state, 'the list of unanswered questions', () => {
        const gaps = (Array.isArray(d.captain.knowledge.data?.gaps) ? d.captain.knowledge.data.gaps : []).slice(0, 4);
        if (!gaps.length) return <Empty>No unanswered questions in this range.</Empty>;
        return (
          <ul className="ab-d-gaps">
            {gaps.map((g: any, i: number) => (
              <li key={`${g.question}-${i}`}>
                <b>{g.question}</b> <span className="ab-muted">asked {fmtN(g.times)} {Number(g.times) === 1 ? 'time' : 'times'}</span>
              </li>
            ))}
          </ul>
        );
      }),
  },
  {
    id: 'ai-sent', section: 'captain', name: 'AI caller sentiment', desc: 'How callers felt in AI conversations', size: 'l', item: 'ai-live', chip: 'range',
    render: () => (
      <Empty>No figure: caller sentiment is not recorded for AI calls or chats, so nothing is shown rather than a guess.</Empty>
    ),
  },

  /* ---------------- Workforce ---------------- */
  {
    id: 'wf-k-now', section: 'wfm', name: 'In adherence now', desc: 'Scheduled people in the duty state their schedule expects', size: 's', item: 'wf-rta', chip: 'live', broad: true,
    render: ({ wf }) => {
      const s = wf.live.scheduled.length;
      const v = s ? (wf.live.inAdherence / s) * 100 : null;
      return <Kv value={v == null ? 'Nobody scheduled' : `${Math.round(v)}%`} sub={`${wf.live.inAdherence} of ${s} people`} tone={v != null && v < wf.targets.adherenceGoalPct ? 'warn' : ''} />;
    },
  },
  {
    id: 'wf-k-out', section: 'wfm', name: 'Out of adherence', desc: 'People in the wrong duty state now', size: 's', item: 'wf-rta', chip: 'live', broad: true,
    render: ({ wf }) => {
      const o = wf.live.out;
      return (
        <Kv
          value={fmtN(o.length)}
          sub={o[0] ? `longest ${o[0].name.split(' ')[0]} · ${Math.round(o[0].outMin)} min` : 'everyone on schedule'}
          tone={wf.live.alerting.length > 2 ? 'crit' : o.length ? 'warn' : ''}
        />
      );
    },
  },
  {
    id: 'wf-k-gap', section: 'wfm', name: 'Staffing this half hour', desc: 'Scheduled on queue against needed (coverage, company-wide)', size: 's', item: 'wf-coverage', chip: 'live',
    render: ({ wf }) => {
      if (wf.coveragePending) return <Kv value="Loading" />;
      if (wf.coverageFailed) return <Empty>Coverage did not answer, so staffing is not shown.</Empty>;
      const b = bucketAt(wf.coverage, wf.clock.nowMin);
      if (!b) return <Empty>No coverage figure for this half hour.</Empty>;
      return (
        <Kv
          value={<>{b.scheduled}<small> / {b.need}</small></>}
          sub={b.gap < 0 ? `${-b.gap} short · ${b.start}` : b.need === 0 ? `no calls expected · ${b.start}` : `covered · ${b.start}`}
          tone={b.gap < 0 ? (b.gap <= -2 ? 'crit' : 'warn') : ''}
        />
      );
    },
  },
  {
    id: 'wf-k-adh', section: 'wfm', name: 'Adherence', desc: 'In-adherence minutes ÷ scheduled minutes', size: 's', item: 'wf-adherence', chip: 'range',
    render: ({ wf }) =>
      wf.summaryPending ? (
        <Kv value="Loading" />
      ) : (
        <Kv
          value={wf.adherence.adherence == null ? 'Not measured' : `${wf.adherence.adherence.toFixed(1)}%`}
          sub={`goal ${wf.targets.adherenceGoalPct}%`}
          spark={sparkOf(wf.adherenceByDay.map((x) => x.adh).filter((v): v is number => v != null))}
          tone={wf.adherence.adherence != null && wf.adherence.adherence < wf.targets.adherenceGoalPct ? 'warn' : ''}
        />
      ),
  },
  {
    id: 'wf-k-conf', section: 'wfm', name: 'Conformance', desc: 'On duty ÷ scheduled on queue', size: 's', item: 'wf-adherence', chip: 'range',
    render: ({ wf, rangeKey }) =>
      wf.summaryPending ? (
        <Kv value="Loading" />
      ) : (
        <Kv
          value={wf.adherence.conformance == null ? 'Not measured' : `${wf.adherence.conformance.toFixed(1)}%`}
          sub={RANGE_LABELS[rangeKey]}
          spark={sparkOf(wf.adherenceByDay.map((x) => x.conf).filter((v): v is number => v != null))}
        />
      ),
  },
  {
    id: 'wf-k-occ', section: 'wfm', name: 'Occupancy', desc: 'Calls + wrap-up ÷ time on duty', size: 's', item: 'wf-occupancy', chip: 'range',
    render: ({ wf }) =>
      wf.summaryPending ? (
        <Kv value="Loading" />
      ) : (
        <Kv
          value={wf.occupancy.occupancy == null ? 'Not on duty' : `${Math.round(wf.occupancy.occupancy)}%`}
          sub={`target ${wf.targets.occupancyTargetPct}% · productive ${wf.occupancy.productive == null ? 'none' : `${Math.round(wf.occupancy.productive)}%`}`}
          tone={wf.occupancy.occupancy != null && wf.occupancy.occupancy > 92 ? 'crit' : ''}
        />
      ),
  },
  {
    id: 'wf-k-brk', section: 'wfm', name: 'Breaks over allowance', desc: 'Breaks longer than their reason allows', size: 's', item: 'wf-breaks', chip: 'range',
    render: ({ wf }) =>
      wf.breaksPending ? (
        <Kv value="Loading" />
      ) : (
        <Kv
          value={fmtN(wf.breaks.over)}
          sub={`of ${wf.breaks.count} breaks · ${Math.round(wf.breaks.overSeconds / 60)} min over`}
          tone={wf.breaks.over > 5 ? 'crit' : wf.breaks.over ? 'warn' : ''}
        />
      ),
  },
  {
    id: 'wf-c-cov', section: 'wfm', name: 'Coverage today', desc: 'Scheduled on queue against needed, every half hour', size: 'm', item: 'wf-coverage', chip: 'today',
    render: ({ wf }) => {
      if (wf.coveragePending) return <Empty>Loading coverage</Empty>;
      const active = wf.coverage.map((b, i) => (b.scheduled > 0 || b.need > 0 ? i : -1)).filter((i) => i >= 0);
      if (!active.length) return <Empty>Nobody scheduled on queue and no calls expected today.</Empty>;
      const shown = wf.coverage.slice(Math.max(0, active[0] - 1), active[active.length - 1] + 2);
      return <StackBars grouped height={190} data={shown.map((b) => ({ label: b.start, sch: b.scheduled, need: b.need }))} keys={[{ key: 'sch', label: 'Scheduled' }, { key: 'need', label: 'Needed' }]} />;
    },
  },
  {
    id: 'wf-c-adh', section: 'wfm', name: 'Adherence trend', desc: 'Adherence and conformance against the goal', size: 'm', item: 'wf-adherence', chip: 'range',
    render: ({ wf }) =>
      wf.summaryPending ? (
        <Empty>Loading adherence</Empty>
      ) : wf.adherenceByDay.filter((x) => x.adh != null).length < 2 ? (
        <Empty>A trend needs two or more measured days: choose a longer range for this board.</Empty>
      ) : (
        <LineGoal data={wf.adherenceByDay} yKey="adh" label="Adherence" more={[{ key: 'conf', label: 'Conformance' }]} goal={wf.targets.adherenceGoalPct} min={0} max={100} height={190} />
      ),
  },
  {
    id: 'wf-c-brk', section: 'wfm', name: 'Break time by reason', desc: 'Time on break per reason', size: 'm', item: 'wf-breaks', chip: 'range',
    render: ({ wf }) =>
      wf.breaksPending ? (
        <Empty>Loading breaks</Empty>
      ) : wf.breaks.byReason.length ? (
        <HBars items={wf.breaks.byReason.map((r) => ({ label: r.reason, value: Math.round(r.seconds / 60), tip: `${r.reason}: ${hrs(r.seconds)}, ${r.count} breaks` }))} format={(v) => hrs(v * 60)} color="var(--brk)" />
      ) : (
        <Empty>No breaks in this range.</Empty>
      ),
  },
  {
    id: 'wf-t-out', section: 'wfm', name: 'Off schedule now', desc: 'Who is out of adherence, longest first', size: 'm', item: 'wf-rta', chip: 'live', broad: true,
    render: ({ wf }) => {
      const o = wf.live.out.slice(0, 6);
      if (wf.live.pending && !wf.live.rows.length) return <Empty>Loading</Empty>;
      if (!o.length) return <Empty>Everyone is on schedule.</Empty>;
      return (
        <div className="ab-tw">
          <table className="ab-table">
            <thead>
              <tr>
                <th>Person</th>
                <th>Scheduled</th>
                <th>Duty now</th>
                <th className="n">For</th>
              </tr>
            </thead>
            <tbody>
              {o.map((r) => (
                <tr key={r.user_uuid}>
                  <td><b>{r.name}</b></td>
                  <td><ActPill code={r.code} codes={wf.codes} /></td>
                  <td><DutyNow duty={r.duty} onCall={r.onCall} /></td>
                  <td className="n">{Math.round(r.outMin)} min</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    },
  },
  {
    id: 'wf-t-to', section: 'wfm', name: 'Time off to decide', desc: 'Requests waiting for a decision', size: 'm', item: 'wf-timeoff', chip: 'live', broad: true,
    render: ({ wf }) => {
      const l = wf.timeOff.filter((r) => r?.status === 'pending');
      if (wf.timeOffPending) return <Empty>Loading requests</Empty>;
      if (!l.length) return <Empty>Nothing waiting.</Empty>;
      return (
        <div className="ab-tw">
          <table className="ab-table">
            <thead>
              <tr>
                <th>Person</th>
                <th>Code</th>
                <th>From</th>
                <th className="n">Days</th>
              </tr>
            </thead>
            <tbody>
              {l.slice(0, 6).map((r: any) => (
                <tr key={r.id || `${r.user_uuid}-${r.date_from}`}>
                  <td><b>{wf.nameOf(String(r.user_uuid))}</b></td>
                  <td>{wf.codes.nameOf(r.code)}</td>
                  <td>{dayText(r.date_from)}</td>
                  <td className="n">{datesBetween(r.date_from, r.date_to).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    },
  },
  {
    id: 'wf-my-next', section: 'wfm', name: 'My next activity', desc: 'What your schedule says comes next', size: 's', item: 'wf-schedules', chip: 'live', only: 'self',
    render: ({ wf }) => {
      const me = wf.live.rows.find((r) => r.user_uuid === wf.live.myUuid);
      if (!me) return <Kv value="Loading" />;
      return (
        <Kv
          value={me.next ? (me.next.code ? wf.codes.nameOf(me.next.code) : 'Shift ends') : 'Nothing more today'}
          sub={me.next ? `at ${hm(me.next.at)} · now ${me.code ? wf.codes.nameOf(me.code) : 'not scheduled'}` : ' '}
        />
      );
    },
  },
  {
    id: 'wf-my-to', section: 'wfm', name: 'My time off', desc: 'Your next approved time off and requests waiting', size: 's', item: 'wf-timeoff', chip: 'live', only: 'self',
    render: ({ wf }) => {
      if (wf.timeOffPending) return <Kv value="Loading" />;
      const next = wf.timeOff.filter((r) => r?.status === 'approved' && String(r.date_to) >= wf.clock.today).sort((a, b) => String(a.date_from).localeCompare(String(b.date_from)))[0];
      const waiting = wf.timeOff.filter((r) => r?.status === 'pending').length;
      return <Kv value={next ? dayText(next.date_from > wf.clock.today ? next.date_from : wf.clock.today) : 'None booked'} sub={`${next ? `${wf.codes.nameOf(next.code)} · ` : ''}${waiting} waiting`} />;
    },
  },
  {
    id: 'wf-my-sched', section: 'wfm', name: 'My schedule today', desc: 'Your published schedule today, with a line at now', size: 'l', item: 'wf-schedules', chip: 'today', only: 'self',
    render: ({ wf }) => {
      const s = wf.live.scheduleRows.find((r) => r.user_uuid === wf.live.myUuid && r.date === wf.clock.today);
      if (!s?.published || !s.blocks?.length) return <Empty>{s && !s.published ? 'Your schedule for today is still a draft.' : 'No published schedule for you today.'}</Empty>;
      return <Timeline nowMin={wf.clock.nowMin} rows={[{ key: 's', label: 'Scheduled', lines: [{ segs: blockSegs(s.blocks, wf.codes), name: 'Scheduled' }] }]} />;
    },
  },
];

export const WIDGET_BY_ID: Record<string, WidgetDef> = Object.fromEntries(WIDGETS.map((w) => [w.id, w]));
