import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Ic, type McmIconName } from '@/components/mcm/icons';
import { handleDate } from '@/components/custom/date-dropdown/constant';
import { useCallStats } from '@/hooks/use-call-stats';
import { useLiveContactCentre } from '@/hooks/use-live-contact-centre';
import { useAgentDuty } from '@/hooks/use-agent-duty';
import { useMyPresence } from '@/hooks/use-my-presence';
import { useUser } from '@/hooks/use-user';
import { describeDuty, dutyTone } from '@/lib/agent-duty';
import { isMonitoringCallForForwardValue } from '@/pages/monitoring/live-call-helpers';
import { buildAttentionItems, type AttentionItem } from '@/pages/dashboard/home/attention';
import { fetchPhone, getCallQueueInvolvements } from '@/services/api';
import { useQueueSeries } from '@/hooks/use-queue-series';
import { readQualityFigures } from '@/lib/call-quality';
import { callsQualityReport, callsSummaryReport, resultOf, type RangeBody } from '@/services/api/analytics-api';
import { serverReportQuery } from '../speed';
import { useAnalyticsAccess } from '../access';
import { useAnalyticsCapabilities } from '../capabilities';
import { ANALYTICS_ITEMS, ITEM_BY_ID, PRODUCTS, itemForPath, type ProductKey } from '../nav';
import { libraryItemFor } from './library-catalogue';
import { fmtN, fmtP, mmss } from '../kit/format';
import { EmptyState, FigureOrSkel, Pill, PageHead, Panel, SkelValue, Spark } from '../kit/ui';
import { perBucket, SECTION_TEXT } from '../dashboards/widgets';
import { useBoards } from '../dashboards/use-boards';
import { useAiCallsNow, useCaptainToday } from '../data/captain-data';
import { goalTone, mosTone as mosToneOf, useAnalyticsTargets } from '../data/targets';
import { useAnalyticsStore, type DashSection } from './analytics-store';
import { useWfOverview } from '../workforce/overview-card';
import '../dash.css';

/**
 * Overview: a summary only. One health line, one card per product the person
 * can see, what needs attention, and the way into the Library. Every figure is
 * read from the feeds the product already runs (call log, live queue feed, the
 * Captain report and the live call feed); a card whose feed is not there says so instead of
 * showing a number. Agents get "My day" instead, with only their own figures.
 */

const TODAY = handleDate('Today');
const KPI_POLL = 30000;

type Fig = { label: string; value: ReactNode; tone?: 'warn' | 'crit' | 'good' };

/** On track / Watch / Act now, or a quiet pill where no goal exists to judge against. */
type Status = { tone: 'good' | 'warn' | 'crit' | 'mute'; text: string; rule: string };

const STATUS_WORD = { good: 'On track', warn: 'Watch', crit: 'Act now' } as const;

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};

const SECTION_OF: Record<ProductKey, DashSection> = { phone: 'phone', cc: 'cc', captain: 'captain', wfm: 'wfm' };

/* One card per product, as the prototype: tag and status, three figures, a
   trend line for today, then the way into its dashboard and its reports. */
const Card = ({
  product,
  reportsTo,
  figs,
  status,
  spark,
  note,
}: {
  product: ProductKey;
  reportsTo?: string;
  figs: Fig[];
  status: Status;
  spark?: { values: (number | null)[]; label: string } | null;
  note?: ReactNode;
}) => {
  const p = PRODUCTS.find((x) => x.key === product)!;
  return (
    <article className={`ab-ov-card ${status.tone}`} data-product={product}>
      <div className="ab-ov-ch">
        <span className={`ab-ptag ${p.key}`}>
          <Ic n={p.icon} size={12} />
          {p.label} · {p.tag}
        </span>
        <span title={status.rule}>
          <Pill tone={status.tone} dot>
            {status.text}
          </Pill>
        </span>
      </div>
      <span className={`ab-ov-f${figs.length === 4 ? ' four' : ''}`}>
        {figs.map((f) => (
          <span key={f.label}>
            <small>{f.label}</small>
            <b className={f.tone || ''}>
              <FigureOrSkel value={f.value} />
            </b>
          </span>
        ))}
      </span>
      {spark && spark.values.filter((v) => typeof v === 'number').length >= 2 ? (
        <div className="ab-ov-sp" aria-label={spark.label}>
          <Spark values={spark.values} />
          <small>{spark.label}</small>
        </div>
      ) : null}
      {note ? <span className="ab-ov-note">{note}</span> : null}
      <span className="ab-ov-rule">{status.rule}</span>
      <div className="ab-ov-acts">
        <Link to={`/analytics/dashboards?section=${SECTION_OF[product]}`} className="ab-btn sm">
          <Ic n="grid" size={12} />
          Dashboard
        </Link>
        {reportsTo ? (
          <Link to={reportsTo} className="ab-btn sm ghost">
            Reports <Ic n="chev" size={12} />
          </Link>
        ) : null}
      </div>
    </article>
  );
};

