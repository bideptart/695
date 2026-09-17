import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import moment from 'moment';
import Timer from '@/components/timer';
import { useCallStats, callTalkSeconds, isMissedCall } from '@/hooks/use-call-stats';
import { useAnimatedNumber } from '@/pages/performance/use-animated-number';
import { formatSecsToClock } from '@/pages/performance/format';
import { getMonitoringMemberValue, isMonitoringCallForMember } from '@/pages/monitoring/live-call-helpers';
import { handleDate } from '@/components/custom/date-dropdown/constant';
import FloorChart, { useLiveSamples, zoomBy, zoomReadout, ZOOM_DEFAULT, ZOOM_LIMITS } from './floor-chart';
import type { ChartPoint } from './floor-chart';

/**
 * Live floor board (sheet 3): floor stats, live chart, four KPI cells and the
 * queue table in ONE card, separated by 1px rules.
 *
 * Data rules (sheet 1), all from data the page already loads:
 *  - Waiting = sum of the queue rows' waiting column; Longest wait = the
 *    longest of the rows. Queue rows are the single source.
 *  - Calls in progress = every live call, queued callers included, so the
 *    waiting line can never sit above it.
 *  - Per-queue Available = min(staffing, members online - members on a call).
 *  - Header service level = mean of the rows that have a value.
 *  - "—" where there is no value, never a made-up 0.
 */

type Range = 'today' | '7d' | '30d';

const RANGE_WORD: Record<Range, string> = { today: 'today', '7d': '7 days', '30d': '30 days' };

const rangeOf = (range: Range) =>
  handleDate(range === 'today' ? 'Today' : range === '7d' ? 'Last 7 Days' : 'Last 30 Days');

/* The same length of time, immediately before. */
const previousOf = (current: { from: string; to: string; timezone?: string }) => {
  const from = moment(current.from, 'YYYY-MM-DD');
  const to = moment(current.to, 'YYYY-MM-DD');
  const days = to.diff(from, 'days') + 1;
  return {
    ...current,
    from: from.clone().subtract(days, 'days').format('YYYY-MM-DD'),
    to: from.clone().subtract(1, 'days').format('YYYY-MM-DD'),
  };
};

const dayKey = (stamp: string, timeZone: string) => {
  const d = new Date(stamp);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  } catch {
    return moment(d).format('YYYY-MM-DD');
  }
};

const slTone = (sla: number | null) => (sla === null ? 'none' : sla >= 90 ? 'ok' : sla >= 75 ? 'warn' : 'bad');

type Delta = { text: string; tone: 'up' | 'down' | 'neutral' } | null;

const deltaOf = (cur: number | null, prev: number | null, unit: (n: number) => string, lowerIsBetter = false): Delta => {
  if (cur === null || prev === null) return { text: '—', tone: 'neutral' };
  const diff = Math.round(cur - prev);
  if (!diff) return { text: '—', tone: 'neutral' };
  const good = lowerIsBetter ? diff < 0 : diff > 0;
  return { text: `${diff > 0 ? '+' : '-'}${unit(Math.abs(diff))}`, tone: good ? 'up' : 'down' };
};

const Eased = ({ value, format }: { value: number | null; format?: (n: number) => string }) => {
  const shown = useAnimatedNumber(value, 900);
  if (value === null) return <>—</>;
  return <>{format ? format(shown) : Math.round(shown)}</>;
};

type Props = {
  range: Range;
  timeZone: string;
  activeCalls: any[];
  queues: any[];
  queueRows: any[];
  usersOnlineStatus: any[];
  onlineCount: number;
  rosterCount: number;
  voicemailsToday: number;
  serviceGoalText: string;
  serviceGoalPercent: number | null;
};

