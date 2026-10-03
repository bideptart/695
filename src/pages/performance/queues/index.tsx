import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ReactNode } from 'react';
import Timer from '@/components/timer';
import { Ic } from '@/components/mcm/icons';
import type { McmIconName } from '@/components/mcm/icons';
import { useCallStats } from '@/hooks/use-call-stats';
import { useQueueSeries } from '@/hooks/use-queue-series';
import { describeTargets } from '@/lib/queue-series';
import { useAnimatedNumber } from '@/pages/performance/use-animated-number';
import InfoTip from '@/pages/performance/info-tip';
import { getAgentLiveState } from '@/pages/performance/agent-rows';
import buildQueueRows from '@/pages/performance/queue-rows';
import { getMonitoringMemberValue } from '@/pages/monitoring/live-call-helpers';
import { previousOf } from '@/pages/dashboard/home/ops/range';
import QueueChart from './qp-chart';
import type { ChartMode } from './qp-chart';
import { OfferedByQueue, OutcomeMix } from './qp-breakdown';
import { Members, QueueEvents, Standouts, useQueueEvents } from './qp-panels';
import type { MemberCounts } from './qp-panels';
import QueuesTable, { sortRows } from './qp-table';
import type { QRow, Triple } from './qp-utils';
import {
  DEFAULT_GOAL_PCT,
  DEFAULT_GOAL_SEC,
  bandOf,
  buildSamples,
  clock,
  granularityOf,
  pct,
  plural,
  samplesFromSeries,
} from './qp-utils';
import AnalyticsHeader, { rangeWordOf } from './qp-header';
import { handleDate } from '@/components/custom/date-dropdown/constant';
import './qp.css';

/**
 * Analytics > Queues, rebuilt to the "Queue performance" build spec (sheets 1-2).
 *
 * Sources, all existing endpoints and fields:
 *  - live: socket live calls and presence, queue list and callbacks ledger
 *    (through useLiveContactCentre, passed in by the Performance page);
 *  - range figures: the queue service-level series report, which the server
 *    counts in full - offered, answered, abandoned, service level and average
 *    wait per queue and per hour or day. If that report is unavailable the page
 *    falls back to the call log the hook already loads, and says so.
 * One offered / answered / abandoned triple (the sum of the queue rows) feeds
 * the KPI band, the donut, the offered bars and the table footer.
 */


const ON_CALL_STATES = ['On Call', 'Ringing', 'On Hold'];

type Props = {
  live: any;
  dropdownVal: any;
  setDropdownVal: (value: any) => void;
  onOpenQueue: (uuid: string) => void;
  onView: (key: string) => void;
};

const Eased = ({ value, format }: { value: number | null; format?: (n: number) => string }) => {
  const shown = useAnimatedNumber(value, 900);
  if (value === null) return <>—</>;
  return <>{format ? format(shown) : Math.round(shown).toLocaleString()}</>;
};

const LiveTile = ({
  icon,
  tone,
  label,
  hint,
  onClick,
  alert,
  children,
  sub,
}: {
  icon: McmIconName;
  tone: 'waiting' | 'longest' | 'online' | 'call';
  label: string;
  hint: string;
  onClick: () => void;
  alert?: boolean;
  children: ReactNode;
  sub: ReactNode;
}) => (
  <button type="button" className={`qp-tile${alert ? ' is-alert' : ''}`} onClick={onClick}>
    <span className="qp-tile-top">
      {/* The explanation hangs off the icon, not the whole tile. On the tile it
          fired from anywhere in the card, so moving the pointer across the row
          on the way to something else threw a panel up over the next tile. */}
      <InfoTip tip={hint}>
        <span className={`qp-chip ${tone} has-tip`}>
          <Ic n={icon} size={15} />
        </span>
      </InfoTip>
      <span className="qp-dot is-on" aria-hidden="true" />
    </span>
    <span className="qp-micro">{label}</span>
    <span className="qp-tile-value qp-mono">{children}</span>
    <span className="qp-tile-sub">{sub}</span>
  </button>
);