const AttentionList = ({ items }: { items: AttentionItem[] }) => (
  <div className="ab-ov-att">
    {items.slice(0, 6).map((a) => (
      <Link key={a.id} to={a.action.to}>
        <span className={`ab-ov-attic ${a.level}`}>
          <Ic n={a.icon} size={14} />
        </span>
        <span>
          <b>{a.title}</b>
          <small>{a.detail}</small>
        </span>
        <span className="ab-ov-go">{a.action.label}</span>
      </Link>
    ))}
  </div>
);

/** First page of a product this person may open, in menu order. */
const useFirstPage = () => {
  const { levelOf } = useAnalyticsAccess();
  return (product: ProductKey) => ANALYTICS_ITEMS.find((i) => i.product === product && levelOf(i) !== 'none')?.path;
};

const OverviewPage = () => {
  const { isAgent } = useAnalyticsAccess();
  return isAgent ? <MyDay /> : <CompanyOverview />;
};

/* ---------- admins, location and group managers ---------- */

/* Today's calls for a viewer below the whole company: the reach-cut calls
   summary report (as Calls & numbers reads it). The call log is cut by the
   role's call report setting instead, so a group or own-reach viewer whose
   role may read every call would see the company's figures. */
const useReachCallsToday = (enabled: boolean) => {
  const body: RangeBody = { from: TODAY.from, to: TODAY.to, tz: TODAY.timezone, interval: 'hour' };
  const q = useQuery({
    ...serverReportQuery<any>('calls-summary', callsSummaryReport, body),
    enabled,
    refetchInterval: KPI_POLL,
  });
  const t = q.data?.totals;
  if (!enabled) return null;
  if (q.isPending) return { state: 'loading' as const };
  if (q.isError || !t) return { state: 'failed' as const };
  const n = (v: unknown) => Number(v) || 0;
  const perHour = (Array.isArray(q.data?.buckets) ? q.data.buckets : []).map((b: any) => n(b?.in) + n(b?.out) + n(b?.internal));
  const lo = perHour.findIndex((v: number) => v > 0);
  const hi = perHour.length - 1 - [...perHour].reverse().findIndex((v: number) => v > 0);
  return {
    state: 'ready' as const,
    calls: n(t.calls),
    missed: n(t.missed) + n(t.abandoned),
    spark: lo < 0 ? [] : perHour.slice(lo, hi + 1),
  };
};