const LiveFloor = ({
  range,
  timeZone,
  activeCalls,
  queues,
  queueRows,
  usersOnlineStatus,
  onlineCount,
  rosterCount,
  voicemailsToday,
  serviceGoalText,
  serviceGoalPercent,
}: Props) => {
  const navigate = useNavigate();
  const [zoom, setZoom] = useState(ZOOM_DEFAULT);

  /* ── floor stats ─────────────────────────────────────────────────────── */
  const inProgress = activeCalls.length;
  const waiting = queueRows.reduce((sum: number, row: any) => sum + (Number(row.waiting) || 0), 0);
  const longestStart = queueRows.reduce((oldest: number | null, row: any) => {
    const t = row.longestWaitTimestamp;
    return t && (oldest === null || t < oldest) ? t : oldest;
  }, null);

  const liveSamples = useLiveSamples(inProgress, waiting);

  /* ── KPI row, for the selected range, against the range before it ─────── */
  const current = useMemo(() => rangeOf(range), [range]);
  const previous = useMemo(() => previousOf(current), [current]);
  const now = useCallStats(current);
  const before = useCallStats(previous);
  const talkMin = (rows: any[]) => rows.reduce((sum, row) => sum + callTalkSeconds(row), 0) / 60;
  const curTalk = now.isPending ? null : talkMin(now.rows);
  const prevTalk = before.isPending ? null : talkMin(before.rows);
  const curAht = now.avgHandleSec;
  const prevAht = before.avgHandleSec;

  /* ── day series for 7 / 30 days ──────────────────────────────────────── */
  const dayPoints: ChartPoint[] = useMemo(() => {
    if (range === 'today') return [];
    const start = moment(current.from, 'YYYY-MM-DD');
    const end = moment(current.to, 'YYYY-MM-DD');
    const buckets = new Map<string, { a: number; b: number }>();
    for (let d = start.clone(); d.isSameOrBefore(end, 'day'); d.add(1, 'day')) {
      buckets.set(d.format('YYYY-MM-DD'), { a: 0, b: 0 });
    }
    now.rows.forEach((row: any) => {
      const key = dayKey(row?.start_stamp, timeZone);
      const bucket = buckets.get(key);
      if (!bucket) return;
      bucket.a += 1;
      if (isMissedCall(row)) bucket.b += 1;
    });
    return [...buckets.entries()].map(([key, value]) => ({
      t: moment(key, 'YYYY-MM-DD').valueOf(),
      a: value.a,
      b: value.b,
      label: moment(key, 'YYYY-MM-DD').format('D MMM'),
    }));
  }, [range, current, now.rows, timeZone]);

  /* ── queue rows ───────────────────────────────────────────────────────── */
  const onlineExtensions = useMemo(
    () =>
      new Set(
        (usersOnlineStatus || []).filter((u: any) => u?.online).map((u: any) => String(u?.userId ?? '')),
      ),
    [usersOnlineStatus],
  );
  const rows = useMemo(
    () =>
      queueRows.map((row: any) => {
        const queue = queues.find((q: any) => q.uuid === row.uuid) || row;
        const extensions = (queue.members || [])
          .map((member: any) => String(getMonitoringMemberValue(member) ?? ''))
          .filter(Boolean);
        const online = extensions.filter((ext: string) => onlineExtensions.has(ext));
        const busy = online.filter((ext: string) =>
          activeCalls.some((call: any) => isMonitoringCallForMember(call, ext)),
        ).length;
        const staffing = Number(queue.membersCount ?? extensions.length) || 0;
        return {
          ...row,
          staffing,
          available: Math.max(0, Math.min(staffing, online.length - busy)),
          sla: typeof row.sla === 'number' ? row.sla : null,
          abandoned: typeof row.abandoned === 'number' ? row.abandoned : null,
        };
      }),
    [queueRows, queues, onlineExtensions, activeCalls],
  );
  const withSla = rows.filter((row: any) => row.sla !== null);
  const headerSla = withSla.length
    ? withSla.reduce((sum: number, row: any) => sum + row.sla, 0) / withSla.length
    : null;
  const goal = serviceGoalPercent ?? 80;
  const VISIBLE = 6;

  return (
    <section className="ops-board h4-span-12 h3-rise" aria-label="Live floor">
      {/* ── header + stats ───────────────────────────────────────────────── */}
      <div className="ops-board-top">
        <div className="ops-board-title">
          <div className="ops-board-name">
            <h2>Live floor</h2>
            <span className="ops-live">
              <i aria-hidden="true" />
              LIVE
            </span>
          </div>
          <div className="ops-board-sub">
            <span>
              {range === 'today'
                ? 'Sampled every 5 seconds · hover for detail, scroll to zoom'
                : `Calls per day · last ${RANGE_WORD[range]} · hover for detail`}
            </span>
            {range === 'today' ? (
              <span className="ops-zoom">
                <button
                  type="button"
                  aria-label="Shorter window"
                  disabled={zoom <= ZOOM_LIMITS.MIN_ZOOM}
                  onClick={() => setZoom((z) => zoomBy(z, 0.7))}
                >
                  −
                </button>
                <span className="ops-mono">{zoomReadout(zoom)}</span>
                <button
                  type="button"
                  aria-label="Longer window"
                  disabled={zoom >= ZOOM_LIMITS.MAX_ZOOM}
                  onClick={() => setZoom((z) => zoomBy(z, 1.4))}
                >
                  +
                </button>
              </span>
            ) : null}
          </div>
        </div>

        <dl className="ops-stats">
          <div>
            <dt>Calls in progress</dt>
            <dd className="is-blue">
              <Eased value={inProgress} />
            </dd>
          </div>
          <div>
            <dt>Waiting</dt>
            <dd className={waiting > 0 ? 'is-warn' : ''}>
              <Eased value={waiting} />
              <small>{waiting === 1 ? 'caller' : 'callers'}</small>
            </dd>
          </div>
          <div>
            <dt>Longest wait</dt>
            <dd>{longestStart ? <Timer startTime={longestStart} /> : '—'}</dd>
          </div>
          <div>
            <dt>Online now</dt>
            <dd>
              <Eased value={onlineCount} />
              <span className="ops-slash"> / </span>
              {rosterCount}
              <small>people</small>
            </dd>
          </div>
          <div>
            <dt>Voicemails</dt>
            <dd className="is-amber">
              <Eased value={voicemailsToday} />
              <small>today</small>
            </dd>
          </div>
        </dl>
      </div>

      {/* ── chart ────────────────────────────────────────────────────────── */}
      <FloorChart
        mode={range === 'today' ? 'live' : 'days'}
        points={range === 'today' ? liveSamples : dayPoints}
        aLabel={range === 'today' ? 'In progress' : 'Calls'}
        bLabel={range === 'today' ? 'Waiting' : 'Missed'}
        zoom={zoom}
        onZoom={setZoom}
      />

      {/* ── KPI row ──────────────────────────────────────────────────────── */}
      <dl className="ops-kpis">
        {(
          [
            {
              key: 'handled',
              label: 'Handled',
              value: now.isPending ? null : now.answeredCalls,
              unit: RANGE_WORD[range],
              format: undefined,
              delta: deltaOf(
                now.isPending ? null : now.answeredCalls,
                before.isPending ? null : before.answeredCalls,
                (n) => String(n),
              ),
            },
            {
              key: 'aht',
              label: 'Avg handle time',
              value: now.isPending ? null : curAht,
              unit: '',
              format: (n: number) => formatSecsToClock(Math.round(n)),
              delta: deltaOf(curAht, prevAht, (n) => `${n}s`, true),
            },
            {
              key: 'talk',
              label: 'Talk time',
              value: curTalk === null ? null : Math.round(curTalk),
              unit: 'min',
              format: undefined,
              delta: deltaOf(curTalk, prevTalk, (n) => `${n}m`),
            },
          ] as const
        ).map((kpi) => (
          <div key={kpi.key}>
            <dt>{kpi.label}</dt>
            <dd>
              <span className="v">
                <Eased value={kpi.value as number | null} format={kpi.format} />
                {kpi.unit && kpi.value !== null ? <small>{kpi.unit}</small> : null}
              </span>
              {kpi.delta ? <span className={`ops-delta ${kpi.delta.tone}`}>{kpi.delta.text}</span> : null}
            </dd>
          </div>
        ))}
        <div>
          <dt>Inbound / outbound</dt>
          <dd>
            <span className="v">
              {now.isPending ? (
                '—'
              ) : (
                <>
                  <Eased value={now.inboundCalls} />
                  <span className="ops-slash"> / </span>
                  <Eased value={now.outboundCalls} />
                </>
              )}
            </span>
            <span className="ops-delta neutral">—</span>
          </dd>
        </div>
      </dl>

      {/* ── queues ───────────────────────────────────────────────────────── */}
      <div className="ops-queues">
        <div className="ops-queues-head">
          <h3>Queues</h3>
          <div className="ops-queues-meta">
            <span>
              Service level{' '}
              <b className={`ops-mono ${headerSla === null ? '' : headerSla >= goal ? 'is-ok' : 'is-warn'}`}>
                {headerSla === null ? '—' : `${Math.round(headerSla)}%`}
              </b>
            </span>
            <span className="ops-dotsep" aria-hidden="true">
              ·
            </span>
            <span>Goal {serviceGoalText}</span>
            <button type="button" className="ops-link" onClick={() => navigate('/performance')}>
              Performance ›
            </button>
          </div>
        </div>

        {rows.length ? (
          <>
            <div className="ops-qtable" role="table" aria-label="Queues">
              <div className="ops-qrow is-head" role="row">
                <span role="columnheader">Queue</span>
                <span role="columnheader">Waiting</span>
                <span role="columnheader">Longest</span>
                <span role="columnheader">Available</span>
                <span role="columnheader">Service level</span>
                <span role="columnheader">Abandoned</span>
              </div>
              {rows.slice(0, VISIBLE).map((row: any) => {
                const tone = slTone(row.sla);
                return (
                  <div key={row.uuid} className="ops-qrow" role="row">
                    <span className="ops-qname" role="cell">
                      <i className={`sl-${tone}`} aria-hidden="true" />
                      <span title={row.name}>{row.name}</span>
                    </span>
                    <span className={`ops-mono${row.waiting ? ' is-warn' : ''}`} role="cell">
                      {row.waiting}
                    </span>
                    <span className="ops-mono" role="cell">
                      {row.longestWaitTimestamp ? <Timer startTime={row.longestWaitTimestamp} /> : '—'}
                    </span>
                    <span className="ops-mono" role="cell">
                      {row.available}
                      <span className="ops-slash"> / </span>
                      {row.staffing}
                    </span>
                    <span className="ops-sl" role="cell">
                      <span className="track">
                        <span className={`fill sl-${tone}`} style={{ width: `${row.sla ?? 0}%` }} />
                      </span>
                      <span className={`ops-mono v sl-${tone}`}>{row.sla === null ? '—' : `${Math.round(row.sla)}%`}</span>
                    </span>
                    <span className="ops-mono" role="cell">
                      {row.abandoned === null ? '—' : row.abandoned}
                    </span>
                  </div>
                );
              })}
            </div>
            {rows.length > VISIBLE ? (
              <button type="button" className="ops-link ops-qfoot" onClick={() => navigate('/performance')}>
                {rows.length - VISIBLE} more {rows.length - VISIBLE === 1 ? 'queue' : 'queues'} on Performance
              </button>
            ) : null}
          </>
        ) : (
          <div className="ops-qempty">
            <p className="t">No call queues yet</p>
            <p className="d">
              Waiting callers, service level and agent availability show up here once you create a queue.
            </p>
            <button type="button" className="ops-btn is-primary" onClick={() => navigate('/admin-settings/phone/queues')}>
              Create a queue
            </button>
          </div>
        )}
      </div>
    </section>
  );
};

export default LiveFloor;