const Delta = ({ value, unit, better = 'higher' }: { value: number | null; unit: string; better?: 'higher' | 'lower' }) => {
  if (value === null || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  if (!rounded) return <span className="qp-delta flat">±0{unit}</span>;
  const good = better === 'higher' ? rounded > 0 : rounded < 0;
  return (
    <span className={`qp-delta ${good ? 'up' : 'down'}`}>
      {rounded > 0 ? '+' : '−'}
      {Math.abs(rounded)}
      {unit}
    </span>
  );
};

const QueuesPage = ({ live, dropdownVal, setDropdownVal, onOpenQueue, onView }: Props) => {
  const navigate = useNavigate();
  const {
    queues = [],
    activeQueueCalls = [],
    queueStatsByUuid = {},
    liveSlaByName = {},
    liveQueueStatsByName = {},
    cdrByQueueUuid = {},
    usersOnlineStatus = [],
    waitingCalls = [],
    callbacksWaitingCount = 0,
    callbacksByQueueUuid = {},
    callStats,
    targetsByQueueUuid = {},
    isQueuesLoading,
  } = live;

  const range = dropdownVal?.value || handleDate('Today');
  const rangeWord = rangeWordOf(dropdownVal?.date_type);
  const [mode, setMode] = useState<ChartMode>('area');

  const queueUuids = useMemo(() => queues.map((q: any) => q.uuid).filter(Boolean), [queues]);
  const targetSecondsByQueue = useMemo(() => {
    const map: Record<string, number> = {};
    Object.entries(targetsByQueueUuid as Record<string, any>).forEach(([uuid, t]) => {
      map[uuid] = t?.seconds ?? DEFAULT_GOAL_SEC;
    });
    return map;
  }, [targetsByQueueUuid]);

  const granularity = granularityOf(range.from, range.to);
  const series = useQueueSeries(range, {
    granularity: granularity.minutes >= 1440 ? 'day' : 'hour',
    queueUuids,
    enabled: queueUuids.length > 0,
    refetchMs: 15000,
  });
  const previousRange = useMemo(() => previousOf(range), [range.from, range.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const previousSeries = useQueueSeries(previousRange, {
    granularity: 'day',
    queueUuids,
    enabled: queueUuids.length > 0,
    refetchMs: 60000,
  });
  const previousCalls = useCallStats(previousRange, { targetSecondsByQueue });

  /* The report is the complete source; the call log is the fallback. */
  const useReport = Boolean(series.data);
  const reportPending = queueUuids.length > 0 && series.isPending;
  const callLogPending = Boolean(callStats?.isPending);
  const loading = isQueuesLoading || (useReport ? false : reportPending || callLogPending);

  const seriesByUuid = useMemo(() => {
    const map: Record<string, any> = {};
    (series.data?.queues || []).forEach((q: any) => {
      if (q?.queue_uuid) map[q.queue_uuid] = q;
    });
    return map;
  }, [series.data]);

  const liveRows = useMemo(
    () =>
      buildQueueRows({
        queues,
        activeQueueCalls,
        queueStatsByUuid,
        liveSlaByName,
        liveQueueStatsByName,
        cdrByQueueUuid,
      }),
    [queues, activeQueueCalls, queueStatsByUuid, liveSlaByName, liveQueueStatsByName, cdrByQueueUuid],
  );

  const rows: QRow[] = useMemo(
    () =>
      queues.map((q: any) => {
        const liveRow: any = liveRows.find((r: any) => r.uuid === q.uuid) || {};
        const cdr = cdrByQueueUuid?.[q.uuid];
        const report = seriesByUuid[q.uuid]?.totals;
        const offered = useReport ? Number(report?.offered) || 0 : cdr ? cdr.total : callLogPending ? null : 0;
        const answeredRaw = useReport ? Number(report?.answered) || 0 : cdr ? cdr.answered : callLogPending ? null : 0;
        const abandonedRaw = useReport ? Number(report?.abandoned) || 0 : cdr ? cdr.missed : callLogPending ? null : 0;
        const answered = offered === null || answeredRaw === null ? null : Math.min(answeredRaw, offered);
        const abandoned =
          offered === null || abandonedRaw === null || answered === null
            ? null
            : Math.min(abandonedRaw, Math.max(0, offered - answered));
        const sla = useReport
          ? typeof report?.service_level_percent === 'number' && (Number(report?.offered) || 0) > 0
            ? report.service_level_percent
            : null
          : cdr?.serviceLevelPct ?? null;
        return {
          uuid: q.uuid,
          name: q.name,
          members: q.membersCount || 0,
          offered,
          answered,
          abandoned,
          sentOn: offered === null || answered === null || abandoned === null ? null : Math.max(0, offered - answered - abandoned),
          avgWait: useReport
            ? typeof report?.asa_seconds === 'number' && (Number(report?.answered) || 0) > 0
              ? report.asa_seconds
              : null
            : cdr?.avgWaitSec ?? null,
          avgHandle: cdr?.avgHandleSec ?? null,
          sla,
          goalPct: q.target?.percent ?? null,
          goalSec: q.target?.seconds ?? DEFAULT_GOAL_SEC,
          waiting: liveRow.waiting || 0,
          onCall: liveRow.interacting || 0,
          longestWaitTimestamp: liveRow.longestWaitTimestamp ?? null,
        };
      }),
    [queues, liveRows, cdrByQueueUuid, seriesByUuid, useReport, callLogPending],
  );

  const triple: Triple | null = useMemo(() => {
    if (rows.some((r) => r.offered === null)) return null;
    return rows.reduce(
      (t, r) => ({
        offered: t.offered + (r.offered || 0),
        answered: t.answered + (r.answered || 0),
        abandoned: t.abandoned + (r.abandoned || 0),
        sentOn: t.sentOn + (r.sentOn || 0),
      }),
      { offered: 0, answered: 0, abandoned: 0, sentOn: 0 },
    );
  }, [rows]);
  const hasTraffic = Boolean(triple && triple.offered > 0);

  /* ── previous period, for the delta chips ─────────────────────────────── */
  const previous = useMemo(() => {
    const byUuid: Record<string, any> = {};
    (previousSeries.data?.queues || []).forEach((q: any) => {
      if (q?.queue_uuid) byUuid[q.queue_uuid] = q.totals;
    });
    const source = previousSeries.data
      ? queueUuids.map((uuid: string) => {
          const t = byUuid[uuid];
          return {
            offered: Number(t?.offered) || 0,
            answered: Number(t?.answered) || 0,
            abandoned: Number(t?.abandoned) || 0,
            sla: typeof t?.service_level_percent === 'number' && (Number(t?.offered) || 0) > 0 ? t.service_level_percent : null,
          };
        })
      : previousCalls.isPending
        ? null
        : queueUuids.map((uuid: string) => {
            const c = previousCalls.byQueueUuid?.[uuid];
            return {
              offered: c?.total || 0,
              answered: c?.answered || 0,
              abandoned: c?.missed || 0,
              sla: c?.serviceLevelPct ?? null,
            };
          });
    if (!source) return null;
    const offered = source.reduce((n: number, s: any) => n + s.offered, 0);
    const answered = source.reduce((n: number, s: any) => n + Math.min(s.answered, s.offered), 0);
    const abandoned = source.reduce((n: number, s: any) => n + s.abandoned, 0);
    const slas = source.filter((s: any) => s.sla !== null).map((s: any) => s.sla as number);
    let handleTotal = 0;
    let handleCount = 0;
    queueUuids.forEach((uuid: string) => {
      const c = previousCalls.byQueueUuid?.[uuid];
      if (c?.avgHandleSec !== null && c?.avgHandleSec !== undefined && c.answered) {
        handleTotal += c.avgHandleSec * c.answered;
        handleCount += c.answered;
      }
    });
    return {
      offered,
      answered,
      abandonRate: pct(abandoned, offered),
      sla: slas.length ? slas.reduce((a: number, b: number) => a + b, 0) / slas.length : null,
      aht: handleCount ? handleTotal / handleCount : null,
    };
  }, [previousSeries.data, previousCalls.isPending, previousCalls.byQueueUuid, queueUuids]);

  /* ── KPI band ─────────────────────────────────────────────────────────── */
  const slRows = rows.filter((r) => r.sla !== null);
  const kpiSla = slRows.length ? slRows.reduce((sum, r) => sum + (r.sla as number), 0) / slRows.length : null;
  const target = describeTargets(queues.map((q: any) => q.target));
  const goalPct = target.percent ?? DEFAULT_GOAL_PCT;
  const goalSec = target.seconds ?? DEFAULT_GOAL_SEC;
  const goalText = target.differ ? 'per-queue targets' : `${goalPct}% answered within ${goalSec}s`;
  const abandonRate = triple && hasTraffic ? pct(triple.abandoned, triple.offered) : null;
  const answeredShare = triple && hasTraffic ? pct(triple.answered, triple.offered) : null;
  let handleTotal = 0;
  let handleCount = 0;
  queueUuids.forEach((uuid: string) => {
    const c = cdrByQueueUuid?.[uuid];
    if (c?.avgHandleSec !== null && c?.avgHandleSec !== undefined && c.answered) {
      handleTotal += c.avgHandleSec * c.answered;
      handleCount += c.answered;
    }
  });
  const aht = handleCount ? handleTotal / handleCount : null;

  /* ── members, counted once each across every queue ────────────────────── */
  const memberList = useMemo(() => {
    const seen = new Map<string, any>();
    queues.forEach((q: any) =>
      (q.members || []).forEach((m: any) => {
        const key = String(m?.user_uuid || m?.uuid || m?.extension || '');
        if (key && !seen.has(key)) seen.set(key, m);
      }),
    );
    return [...seen.entries()].map(([key, m]) => {
      const extension = String(getMonitoringMemberValue(m) ?? '');
      const state = getAgentLiveState(extension, usersOnlineStatus, activeQueueCalls).status;
      return {
        key,
        name: m?.name || m?.user_detail?.name || (extension ? `ext ${extension}` : 'Member'),
        state,
        online: state !== 'Offline',
      };
    });
  }, [queues, usersOnlineStatus, activeQueueCalls]);
  const counts: MemberCounts = useMemo(() => {
    const onCall = memberList.filter((m) => ON_CALL_STATES.includes(m.state)).length;
    const available = memberList.filter((m) => m.state === 'Available').length;
    const offline = memberList.filter((m) => m.state === 'Offline').length;
    return { seats: memberList.length, onCall, available, away: memberList.length - onCall - available - offline, offline };
  }, [memberList]);
  const online = counts.onCall + counts.available + counts.away;
  const onCallPct = online ? (counts.onCall / online) * 100 : null;

  const longestRow = rows.reduce<QRow | null>(
    (old, r) =>
      r.longestWaitTimestamp !== null && (old === null || r.longestWaitTimestamp < (old.longestWaitTimestamp as number)) ? r : old,
    null,
  );
  const longestSecs = longestRow?.longestWaitTimestamp ? (Date.now() - longestRow.longestWaitTimestamp) / 1000 : 0;

  const events = useQueueEvents({
    queues,
    activeQueueCalls,
    rows,
    callbacksByQueueUuid,
    members: memberList,
  });

  /* ── chart samples ────────────────────────────────────────────────────── */
  const chart = useMemo(() => {
    const now = Date.now();
    if (useReport && series.data?.totals?.series) {
      return samplesFromSeries(series.data.totals.series as any[], range, now);
    }
    return buildSamples(callStats?.rows || [], range, targetSecondsByQueue, now);
  }, [useReport, series.data, callStats?.rows, range, targetSecondsByQueue]);
  const isToday = dropdownVal?.date_type === 'Today';
  const sampledNote =
    !useReport && callStats?.isQueueBreakdownSampled
      ? `from the latest ${(callStats?.sampledRowCount || 0).toLocaleString()} calls`
      : undefined;

  const empty = isQueuesLoading
    ? { title: 'Loading queues…', text: '' }
    : !queues.length
      ? {
          title: 'No call queues yet',
          text: 'Waiting callers, service level and volume show up here once you create a queue.',
        }
      : loading
        ? { title: 'Loading queue figures…', text: '' }
        : !hasTraffic
          ? {
              title: `No queue traffic yet ${rangeWord}`,
              text: 'Calls that reach a queue appear here as they happen - offered, answered and service level.',
            }
          : null;

  const busiestRows = useMemo(() => sortRows(rows, 'busiest').slice(0, 8), [rows]);
  const memberSeats = counts.seats;

  return (
    <div className="qp">
      <div className="qp-page">
        {/* ── header ─────────────────────────────────────────────────────── */}
        <AnalyticsHeader
          title="Queue performance"
          liveText="Live · totals refresh every 15s"
          liveHint="Waiting, longest wait and who is online update as they change; totals refresh every 15 seconds"
          scope={`${plural(queues.length, 'queue', 'queues')} · ${plural(memberSeats, 'member', 'members')}`}
          dropdownVal={dropdownVal}
          setDropdownVal={setDropdownVal}
          onBoards={() => onView('dashboards')}
        />

        {/* ── right now ─────────────────────────────────────────────────── */}
        <div className="qp-zone">
          <span>Right now</span>
        </div>
        <section className="qp-tiles" aria-label="Right now">
          <LiveTile
            icon="users"
            tone="waiting"
            label="Waiting"
            hint="Callers on hold this second, across every queue."
            onClick={() => onView('live-interactions')}
            alert={waitingCalls.length > 0}
            sub={`across ${plural(queues.length, 'queue', 'queues')}`}
          >
            <Eased value={waitingCalls.length} />
            <small>{waitingCalls.length === 1 ? 'caller' : 'callers'}</small>
          </LiveTile>
          <LiveTile
            icon="clock"
            tone="longest"
            label="Longest wait"
            hint="How long the caller at the front of the line has been holding."
            onClick={() => (longestRow ? onOpenQueue(longestRow.uuid) : onView('live-interactions'))}
            alert={Boolean(longestRow) && longestSecs > (longestRow?.goalSec ?? goalSec)}
            sub={longestRow ? `in ${longestRow.name}` : 'nobody waiting'}
          >
            {longestRow?.longestWaitTimestamp ? <Timer startTime={longestRow.longestWaitTimestamp} /> : '—'}
          </LiveTile>
          <LiveTile
            icon="user"
            tone="online"
            label="Online now"
            hint="Queue members on duty this second. Someone in several queues counts once."
            onClick={() => onView('agents')}
            sub={`${counts.onCall} on a call · ${counts.available} free`}
          >
            <Eased value={online} />
            <small>of {counts.seats}</small>
          </LiveTile>
          <LiveTile
            icon="phone"
            tone="call"
            label="On a call now"
            hint="How many of the members on duty are on a call this second."
            onClick={() => onView('agents')}
            sub={online ? `${counts.onCall} of ${online} online` : 'nobody online'}
          >
            <Eased value={onCallPct} format={(n) => `${Math.round(n)}%`} />
          </LiveTile>
        </section>

        {/* ── chart board + KPI band ─────────────────────────────────────── */}
        <section className="qp-card qp-board" aria-label="Service level and volume">
          <QueueChart
            key={`${range.from}-${range.to}`}
            samples={chart.samples}
            granularity={chart.granularity}
            isLive={isToday}
            goalText={goalText}
            mode={mode}
            onMode={setMode}
            sampledNote={sampledNote}
            empty={
              empty
                ? {
                    ...empty,
                    action: !queues.length && !isQueuesLoading ? (
                      <button
                        type="button"
                        className="qp-btn is-primary"
                        onClick={() => navigate('/admin-settings/phone/queues')}
                      >
                        Create a queue
                      </button>
                    ) : null,
                  }
                : null
            }
          />
          <dl className="qp-kpis">
            <InfoTip tip="The share of calls answered inside the target wait, averaged across queues.">
              <div>
                <dt className="qp-micro">Service level</dt>
                <dd>
                  <span className="v qp-mono">
                    <Eased value={hasTraffic ? kpiSla : null} format={(n) => `${Math.round(n)}%`} />
                  </span>
                  {hasTraffic && kpiSla !== null ? (
                    <span className={`qp-delta ${kpiSla >= goalPct ? 'up' : 'down'}`}>
                      {kpiSla >= goalPct ? 'on goal' : 'below goal'}
                    </span>
                  ) : null}
                </dd>
                <span className="qp-bar">
                  <i className={`b-${bandOf(hasTraffic ? kpiSla : null)}`} style={{ width: `${hasTraffic ? kpiSla ?? 0 : 0}%` }} />
                </span>
                <p className="qp-explain">
                  goal {goalPct}% in {goalSec}s
                  {previous?.sla !== null && previous?.sla !== undefined && hasTraffic && kpiSla !== null ? (
                    <>
                      {' · '}
                      <Delta value={kpiSla - previous.sla} unit="pt" />
                    </>
                  ) : null}
                </p>
              </div>
            </InfoTip>
            <InfoTip tip="The share of queue calls a member came on the line for.">
              <div>
                <dt className="qp-micro">Answered</dt>
                <dd>
                  <span className="v qp-mono">
                    <Eased value={hasTraffic && triple ? triple.answered : null} />
                  </span>
                  <small>calls</small>
                  {hasTraffic && triple && previous ? <Delta value={triple.answered - previous.answered} unit="" /> : null}
                </dd>
                <span className="qp-bar">
                  <i className={`b-${bandOf(answeredShare)}`} style={{ width: `${answeredShare ?? 0}%` }} />
                </span>
                <p className="qp-explain">{hasTraffic && triple ? `of ${triple.offered.toLocaleString()} offered` : '—'}</p>
              </div>
            </InfoTip>
            <InfoTip tip="The share of callers who gave up before anyone answered.">
              <div>
                <dt className="qp-micro">Abandon rate</dt>
                <dd>
                  <span className="v qp-mono">
                    <Eased value={abandonRate} format={(n) => `${Math.round(n)}%`} />
                  </span>
                  {abandonRate !== null && abandonRate > 15 ? (
                    <span className="qp-delta down">high</span>
                  ) : abandonRate !== null && previous?.abandonRate !== null && previous?.abandonRate !== undefined ? (
                    <Delta value={abandonRate - previous.abandonRate} unit="pt" better="lower" />
                  ) : null}
                </dd>
                <span className="qp-bar">
                  <i className="b-bad" style={{ width: `${abandonRate ?? 0}%` }} />
                </span>
                <p className="qp-explain">
                  {hasTraffic && triple ? `${plural(triple.abandoned, 'caller', 'callers')} hung up` : '—'}
                </p>
              </div>
            </InfoTip>
            <InfoTip tip="Time on an answered queue call, hello to hang-up. Wrap-up is not counted.">
              <div>
                <dt className="qp-micro">Avg handle time</dt>
                <dd>
                  <span className="v qp-mono">
                    <Eased value={hasTraffic ? aht : null} format={(n) => clock(n)} />
                  </span>
                  {hasTraffic && aht !== null && previous?.aht !== null && previous?.aht !== undefined ? (
                    <Delta value={aht - previous.aht} unit="s" better="lower" />
                  ) : null}
                </dd>
                <p className="qp-explain">talk time per answered call</p>
              </div>
            </InfoTip>
          </dl>
        </section>

        {/* ── breakdown ─────────────────────────────────────────────────── */}
        <div className="qp-zone">
          <span>Breakdown</span>
        </div>
        <div className="qp-breakdown">
          <OutcomeMix triple={triple} rangeWord={rangeWord} hasTraffic={hasTraffic} />
          <OfferedByQueue
            rows={busiestRows}
            totalQueues={queues.length}
            offeredTotal={triple?.offered ?? 0}
            hasTraffic={hasTraffic}
            onOpen={onOpenQueue}
          />
        </div>

        {/* ── panels ────────────────────────────────────────────────────── */}
        <div className="qp-panels">
          <Standouts
            rows={rows}
            hasTraffic={hasTraffic}
            callbacksWaiting={callbacksWaitingCount}
            onOpen={onOpenQueue}
            onCallbacks={() => onView('callbacks')}
          />
          <Members counts={counts} onAgents={() => onView('agents')} />
          <QueueEvents events={events} />
        </div>

        {/* ── queues table ──────────────────────────────────────────────── */}
        <QueuesTable
          rows={rows}
          triple={triple}
          hasTraffic={hasTraffic}
          onOpen={onOpenQueue}
          onReports={() => onView('reports')}
        />
      </div>
    </div>
  );
};

export default QueuesPage;