const CompanyOverview = () => {
  const { productOn, levelOf, reach } = useAnalyticsAccess();
  const caps = useAnalyticsCapabilities();
  const { user } = useUser();
  const firstPage = useFirstPage();
  /* Goals and thresholds from Analytics › Settings. */
  const { targets } = useAnalyticsTargets();
  const CAPTAIN_SOLVED_GOAL = targets.captainSolvedGoalPct;
  const GOOD_MOS = targets.mosGood;
  const FAIR_MOS = targets.mosPoor;
  const NEAR = targets.nearGoalPts;

  const phoneOn = productOn('phone') && Boolean(firstPage('phone'));
  const ccOn = productOn('cc') && levelOf(ITEM_BY_ID['cc-queues-live']) !== 'none';
  const captainOn = productOn('captain') && Boolean(firstPage('captain'));
  const qualityOn = phoneOn && levelOf(ITEM_BY_ID['phone-quality']) !== 'none';
  const wfOn = productOn('wfm') && levelOf(ITEM_BY_ID['wf-rta']) !== 'none';
  const wf = useWfOverview(wfOn);

  /* Both hooks share their cache with Home and Performance, so opening
     Overview after them costs no extra request. */
  const calls = useCallStats(TODAY);
  /* Below the whole company the card counts the reach, not the role's call report setting. */
  const reachCut = phoneOn && reach !== 'company';
  const reachCalls = useReachCallsToday(reachCut && caps.has('calls-summary'));
  const reachWait = reachCut && !caps.ready;
  const live = useLiveContactCentre(TODAY, { enabled: ccOn });
  const { data: voicemails } = useQuery({
    queryKey: ['analyticsOverviewVoicemails', TODAY.from, TODAY.to],
    queryFn: () =>
      fetchPhone({
        page: 1,
        limit: 1,
        type: 'voicemail',
        filter: [],
        filter_date: { from: TODAY.from, to: TODAY.to },
        sort: { key: 'start_stamp', desc: true },
      }),
    select: (res: any) =>
      Number(res?.data?.data?.result?.totalItems ?? res?.data?.data?.result?.totalRecords) || 0,
    refetchInterval: KPI_POLL,
    /* Asked again when the tab is looked at again: the timer stops while it is hidden. */
    refetchOnWindowFocus: true,
    enabled: phoneOn,
  });

  /* Call quality today: the server report when installed, else the latest calls. */
  const qualityBody: RangeBody = { from: TODAY.from, to: TODAY.to, tz: TODAY.timezone, interval: 'hour' };
  const qualityServer = useQuery({
    queryKey: ['analyticsPhoneReport', 'calls-quality', qualityBody],
    queryFn: async () => resultOf<any>(await callsQualityReport(qualityBody)),
    enabled: qualityOn && caps.has('calls-quality'),
    staleTime: 60 * 1000,
    retry: false,
  });
  const mos = useMemo(() => {
    if (!qualityOn) return null;
    if (caps.has('calls-quality')) {
      const v = qualityServer.data?.avg_mos;
      return typeof v === 'number' && qualityServer.data?.measured ? { avg: v, n: Number(qualityServer.data.measured) || 0 } : null;
    }
    const scores = calls.rows.map((r: any) => readQualityFigures(r).mos).filter((m: unknown): m is number => typeof m === 'number');
    return scores.length ? { avg: scores.reduce((a: number, b: number) => a + b, 0) / scores.length, n: scores.length } : null;
  }, [qualityOn, caps, qualityServer.data, calls.rows]);

  /* Service level by hour today, for the contact-centre trend line. */
  const queueUuids = useMemo(() => live.queues.map((q: any) => q.uuid).filter(Boolean) as string[], [live.queues]);
  const slSeries = useQueueSeries(TODAY, { granularity: 'hour', queueUuids, enabled: ccOn && queueUuids.length > 0, refetchMs: 60000 });

  const queueAttention = useMemo(
    () =>
      ccOn
        ? buildAttentionItems({
            queues: live.queues,
            activeQueueCalls: live.activeQueueCalls,
            waitingCalls: live.waitingCalls,
            longestWaitSecs: live.longestWaitSecs,
            liveSlaByName: live.liveSlaByName,
            usersOnlineStatus: live.usersOnlineStatus,
            onlineAgentsCount: live.onlineAgentsCount,
          })
        : [],
    [ccOn, live],
  );
  /* Workforce adds who is off schedule, breaks over their allowance and a short half hour. */
  const attention = useMemo(() => {
    const all = [...queueAttention, ...(wfOn ? wf.attention : [])];
    return [...all.filter((a) => a.level === 'crit'), ...all.filter((a) => a.level !== 'crit')];
  }, [queueAttention, wfOn, wf.attention]);
  const crit = attention.filter((a) => a.level === 'crit').length;

  /* Captain: today's figures from the Captain report (the same hook the
     Captain live tiles and dashboard widgets use), and the AI calls going on
     right now from the live call feed. */
  const captain = useCaptainToday(undefined, { enabled: captainOn });
  const aiLiveNow = useAiCallsNow().length;
  const cf = captain.figures;
  const capWait = captain.state === 'loading' ? 'Loading' : null;
  const capValue = (v: ReactNode) => (capWait ? capWait : cf ? v : 'Not shown');
  const aiFigs: Fig[] = [
    { label: 'AI chats today', value: capValue(fmtN(cf?.chats)) },
    { label: 'AI calls today', value: capValue(fmtN(cf?.calls)) },
    {
      label: 'Solved by AI',
      value: capValue(fmtP(cf?.solvedPct, 0, 'None yet')),
      tone: cf?.solvedPct != null && cf.solvedPct < CAPTAIN_SOLVED_GOAL ? 'warn' : cf?.solvedPct != null ? 'good' : undefined,
    },
    { label: 'AI calls live now', value: fmtN(aiLiveNow) },
  ];
  const captainNote =
    captain.state === 'failed'
      ? 'The Captain report did not answer, so today’s AI chats, calls and solved share are not shown.'
      : captain.state === 'off'
        ? 'Today’s AI figures come from the Captain report, which captain-api does not have yet.'
        : captain.state === 'ready' && !cf?.byHour
          ? 'No trend line: the Captain report counts by day, not by hour.'
          : undefined;
  const captainSpark =
    cf?.byHour && cf.byHour.length >= 2 ? { values: cf.byHour.map((h) => h.conversations), label: 'AI conversations by hour today' } : null;

  const sl = live.serviceLevel;
  const slGoal = sl.targetPercent;
  const slTone = goalTone(sl.percent, slGoal, NEAR) || undefined;

  /* Status rules. Each uses a target the company already has; where none
     exists the pill says so instead of judging. */
  const mosTone = mos ? mosToneOf(mos.avg, targets) : null;
  const phoneStatus: Status = !qualityOn
    ? { tone: 'mute', text: 'No goal set', rule: 'No target your role can see, so no status is given.' }
    : mosTone
      ? {
          tone: mosTone,
          text: STATUS_WORD[mosTone],
          rule: `Rule: today’s average call quality. ${GOOD_MOS.toFixed(1)} MOS or more is on track, under ${FAIR_MOS.toFixed(1)} is act now.`,
        }
      : { tone: 'mute', text: 'Not measured yet', rule: `Rule: today’s average call quality (${GOOD_MOS.toFixed(1)} MOS or more is on track). No call is scored yet today.` };

  /* The contact-centre pill judges queues only; Workforce items have their own card. */
  const queueCrit = queueAttention.filter((a) => a.level === 'crit').length;
  const ccTone: 'good' | 'warn' | 'crit' | null =
    queueCrit || slTone === 'crit'
      ? 'crit'
      : queueAttention.length || slTone === 'warn'
        ? 'warn'
        : slTone === 'good' || queueAttention.length === 0
          ? 'good'
          : null;
  const ccStatus: Status =
    sl.percent == null && !queueAttention.length
      ? { tone: 'mute', text: 'No calls yet', rule: 'Rule: service level against each queue’s goal, plus queue alerts. No queue call yet today.' }
      : {
          tone: ccTone || 'good',
          text: STATUS_WORD[ccTone || 'good'],
          rule: `Rule: service level against ${slGoal != null ? `the ${slGoal}% goal` : 'each queue’s goal'} (watch within ${NEAR} points, act now below that), plus queue alerts.`,
        };
  const captainRule = `Rule: today’s solved by AI, chats and calls together, against the ${CAPTAIN_SOLVED_GOAL}% goal the Captain reports use. ${CAPTAIN_SOLVED_GOAL}% or more is on track, under it is watch.`;
  const captainStatus: Status =
    captain.state !== 'ready' || !cf
      ? { tone: 'mute', text: captain.state === 'loading' ? 'Loading' : 'Not measured', rule: captainRule }
      : cf.solvedPct == null
        ? { tone: 'mute', text: 'No conversations yet', rule: captainRule }
        : cf.solvedPct >= CAPTAIN_SOLVED_GOAL
          ? { tone: 'good', text: STATUS_WORD.good, rule: captainRule }
          : { tone: 'warn', text: STATUS_WORD.warn, rule: captainRule };

  const slSpark = (slSeries.data?.totals?.series || []).filter((b) => b.offered > 0).map((b) => b.service_level_percent);
  /* Abandon rate from the same queue series as the service level: queue calls only, none offered = no calls yet. */
  const queueToday = slSeries.data?.totals?.totals;
  const abandonValue: ReactNode = !queueUuids.length
    ? 'No calls yet'
    : slSeries.isPending
      ? 'Loading'
      : slSeries.isError || !slSeries.data
        ? 'Not shown'
        : queueToday && queueToday.offered > 0
          ? fmtP(queueToday.abandon_percent, 1, 'No calls yet')
          : 'No calls yet';
  const anyProduct = phoneOn || ccOn || captainOn || wfOn;
  const cardCount = [phoneOn, ccOn, captainOn, wfOn].filter(Boolean).length;
  const firstName = String(user?.user_info?.first_name || '').trim();

  return (
    <div className="ab-page">
      <PageHead
        title="Overview"
        sub={`${greeting()}${firstName ? `, ${firstName}` : ''}. A summary of today in your scope. The detail is in Dashboards and the reports.`}
      />

      {ccOn || wfOn ? (
        <div className={`ab-ov-banner ${crit ? 'crit' : attention.length ? 'warn' : 'good'}`}>
          <span className="ab-ov-ic">
            <Ic n={attention.length ? 'alert' : 'check'} size={18} />
          </span>
          <span className="ab-ov-bt">
            <b>
              {attention.length === 0
                ? 'Nothing needs attention right now'
                : `${attention.length} ${attention.length === 1 ? 'thing needs' : 'things need'} attention`}
            </b>
            <span>
              {attention.length === 0
                ? 'Every queue is within its goals and nobody is waiting too long.'
                : crit
                  ? `${crit} urgent. The most urgent is listed first below.`
                  : 'None is urgent yet.'}
            </span>
          </span>
        </div>
      ) : null}

      {!anyProduct ? (
        <EmptyState title="Nothing to show yet" icon="chart">
          Your role or your company’s plan does not include a product with live figures.
        </EmptyState>
      ) : (
        <div className={`ab-ov-prods${cardCount === 4 ? ' wf-four' : ''}`}>
          {phoneOn ? (
            <Card
              product="phone"
              reportsTo={firstPage('phone')}
              status={phoneStatus}
              figs={[
                reachCalls || reachWait
                  ? {
                      label: 'Calls today',
                      value: reachCalls?.state === 'ready' ? fmtN(reachCalls.calls) : reachCalls?.state === 'failed' ? 'Not shown' : 'Loading',
                    }
                  : { label: 'Calls today', value: fmtN(calls.totalCalls) },
                reachCalls || reachWait
                  ? {
                      label: 'Missed',
                      value: reachCalls?.state === 'ready' ? fmtN(reachCalls.missed) : reachCalls?.state === 'failed' ? 'Not shown' : 'Loading',
                      tone: reachCalls?.state === 'ready' && reachCalls.missed > 0 ? 'warn' : undefined,
                    }
                  : { label: 'Missed', value: fmtN(calls.missedCalls), tone: calls.missedCalls > 0 ? 'warn' : undefined },
                qualityOn
                  ? {
                      label: 'Call quality',
                      value: mos ? `${mos.avg.toFixed(2)} MOS` : 'Not measured',
                      tone: mosTone === 'crit' ? 'crit' : mosTone === 'warn' ? 'warn' : undefined,
                    }
                  : { label: 'Voicemails', value: voicemails === undefined ? 'Loading' : fmtN(voicemails) },
              ]}
              spark={
                reachCalls || reachWait
                  ? { values: reachCalls?.state === 'ready' ? reachCalls.spark : [], label: 'Calls by hour today' }
                  : {
                      values: perBucket(calls.rows, true),
                      label: calls.isQueueBreakdownSampled ? `Calls by hour today, latest ${fmtN(calls.sampledRowCount)}` : 'Calls by hour today',
                    }
              }
              note={
                reachCalls?.state === 'failed'
                  ? 'The calls report did not answer, so today’s calls in your scope are not shown.'
                  : !reachCalls && !reachWait && calls.isPending
                    ? 'Loading today’s calls'
                    : undefined
              }
            />
          ) : null}
          {ccOn ? (
            <Card
              product="cc"
              reportsTo={firstPage('cc')}
              status={ccStatus}
              figs={[
                {
                  label: 'Service level',
                  value: fmtP(sl.percent, 0, 'No calls yet'),
                  tone: slTone,
                },
                { label: 'Abandon rate', value: abandonValue },
                {
                  label: 'Waiting now',
                  value: fmtN(live.waitingCalls.length),
                  tone: live.waitingCalls.length > 0 ? 'warn' : undefined,
                },
              ]}
              spark={{ values: slSpark, label: 'Service level by hour today' }}
              note={
                sl.source === 'call-log' && live.isCdrSampled
                  ? `Service level counted from the latest ${fmtN(calls.sampledRowCount)} calls today`
                  : undefined
              }
            />
          ) : null}
          {captainOn ? (
            <Card
              product="captain"
              reportsTo={firstPage('captain')}
              status={captainStatus}
              figs={aiFigs}
              spark={captainSpark}
              note={captainNote}
            />
          ) : null}
          {wfOn ? (
            <Card
              product="wfm"
              reportsTo={firstPage('wfm')}
              status={wf.status}
              figs={[
                {
                  label: 'Adherence today',
                  value: wf.pending && wf.adherence === null ? 'Loading' : wf.adherence === null ? 'Not measured' : (
                    <>
                      {Math.round(wf.adherence)}%<small className="ab-muted"> / {wf.goal}%</small>
                    </>
                  ),
                  tone: wf.adherence === null ? undefined : wf.adherence >= wf.goal ? 'good' : wf.adherence >= 75 ? 'warn' : 'crit',
                },
                { label: 'Out of adherence now', value: fmtN(wf.out.length), tone: wf.alerting.length ? 'warn' : undefined },
                ...(wf.coverageOn
                  ? [
                      {
                        label: 'Staffing this half hour',
                        value: wf.coveragePending ? 'Loading' : !wf.staffing ? 'No figure' : wf.staffing.gap < 0 ? `${-wf.staffing.gap} short` : wf.staffing.need === 0 ? 'No calls expected' : wf.staffing.gap > 0 ? `${wf.staffing.gap} spare` : 'Covered',
                        tone: (wf.staffing && wf.staffing.gap < 0 ? 'crit' : undefined) as Fig['tone'],
                      },
                    ]
                  : []),
                { label: 'Breaks over allowance', value: wf.breaksPending ? 'Loading' : fmtN(wf.breaksOver), tone: wf.breaksOver ? 'warn' : undefined },
              ]}
              spark={{ values: wf.spark, label: 'Adherence by hour today' }}
            />
          ) : null}
        </div>
      )}

      {/* As the prototype: what needs attention beside your dashboards and favourite reports. */}
      {ccOn || wfOn ? (
        <div className="ab-ov-grid">
          <Panel
            title="Needs attention"
            right={<Pill tone={attention.length ? (crit ? 'crit' : 'warn') : 'good'}>{attention.length} {attention.length === 1 ? 'item' : 'items'}</Pill>}
          >
            {attention.length ? <AttentionList items={attention} /> : <p className="ab-muted">Nothing needs attention right now.</p>}
          </Panel>
          <div className="ab-ov-side">
            <YourDashboards />
            <FavouriteReports />
          </div>
        </div>
      ) : (
        <div className="ab-cols2">
          <YourDashboards />
          <FavouriteReports />
        </div>
      )}
    </div>
  );
};

