import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import moment from 'moment';
import Timer from '@/components/timer';
import { Ic } from '@/components/mcm/icons';
import type { McmIconName } from '@/components/mcm/icons';
import { useCallStats, isMissedCall } from '@/hooks/use-call-stats';
import { useAnimatedNumber } from '@/pages/performance/use-animated-number';
import { getMonitoringMemberValue, isMonitoringCallForMember } from '@/pages/monitoring/live-call-helpers';
import FloorChart, { useLiveSamples, ZOOM_DEFAULT } from './floor-chart';
import type { ChartPoint } from './floor-chart';
import { dayKey, rangeOf, RANGE_WORD, useOpsAccess } from './range';
import type { Range } from './range';

const RANGE_LABEL: Record<Range, string> = { today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days' };

/**
 * Live floor board (sheet 3): live tiles, live chart and the queue table in
 * ONE card, separated by 1px rules. The range KPIs sit above it as cards.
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

const slTone = (sla: number | null) => (sla === null ? 'none' : sla >= 90 ? 'ok' : sla >= 75 ? 'warn' : 'bad');

const Eased = ({ value, format }: { value: number | null; format?: (n: number) => string }) => {
  const shown = useAnimatedNumber(value, 900);
  if (value === null) return <>—</>;
  return <>{format ? format(shown) : Math.round(shown)}</>;
};

/* One live figure. Opens the page behind it when you are allowed there. */
const Tile = ({
  icon,
  tone,
  label,
  foot,
  to,
  busy,
  children,
}: {
  icon: McmIconName;
  tone: 'blue' | 'amber' | 'slate' | 'green' | 'violet';
  label: string;
  foot: ReactNode;
  to?: string;
  busy?: boolean;
  children: ReactNode;
}) => {
  const navigate = useNavigate();
  const body = (
    <>
      <span className={`ops-tile-icon${busy ? ' is-busy' : ''}`} aria-hidden="true">
        <Ic n={icon} size={17} />
      </span>
      <span className="ops-tile-main">
        <span className="ops-tile-label">{label}</span>
        <span className="ops-tile-value">{children}</span>
        <span className="ops-tile-foot">{foot}</span>
      </span>
      {to ? (
        <span className="ops-tile-go" aria-hidden="true">
          <Ic n="chev" size={12} />
        </span>
      ) : null}
    </>
  );
  return to ? (
    <button type="button" className={`ops-tile tone-${tone} is-link`} onClick={() => navigate(to)}>
      {body}
    </button>
  ) : (
    <div className={`ops-tile tone-${tone}`}>{body}</div>
  );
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
  /* Home's board is the live tiles only: the volume chart now lives in
     Communication Overview, and the queues have a card of their own beside
     Top performers. Left unset the board renders whole, as it does anywhere
     else it is used. */
  tilesOnly?: boolean;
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
  tilesOnly = false,
}: Props) => {
  const navigate = useNavigate();
  /* A fixed window: the chart does not zoom. */
  const zoom = ZOOM_DEFAULT;

  /* ── floor stats ─────────────────────────────────────────────────────── */
  const inProgress = activeCalls.length;
  const waiting = queueRows.reduce((sum: number, row: any) => sum + (Number(row.waiting) || 0), 0);
  const longestStart = queueRows.reduce((oldest: number | null, row: any) => {
    const t = row.longestWaitTimestamp;
    return t && (oldest === null || t < oldest) ? t : oldest;
  }, null);

  const liveSamples = useLiveSamples(inProgress, waiting);

  /* ── the selected range, for the day chart ───────────────────────────── */
  const access = useOpsAccess();
  const [hidden, setHidden] = useState<{ a?: boolean; b?: boolean }>({});
  const current = useMemo(() => rangeOf(range), [range]);
  const now = useCallStats(current);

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
          offered: typeof row.offered === 'number' ? row.offered : null,
        };
      }),
    [queueRows, queues, onlineExtensions, activeCalls],
  );
  const legendA = range === 'today' ? inProgress : dayPoints.reduce((sum, p) => sum + p.a, 0);
  const legendB = range === 'today' ? waiting : dayPoints.reduce((sum, p) => sum + p.b, 0);

  const withSla = rows.filter((row: any) => row.sla !== null);
  const headerSla = withSla.length
    ? withSla.reduce((sum: number, row: any) => sum + row.sla, 0) / withSla.length
    : null;
  const goal = serviceGoalPercent ?? 80;
  const VISIBLE = 6;

  return (
    <>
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
                ? 'Sampled every 5 seconds · hover for detail'
                : `Calls per day · last ${RANGE_WORD[range]} · hover for detail`}
            </span>
          </div>
        </div>

        <div className="ops-legend" role="group" aria-label="Lines on the chart">
          {(
            [
              ['a', range === 'today' ? 'In progress' : 'Calls', legendA],
              ['b', range === 'today' ? 'Waiting' : 'Missed', legendB],
            ] as const
          ).map(([key, label, value]) => {
            const off = Boolean(hidden[key]);
            const other = key === 'a' ? 'b' : 'a';
            return (
              <button
                key={key}
                type="button"
                className={`${key}${off ? ' is-off' : ''}`}
                aria-pressed={!off}
                title={off ? `Show ${label.toLowerCase()} on the chart` : `Hide ${label.toLowerCase()} from the chart`}
                onClick={() =>
                  setHidden((h) => (h[key] ? { ...h, [key]: false } : h[other] ? { [other]: false, [key]: true } : { ...h, [key]: true }))
                }
              >
                <i aria-hidden="true" />
                {label}
                <b className="ops-mono">{value}</b>
              </button>
            );
          })}
        </div>
      </div>

      {/* ── live tiles ───────────────────────────────────────────────────── */}
      <div className="ops-tiles">
        <Tile
          icon="phone"
          tone="blue"
          label="Calls in progress"
          busy={inProgress > 0}
          to={access.monitoring ? '/monitoring' : undefined}
          foot={inProgress > 0 ? 'Live right now' : 'No live calls'}
        >
          <Eased value={inProgress} />
        </Tile>
        <Tile
          icon="users"
          tone={waiting > 0 ? 'amber' : 'slate'}
          label="Waiting"
          busy={waiting > 0}
          to={access.monitoring ? '/monitoring' : undefined}
          foot={waiting > 0 ? 'Callers in a queue' : 'Nobody in a queue'}
        >
          <Eased value={waiting} />
          <small>{waiting === 1 ? 'caller' : 'callers'}</small>
        </Tile>
        <Tile
          icon="clock"
          tone={longestStart ? 'amber' : 'slate'}
          label="Longest wait"
          foot={longestStart ? 'Oldest caller waiting' : 'No one waiting'}
        >
          {longestStart ? <Timer startTime={longestStart} /> : '—'}
        </Tile>
        <Tile
          icon="user"
          tone="green"
          label="Online now"
          to="/directory?view=people"
          foot={
            <span className="ops-tile-meter" title={`${onlineCount} of ${rosterCount} people online`}>
              <span style={{ width: rosterCount ? `${Math.min(100, (onlineCount / rosterCount) * 100)}%` : '0%' }} />
            </span>
          }
        >
          <Eased value={onlineCount} />
          <span className="ops-slash">/</span>
          {rosterCount}
          <small>people</small>
        </Tile>
        <Tile
          icon="vm"
          tone="violet"
          label="Voicemails"
          to={access.reports ? '/reports/voicemail' : undefined}
          foot={voicemailsToday > 0 ? 'Left today' : 'None today'}
        >
          <Eased value={voicemailsToday} />
          <small>today</small>
        </Tile>
      </div>

      {/* ── chart ────────────────────────────────────────────────────────── */}
      {tilesOnly ? null : (
      <FloorChart
        mode={range === 'today' ? 'live' : 'days'}
        points={range === 'today' ? liveSamples : dayPoints}
        aLabel={range === 'today' ? 'In progress' : 'Calls'}
        bLabel={range === 'today' ? 'Waiting' : 'Missed'}
        zoom={zoom}
        onZoom={() => undefined}
        zoomable={false}
        hidden={hidden}
      />
      )}

    </section>

      {tilesOnly ? null : (
      /* ── queues: its own card, not part of the live floor board ─────────── */
      <section className="ops-board ops-queues-card h4-span-12 h3-rise" aria-label="Queues">
      <div className="ops-queues">
        <div className="ops-queues-head">
          <div>
            <h3 className="ops-qtitle">
              <span className="ops-qicon" aria-hidden="true">
                <Ic n="users" size={15} />
              </span>
              Queues
              {rows.length ? <span className="ops-qcount">{rows.length}</span> : null}
              <span className="ops-qscope">{RANGE_LABEL[range]}</span>
            </h3>
            <p className="ops-qcaption">
              Waiting, longest and available are live · service level and abandoned cover{' '}
              {range === 'today' ? 'today' : `the last ${RANGE_WORD[range]}`}
            </p>
          </div>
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
                    {row.offered === 0 ? (
                      <span className="ops-qnone" role="cell" title="No calls reached this queue in the selected range">
                        No calls {range === 'today' ? 'today' : `in the last ${RANGE_WORD[range]}`}
                      </span>
                    ) : (
                      <>
                        <span className="ops-sl" role="cell">
                          <span className="track">
                            <span className={`fill sl-${tone}`} style={{ width: `${row.sla ?? 0}%` }} />
                          </span>
                          <span className={`ops-mono v sl-${tone}`}>
                            {row.sla === null ? '—' : `${Math.round(row.sla)}%`}
                          </span>
                        </span>
                        <span className="ops-mono" role="cell">
                          {row.abandoned === null ? '—' : row.abandoned}
                        </span>
                      </>
                    )}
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
            <span className="ops-qempty-icon" aria-hidden="true">
              <Ic n="users" size={20} />
            </span>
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
      )}
    </>
  );
};

export default LiveFloor;