/* The person's own boards, by section; each opens on the Dashboards page. */
const YourDashboards = ({ title = 'Your dashboards' }: { title?: string }) => {
  const { productOn } = useAnalyticsAccess();
  const { list, store } = useBoards();
  const sections = (['phone', 'cc', 'captain', 'wfm'] as DashSection[]).filter((s) => productOn(s));
  const groups = sections.map((s) => ({ s, boards: list.filter((d) => d.section === s) })).filter((g) => g.boards.length);
  return (
    <Panel
      title={title}
      right={
        <Link to="/analytics/dashboards" className="ab-btn sm">
          All <Ic n="chev" size={12} />
        </Link>
      }
    >
      {store.loading ? (
        <p className="ab-muted ab-small">Loading your dashboards</p>
      ) : groups.length ? (
        groups.map((g) => (
          <div className="ab-ov-dl" key={g.s}>
            <span>{SECTION_TEXT[g.s].label}</span>
            {g.boards.map((d) => (
              <Link key={d.id} to={`/analytics/dashboards?section=${g.s}&d=${encodeURIComponent(d.id)}`} className="ab-chip">
                <Ic n="grid" size={12} />
                {d.name}
              </Link>
            ))}
          </div>
        ))
      ) : (
        <p className="ab-muted ab-small">No dashboards yet. Build one under Dashboards.</p>
      )}
    </Panel>
  );
};

/* Reports starred with Favourite at the top of their page. */
const FavouriteReports = () => {
  const { levelOf, isAgent } = useAnalyticsAccess();
  const store = useAnalyticsStore();
  /* A key is a report page, or a table report the Library opens itself. */
  const items = store.favourites
    .map((key) => libraryItemFor(key) || (key.includes('?') ? undefined : itemForPath(key)))
    .filter((i): i is NonNullable<ReturnType<typeof itemForPath>> => Boolean(i) && levelOf(i) !== 'none');
  const unique = items.filter((i, k) => items.findIndex((x) => x.id === i.id) === k);
  return (
    <Panel
      title="Favourite reports"
      right={
        <Link to="/analytics/library" className="ab-btn sm">
          Library <Ic n="chev" size={12} />
        </Link>
      }
    >
      {store.loading ? (
        <p className="ab-muted ab-small">Loading your favourites</p>
      ) : unique.length ? (
        <div className="ab-ov-fav">
          {unique.map((i) => (
            <Link key={i.id} to={i.path} className="ab-chip">
              <Ic n={i.icon} size={12} />
              {isAgent && i.ownLabel ? i.ownLabel : i.label}
            </Link>
          ))}
        </div>
      ) : (
        <p className="ab-muted ab-small">
          No favourites yet. Open a report and choose <b>Favourite</b> at the top of the page to pin it here.
        </p>
      )}
    </Panel>
  );
};

/* ---------- agents: My day ---------- */

const MyDay = () => {
  const { productOn, levelOf } = useAnalyticsAccess();
  const { user } = useUser();
  const ccOn = productOn('cc') && levelOf(ITEM_BY_ID['cc-queues-live']) !== 'none';
  const phoneOn = levelOf(ITEM_BY_ID['phone-history']) !== 'none';

  const wfOn = productOn('wfm') && levelOf(ITEM_BY_ID['wf-rta']) !== 'none';
  const wf = useWfOverview(wfOn);
  const wfMe = wf.me;
  const presence = useMyPresence();
  const { mine: myDuty } = useAgentDuty();
  /* The server cuts the call log to this person, so these are their own calls. */
  const calls = useCallStats(TODAY);
  const live = useLiveContactCentre(TODAY, { enabled: ccOn });

  const { data: voicemails } = useQuery({
    queryKey: ['analyticsMyDayVoicemails', TODAY.from, TODAY.to],
    queryFn: () =>
      fetchPhone({
        page: 1,
        limit: 1,
        type: 'voicemail',
        filter: [],
        filter_date: { from: TODAY.from, to: TODAY.to },
        sort: { key: 'start_stamp', desc: true },
      }),
    select: (res: any) =>
      Number(res?.data?.data?.result?.totalItems ?? res?.data?.data?.result?.totalRecords) || 0,
    refetchInterval: KPI_POLL,
    /* Asked again when the tab is looked at again: the timer stops while it is hidden. */
    refetchOnWindowFocus: true,
    enabled: phoneOn,
  });

  /* The queues this person belongs to - same cached read the work list uses. */
  const involvement = useQuery({
    queryKey: ['agent-work-list', 'queue-involvement'],
    queryFn: () => getCallQueueInvolvements({}),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    enabled: ccOn,
  });
  const myQueues = useMemo(() => {
    const payload: any = involvement.data;
    const rows: any[] =
      payload?.data?.data?.rows || payload?.data?.data || payload?.data?.result || payload?.data || [];
    return (Array.isArray(rows) ? rows : [])
      .map((r: any) => ({ id: String(r?.uuid || r?._id || '').trim(), name: String(r?.name || '').trim() }))
      .filter((q) => q.id);
  }, [involvement.data]);

  const waitingMine = useMemo(
    () => live.waitingCalls.filter((c: any) => myQueues.some((q) => isMonitoringCallForForwardValue(c, q.id))),
    [live.waitingCalls, myQueues],
  );
  const callbacksMine = myQueues.reduce((sum, q) => sum + (Number(live.callbacksByQueueUuid?.[q.id]) || 0), 0);

  const firstName = String(user?.user_info?.first_name || '').trim();
  const dutyWords = describeDuty(myDuty);
  const tone = dutyTone(myDuty);

  const todo: { id: string; icon: McmIconName; title: string; detail: string; to: string }[] = [];
  if (ccOn && callbacksMine > 0)
    todo.push({
      id: 'callbacks',
      icon: 'refresh',
      title: `${callbacksMine} ${callbacksMine === 1 ? 'callback is' : 'callbacks are'} waiting in your queues`,
      detail: 'Callers who asked to be called back and are keeping their place.',
      to: '/analytics/contact-centre/callbacks',
    });
  if (wfOn && wfMe && wfMe.judged && !wfMe.ok && wf.alerting.some((r) => r.user_uuid === wfMe.user_uuid))
    todo.push({
      id: 'adherence',
      icon: 'cal',
      title: `You have been out of adherence for ${Math.round(wfMe.outMin)} min`,
      detail: `Your schedule says ${wf.codes.nameOf(wfMe.code)} now.`,
      to: '/analytics/workforce/real-time',
    });
  if (phoneOn && calls.missedCalls > 0)
    todo.push({
      id: 'missed',
      icon: 'phone',
      title: `${calls.missedCalls} missed ${calls.missedCalls === 1 ? 'call' : 'calls'} today`,
      detail: 'Call the person back from your call history.',
      to: '/analytics/phone/history?tab=missed&range=today',
    });
  if (phoneOn && voicemails)
    todo.push({
      id: 'voicemail',
      icon: 'note',
      title: `${voicemails} ${voicemails === 1 ? 'voicemail' : 'voicemails'} today`,
      detail: 'Listen to them and call back.',
      to: '/analytics/phone/history?tab=voicemail&range=today',
    });

  return (
    <div className="ab-page">
      <PageHead title="My day" sub={`${firstName ? `${firstName}, here` : 'Here'} are your calls and queues today. Only you see this.`} />

      <div className="ab-ov-prods">
        <div className="ab-ov-prod ab-ov-static">
          <span className="ab-ov-ph">
            <span className="ab-pl">
              <b>My status</b>
              <small>NOW</small>
            </span>
          </span>
          <span className="ab-ov-f two">
            <span>
              <small>Phone</small>
              <b>{presence.label}</b>
            </span>
            {ccOn ? (
              <span>
                <small>Queues</small>
                <b className={tone === 'warn' ? 'warn' : tone === 'good' ? 'good' : ''}>{dutyWords}</b>
              </span>
            ) : null}
          </span>
        </div>

        {phoneOn ? (
          <div className="ab-ov-prod ab-ov-static">
            <span className="ab-ov-ph">
              <span className="ab-pl">
                <b>My calls today</b>
                <small>BUSINESS PHONE</small>
              </span>
            </span>
            <span className="ab-ov-f">
              <span>
                <small>Calls</small>
                <b>{fmtN(calls.totalCalls)}</b>
              </span>
              <span>
                <small>Missed</small>
                <b className={calls.missedCalls > 0 ? 'warn' : ''}>{fmtN(calls.missedCalls)}</b>
              </span>
              <span>
                <small>Avg handle time</small>
                <b>{calls.avgHandleSec == null ? 'No calls yet' : mmss(calls.avgHandleSec)}</b>
              </span>
            </span>
            {perBucket(calls.rows, true).length >= 2 ? (
              <div className="ab-ov-sp" aria-label="My calls by hour today">
                <Spark values={perBucket(calls.rows, true)} />
                <small>My calls by hour today</small>
              </div>
            ) : null}
          </div>
        ) : null}

        {ccOn ? (
          <div className="ab-ov-prod ab-ov-static">
            <span className="ab-ov-ph">
              <span className="ab-pl">
                <b>My queues</b>
                <small>CONTACT CENTRE</small>
              </span>
              <Link to="/analytics/contact-centre/queues-live" className="ab-ov-open">
                Open <Ic n="chev" size={12} />
              </Link>
            </span>
            <span className="ab-ov-f two">
              <span>
                <small>Waiting now</small>
                <b className={waitingMine.length > 0 ? 'warn' : ''}>{fmtN(waitingMine.length)}</b>
              </span>
              <span>
                <small>Queues you are in</small>
                <b>{fmtN(myQueues.length)}</b>
              </span>
            </span>
          </div>
        ) : null}
      </div>

      {wfOn ? (
        <div className="ab-ov-prods">
          <div className="ab-ov-prod ab-ov-static" data-product="wfm">
            <span className="ab-ov-ph">
              <span className="ab-pl">
                <b>My schedule</b>
                <small>WORKFORCE</small>
              </span>
              <Link to="/analytics/workforce/real-time" className="ab-ov-open">
                Open <Ic n="chev" size={12} />
              </Link>
            </span>
            <span className="ab-ov-f">
              <span>
                <small>My adherence</small>
                <b className={wfMe?.today == null ? '' : wfMe.today >= wf.goal ? 'good' : 'warn'}>{wfMe?.today == null ? 'Not measured' : `${Math.round(wfMe.today)}%`}</b>
              </span>
              <span>
                <small>Now</small>
                <b>{wfMe ? (wfMe.timeOff ? 'Time off' : wfMe.code ? wf.codes.nameOf(wfMe.code) : 'Not scheduled') : <SkelValue />}</b>
              </span>
              <span>
                <small>Next</small>
                <b>{wfMe?.next ? `${wfMe.next.code ? wf.codes.nameOf(wfMe.next.code) : 'Ends'} ${Math.floor(wfMe.next.at / 60).toString().padStart(2, '0')}:${String(wfMe.next.at % 60).padStart(2, '0')}` : 'Nothing more today'}</b>
              </span>
            </span>
          </div>
        </div>
      ) : null}

      <Panel title="To do" right={<Pill tone={todo.length ? 'warn' : 'good'}>{todo.length} {todo.length === 1 ? 'item' : 'items'}</Pill>}>
        {todo.length ? (
          <div className="ab-ov-att">
            {todo.map((a) => (
              <Link key={a.id} to={a.to}>
                <span className="ab-ov-attic warn">
                  <Ic n={a.icon} size={14} />
                </span>
                <span>
                  <b>{a.title}</b>
                  <small>{a.detail}</small>
                </span>
                <span className="ab-ov-go">Open</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="ab-muted">Nothing waiting for you.</p>
        )}
      </Panel>

      <div className="ab-cols2">
        <YourDashboards title="My dashboards" />
        <FavouriteReports />
      </div>
    </div>
  );
};

export default OverviewPage;
