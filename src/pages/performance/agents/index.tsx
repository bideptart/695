import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import Timer from '@/components/timer';
import { Ic } from '@/components/mcm/icons';
import type { McmIconName } from '@/components/mcm/icons';
import { useAnimatedNumber } from '@/pages/performance/use-animated-number';
import buildAgentRows from '@/pages/performance/agent-rows';
import type { LiveAgentRow } from '@/pages/performance/agent-rows';
import { DutyCell, TodayCell } from '@/pages/performance/agents-tab';
import { useAgentDayToday } from '@/hooks/use-agent-day';
import AnalyticsHeader, { Zone, rangeWordOf } from '../queues/qp-header';
import { clock, plural } from '../queues/qp-utils';
import '../queues/qp.css';
import './agents.css';
import InfoTip from '@/pages/performance/info-tip';

/**
 * Analytics > Agents, in the same design as Queue performance: live tiles that
 * filter the table, a status donut, calls-by-agent bars, a KPI band, standouts
 * and one sortable, searchable table. Every figure is the data this view
 * already had (agent report, presence, live calls, duty and day summaries).
 */

type StateKey = 'all' | 'online' | 'call' | 'available' | 'away';

const ON_CALL = ['On Call', 'Ringing', 'On Hold'];
const AWAY = ['Busy', 'Do Not Disturb'];

const stateOf = (row: LiveAgentRow): Exclude<StateKey, 'all' | 'online'> | 'offline' =>
  ON_CALL.includes(row.status) ? 'call' : row.status === 'Available' ? 'available' : AWAY.includes(row.status) ? 'away' : 'offline';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || '—';

const Eased = ({ value, format }: { value: number | null; format?: (n: number) => string }) => {
  const shown = useAnimatedNumber(value, 900);
  if (value === null) return <>—</>;
  return <>{format ? format(shown) : Math.round(shown).toLocaleString()}</>;
};

const minutesText = (minutes: number) => {
  const m = Math.round(minutes);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
};

const Tile = ({
  icon,
  tone,
  label,
  hint,
  selected,
  onClick,
  children,
  sub,
}: {
  icon: McmIconName;
  tone: 'waiting' | 'longest' | 'online' | 'call';
  label: string;
  hint: string;
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
  sub: ReactNode;
}) => (
  <button
    type="button"
    className={`qp-tile${selected ? ' is-selected' : ''}`}
    onClick={onClick}
    aria-pressed={selected}
  >
    <span className="qp-tile-top">
      {/* On the icon, not the whole tile - see the note in queues/index.tsx. */}
      <InfoTip tip={`${hint} Click to ${selected ? 'show everyone' : 'show only these people'} in the table.`}>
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

const C = 2 * Math.PI * 52;

type Props = {
  agentRows: any[];
  usersOnlineStatus: any[];
  activeQueueCalls: any[];
  queues: any[];
  isLoading: boolean;
  dropdownVal: any;
  setDropdownVal: (value: any) => void;
  onView: (key: string) => void;
};

type Sort = 'status' | 'handled' | 'state';

const STATUS_ORDER: Record<string, number> = { call: 0, available: 1, away: 2, offline: 3 };

const AgentsPage = ({
  agentRows,
  usersOnlineStatus,
  activeQueueCalls,
  queues,
  isLoading,
  dropdownVal,
  setDropdownVal,
  onView,
}: Props) => {
  const rows = useMemo(
    () => buildAgentRows({ agentRows, queues, usersOnlineStatus, activeQueueCalls }),
    [agentRows, queues, usersOnlineStatus, activeQueueCalls],
  );
  const today = useAgentDayToday();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const [filter, setFilter] = useState<StateKey>('all');
  const [sort, setSort] = useState<Sort>('status');
  const [search, setSearch] = useState('');
  const rangeWord = rangeWordOf(dropdownVal?.date_type);

  /* ── counts ───────────────────────────────────────────────────────────── */
  const counts = useMemo(() => {
    const c = { call: 0, available: 0, away: 0, offline: 0 };
    rows.forEach((r) => {
      c[stateOf(r)] += 1;
    });
    return c;
  }, [rows]);
  const online = counts.call + counts.available + counts.away;
  const onQueues = rows.filter((r) => r.queuesCount > 0).length;

  const handled = rows.reduce((n, r) => n + r.handledToday, 0);
  const incoming = rows.reduce((n, r) => n + r.incomingCalls, 0);
  const outgoing = rows.reduce((n, r) => n + r.outgoingCalls, 0);
  const talkMinutes = rows.reduce((n, r) => n + r.timeOnCallsMinutes, 0);
  const ahtRows = rows.filter((r) => r.aht !== null && r.handledToday > 0);
  const ahtCalls = ahtRows.reduce((n, r) => n + r.handledToday, 0);
  /* stats carry talk minutes; the table's AHT column is minutes per call too */
  const avgHandleSec = ahtCalls ? (ahtRows.reduce((n, r) => n + (r.aht as number) * r.handledToday, 0) / ahtCalls) * 60 : null;
  const inTotal = incoming + outgoing;
  const hasActivity = handled > 0 || inTotal > 0;

  /* ── standouts ────────────────────────────────────────────────────────── */
  const top = rows.reduce<LiveAgentRow | null>((best, r) => (r.handledToday > (best?.handledToday ?? 0) ? r : best), null);
  const longestInState = rows
    .filter((r) => r.callStart)
    .reduce<LiveAgentRow | null>((old, r) => (old === null || (r.callStart as number) < (old.callStart as number) ? r : old), null);
  const idle = rows.filter((r) => stateOf(r) !== 'offline' && r.handledToday === 0);
  const noQueue = rows.filter((r) => r.queuesCount === 0);

  /* ── calls by agent (top 8 by handled) ────────────────────────────────── */
  const busiest = useMemo(
    () =>
      [...rows]
        .filter((r) => r.incomingCalls + r.outgoingCalls > 0)
        .sort((a, b) => b.incomingCalls + b.outgoingCalls - (a.incomingCalls + a.outgoingCalls))
        .slice(0, 8),
    [rows],
  );
  const busiestMax = Math.max(1, ...busiest.map((r) => r.incomingCalls + r.outgoingCalls));

  /* ── table ────────────────────────────────────────────────────────────── */
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = rows.filter((r) => {
      const s = stateOf(r);
      if (filter === 'online' && s === 'offline') return false;
      if ((filter === 'call' || filter === 'available' || filter === 'away') && s !== filter) return false;
      if (term && !`${r.name} ${r.extension || ''}`.toLowerCase().includes(term)) return false;
      return true;
    });
    return list.sort((a, b) => {
      if (sort === 'handled') return b.handledToday - a.handledToday || a.name.localeCompare(b.name);
      if (sort === 'state') return (a.callStart || Infinity) - (b.callStart || Infinity) || a.name.localeCompare(b.name);
      return STATUS_ORDER[stateOf(a)] - STATUS_ORDER[stateOf(b)] || b.handledToday - a.handledToday || a.name.localeCompare(b.name);
    });
  }, [rows, filter, search, sort]);

  const toggle = (key: StateKey) => setFilter((f) => (f === key ? 'all' : key));
  const donutParts = [
    { key: 'call', label: 'On a call', value: counts.call, hint: 'On a call, ringing or holding a caller' },
    { key: 'available', label: 'Available', value: counts.available, hint: 'Console open and free to take a call' },
    { key: 'away', label: 'Busy or do not disturb', value: counts.away, hint: 'Console open but not taking calls' },
    { key: 'offline', label: 'Offline', value: counts.offline, hint: 'Console closed right now' },
  ];
  let offset = 0;
  const segments = rows.length
    ? donutParts
        .filter((p) => p.value > 0)
        .map((p) => {
          const length = (p.value / rows.length) * C;
          const seg = { ...p, dash: Math.max(0, length - 2), offset };
          offset += length;
          return seg;
        })
    : [];

  const filterLabel: Record<StateKey, string> = {
    all: 'everyone',
    online: 'people online',
    call: 'people on a call',
    available: 'people available',
    away: 'people busy or on do not disturb',
  };

  return (
    <div className="qp qa">
      <div className="qp-page">
        <AnalyticsHeader
          title="Agent performance"
          liveText="Live · status updates as it changes"
          liveHint="Status follows whether someone has the console open right now, not whether they are signed in. Totals for the range refresh every 30 seconds."
          scope={`${plural(rows.length, 'person', 'people')} · ${onQueues} on a queue`}
          dropdownVal={dropdownVal}
          setDropdownVal={setDropdownVal}
          onBoards={() => onView('dashboards')}
        />

        <Zone>Right now</Zone>
        <section className="qp-tiles" aria-label="Right now">
          <Tile
            icon="user"
            tone="online"
            label="Online now"
            hint="People with the console open right now. Closing the tab turns someone offline."
            selected={filter === 'online'}
            onClick={() => toggle('online')}
            sub={`console open · of ${plural(rows.length, 'person', 'people')}`}
          >
            <Eased value={online} />
            <small>of {rows.length}</small>
          </Tile>
          <Tile
            icon="phone"
            tone="call"
            label="On a call"
            hint="People on a call, ringing or holding a caller this second."
            selected={filter === 'call'}
            onClick={() => toggle('call')}
            sub={online ? `${Math.round((counts.call / online) * 100)}% of people online` : 'nobody online'}
          >
            <Eased value={counts.call} />
          </Tile>
          <Tile
            icon="check"
            tone="online"
            label="Available"
            hint="Online and free to take a call."
            selected={filter === 'available'}
            onClick={() => toggle('available')}
            sub="free to take a call"
          >
            <Eased value={counts.available} />
          </Tile>
          <Tile
            icon="moon"
            tone="longest"
            label="Busy or away"
            hint="Online but set to Busy or Do Not Disturb."
            selected={filter === 'away'}
            onClick={() => toggle('away')}
            sub="online, not taking calls"
          >
            <Eased value={counts.away} />
          </Tile>
        </section>

        <section className="qp-card qp-board" aria-label={`Activity ${rangeWord}`}>
          <div className="qp-chart-head">
            <div className="qp-chart-title">
              <h2>Activity {rangeWord}</h2>
              <div className="qp-chart-sub">
                <span>Calls handled, handle time and talk time for everyone, from the agent report</span>
              </div>
            </div>
          </div>
          <dl className="qp-kpis qa-kpis">
            <InfoTip tip="Calls these people answered in this range. Calls they placed are counted separately.">
              <div>
                <dt className="qp-micro">Handled</dt>
                <dd>
                  <span className="v qp-mono">
                    <Eased value={isLoading ? null : handled} />
                  </span>
                  <small>calls</small>
                </dd>
                <p className="qp-explain">
                  {top && top.handledToday > 0 ? `most by ${top.name} (${top.handledToday})` : `no calls handled ${rangeWord}`}
                </p>
              </div>
            </InfoTip>
            <InfoTip tip="Time on an answered call, hello to hang-up. Wrap-up is not counted.">
              <div>
                <dt className="qp-micro">Avg handle time</dt>
                <dd>
                  <span className="v qp-mono">
                    <Eased value={isLoading ? null : avgHandleSec} format={(n) => clock(n)} />
                  </span>
                </dd>
                <p className="qp-explain">talk time per answered call</p>
              </div>
            </InfoTip>
            <InfoTip tip="Every agent's talk time in this range, added together.">
              <div>
                <dt className="qp-micro">Talk time</dt>
                <dd>
                  <span className="v qp-mono">
                    <Eased value={isLoading ? null : talkMinutes} format={(n) => minutesText(n)} />
                  </span>
                </dd>
                <p className="qp-explain">combined, all agents</p>
              </div>
            </InfoTip>
            <InfoTip tip="Calls these people took, and calls they placed, in this range.">
              <div>
                <dt className="qp-micro">Incoming / outgoing</dt>
                <dd>
                  <span className="v qp-mono">
                    <Eased value={isLoading ? null : incoming} />
                    <span className="qa-slash">/</span>
                    <Eased value={isLoading ? null : outgoing} />
                  </span>
                </dd>
                <span className="qa-inout" aria-hidden="true">
                  <i className="in" style={{ width: inTotal ? `${(incoming / inTotal) * 100}%` : '0%' }} />
                  <i className="out" style={{ width: inTotal ? `${(outgoing / inTotal) * 100}%` : '0%' }} />
                </span>
                <p className="qp-explain">
                  {inTotal ? `${Math.round((incoming / inTotal) * 100)}% incoming · ${Math.round((outgoing / inTotal) * 100)}% outgoing` : '—'}
                </p>
              </div>
            </InfoTip>
          </dl>
        </section>

        <Zone>Breakdown</Zone>
        <div className="qp-breakdown">
          <section className="qp-card qp-mix" aria-label="Status now">
            <div className="qp-card-head">
              <div>
                <h3>Status now</h3>
                <p>Everyone on the roster, by what they are doing this second</p>
              </div>
            </div>
            <div className="qp-mix-body">
              <InfoTip tip={rows.length ? `${online} of ${rows.length} people on the roster are on duty this second.` : 'Nobody on the roster yet.'}>
              <div className="qp-donut">
                <svg viewBox="0 0 132 132" width="132" height="132" aria-hidden="true">
                  <g transform="rotate(-90 66 66)">
                    <circle cx="66" cy="66" r="52" className="track" />
                    {segments.map((s) => (
                      <circle
                        key={s.key}
                        cx="66"
                        cy="66"
                        r="52"
                        className={`seg qa-${s.key}`}
                        strokeDasharray={`${s.dash} ${C - s.dash}`}
                        strokeDashoffset={-s.offset}
                      />
                    ))}
                  </g>
                </svg>
                <div className="qp-donut-center">
                  <b className="qp-mono">{rows.length ? `${Math.round((online / rows.length) * 100)}%` : '—'}</b>
                  <span>Online</span>
                </div>
              </div>
              </InfoTip>
              <ul className="qp-mix-legend">
                {donutParts.map((p) => (
                  <InfoTip key={p.key} tip={p.hint}>
                  <li>
                    <i className={`qa-${p.key}`} aria-hidden="true" />
                    <span className="l">{p.label}</span>
                    <b className="qp-mono">{p.value}</b>
                    <span className="qp-mono p">{rows.length ? `${Math.round((p.value / rows.length) * 100)}%` : '—'}</span>
                  </li>
                  </InfoTip>
                ))}
              </ul>
            </div>
          </section>

          <section className="qp-card qp-offered" aria-label="Calls by agent">
            <div className="qp-card-head">
              <div>
                <h3>Calls by agent</h3>
                <p>
                  {busiest.length
                    ? `Busiest ${plural(busiest.length, 'person', 'people')} ${rangeWord} · incoming and outgoing`
                    : `No calls ${rangeWord} yet`}
                </p>
              </div>
            </div>
            {busiest.length ? (
              <ul className="qp-offered-list">
                {busiest.map((r) => {
                  const total = r.incomingCalls + r.outgoingCalls;
                  return (
                    <li key={r.uuid || r.extension}>
                      <button type="button" onClick={() => setSearch(r.name)} aria-label={`Show ${r.name} in the table`}>
                        <span className="top">
                          <span className="n">{r.name}</span>
                          <b className="qp-mono">{total}</b>
                          <span className="qp-mono s">{inTotal ? `${Math.round((total / inTotal) * 100)}%` : '—'}</span>
                        </span>
                        <span className="bar" aria-label={`${r.incomingCalls} incoming, ${r.outgoingCalls} outgoing`}>
                          <i className="qa-in" style={{ width: `${(r.incomingCalls / busiestMax) * 100}%` }} />
                          <i className="qa-out" style={{ width: `${(r.outgoingCalls / busiestMax) * 100}%` }} />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="qp-muted">Calls people make and take show up here, busiest first.</p>
            )}
            <div className="qp-offered-foot">
              <span>
                <i className="qa-in" /> Incoming
              </span>
              <span>
                <i className="qa-out" /> Outgoing
              </span>
              <span>
                <i className="rest" /> Rest of the busiest person&apos;s volume
              </span>
            </div>
          </section>
        </div>

        <div className="qp-panels">
          <section className="qp-card qp-panel" aria-label="Standouts">
            <div className="qp-card-head">
              <h3>Standouts</h3>
              {idle.length ? (
                <InfoTip tip="On duty now, with nothing handled in this range.">
                  <span className="qp-badge warn">{plural(idle.length, 'person', 'people')} idle</span>
                </InfoTip>
              ) : hasActivity ? (
                <span className="qp-badge ok">Everyone online is active</span>
              ) : null}
            </div>
            <ul className="qp-standouts">
              <li>
                <InfoTip tip="Whoever answered the most calls in this range. Click to filter the table.">
                <button type="button" onClick={() => top && top.handledToday > 0 && setSearch(top.name)} aria-disabled={!(top && top.handledToday > 0)}>
                  <span className="main">
                    <span className="k">Top performer</span>
                    <span className="v">{top && top.handledToday > 0 ? top.name : 'No calls handled yet'}</span>
                  </span>
                  <span className="qp-mono m ok">{top && top.handledToday > 0 ? `${top.handledToday} handled` : '—'}</span>
                </button>
              </InfoTip>
              </li>
              <li>
                <InfoTip tip="The call running longest right now. Click to filter the table to that person.">
                <button type="button" onClick={() => longestInState && setSearch(longestInState.name)} aria-disabled={!longestInState}>
                  <span className="main">
                    <span className="k">Longest on a call</span>
                    <span className="v">{longestInState ? longestInState.name : 'Nobody on a call'}</span>
                  </span>
                  <span className="qp-mono m warn">
                    {longestInState?.callStart ? <Timer startTime={longestInState.callStart} /> : '—'}
                  </span>
                </button>
              </InfoTip>
              </li>
              <li>
                <InfoTip tip="On duty now, nothing handled in this range. Click to filter the table.">
                <button type="button" onClick={() => toggle('online')}>
                  <span className="main">
                    <span className="k">Online, nothing handled</span>
                    <span className="v">{idle.length ? idle.slice(0, 2).map((r) => r.name).join(', ') + (idle.length > 2 ? ` +${idle.length - 2}` : '') : 'Nobody'}</span>
                  </span>
                  <span className={`qp-mono m ${idle.length ? 'warn' : ''}`}>{idle.length}</span>
                </button>
              </InfoTip>
              </li>
              <li>
                <InfoTip tip="On no queue at all, so no queue call can reach them. Click to open Queues.">
                <button type="button" onClick={() => onView('queues-activity')}>
                  <span className="main">
                    <span className="k">Not on any queue</span>
                    <span className="v">{noQueue.length ? 'Add them to a queue to route calls' : 'Everyone is on a queue'}</span>
                  </span>
                  <span className={`qp-mono m ${noQueue.length ? 'warn' : 'ok'}`}>{noQueue.length}</span>
                </button>
              </InfoTip>
              </li>
            </ul>
          </section>
        </div>

        <section className="qp-card qp-table-card" aria-label="Agents">
          <div className="qp-table-head">
            <div>
              <h3>Agents</h3>
              <p>
                Showing {plural(visible.length, 'person', 'people')} · {filterLabel[filter]}
                {filter !== 'all' ? (
                  <>
                    {' · '}
                    <button type="button" className="qp-link" onClick={() => setFilter('all')}>
                      Show everyone
                    </button>
                  </>
                ) : null}
              </p>
            </div>
            <div className="qa-tools">
              <label className="qa-search">
                <Ic n="search" size={14} />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name or extension"
                  aria-label="Search agents"
                />
                {search ? (
                  <button type="button" aria-label="Clear search" onClick={() => setSearch('')}>
                    <Ic n="x" size={12} />
                  </button>
                ) : null}
              </label>
              <div className="qp-sorts" role="tablist" aria-label="Sort agents">
                {(
                  [
                    ['status', 'Status'],
                    ['handled', 'Most handled'],
                    ['state', 'Longest on a call'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={sort === key}
                    className={sort === key ? 'is-on' : ''}
                    onClick={() => setSort(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {isLoading && !rows.length ? (
            <p className="qp-muted qp-table-empty">Loading people…</p>
          ) : visible.length ? (
            <div className="qa-scroll">
              <div className="qp-table qa-table" role="table" aria-label="Agents">
                <div className="qp-tr is-head" role="row">
                  <span role="columnheader">Agent</span>
                  <InfoTip tip="What this person is doing now: idle, ringing, on a call or on hold."><span role="columnheader">
                    Status
                  </span></InfoTip>
                  <InfoTip tip="How long the call in progress has been running."><span role="columnheader" className="num">
                    On call
                  </span></InfoTip>
                  <InfoTip tip="On duty, on a break or off duty. Click a chip to change it."><span role="columnheader">
                    Duty
                  </span></InfoTip>
                  <InfoTip tip={`Time on duty, on calls and on breaks so far today, counted in ${today.timeZone}.`}><span role="columnheader">
                    Today so far
                  </span></InfoTip>
                  <InfoTip tip="Calls this person answered in this range."><span role="columnheader" className="num">
                    Handled
                  </span></InfoTip>
                  <InfoTip tip="Time on an answered call. Wrap-up is not counted."><span role="columnheader" className="num">
                    AHT
                  </span></InfoTip>
                  <InfoTip tip="The queues this person belongs to, so the calls that can reach them."><span role="columnheader" className="num">
                    Queues
                  </span></InfoTip>
                </div>
                {visible.map((r) => {
                  const s = stateOf(r);
                  const id = String(r.uuid || r.user_uuid || '');
                  return (
                    <div key={id || r.extension} className="qp-tr" role="row">
                      <span className="qa-agent" role="cell">
                        <span className={`qa-avatar s-${s}`} aria-hidden="true">
                          {initials(r.name)}
                        </span>
                        <span className="main">
                          <span className="n">{r.name}</span>
                          <span className="d qp-mono">ext {r.extension || '—'}</span>
                        </span>
                      </span>
                      <span className="qa-status" role="cell">
                        <span className={`qa-pill s-${s}`}>{r.status}</span>
                        {r.isOnCall && (r.queueOrCampaign !== '--' || r.callerId !== '--') ? (
                          <span className="d">
                            {r.queueOrCampaign !== '--' ? r.queueOrCampaign : ''}
                            {r.queueOrCampaign !== '--' && r.callerId !== '--' ? ' · ' : ''}
                            {r.callerId !== '--' ? r.callerId : ''}
                          </span>
                        ) : null}
                      </span>
                      <span className="qp-mono num" role="cell">
                        {r.callStart ? <Timer startTime={r.callStart} /> : '—'}
                      </span>
                      <span role="cell" className="qa-duty">
                        <DutyCell userUuid={id} now={now} />
                      </span>
                      <span role="cell" className="qa-today">
                        <TodayCell row={today.byUser[id]} />
                      </span>
                      <span className="qp-mono num strong" role="cell">
                        {r.handledToday}
                      </span>
                      <span className="qp-mono num" role="cell">
                        {r.aht === null ? '—' : clock(r.aht * 60)}
                      </span>
                      <span className={`qp-mono num${r.queuesCount === 0 ? ' is-warn' : ''}`} role="cell">
                        {r.queuesCount}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="qp-muted qp-table-empty">
              {rows.length ? `Nobody matches ${search ? `"${search}"` : 'this filter'}.` : 'Nobody on the roster yet.'}
            </p>
          )}
          <div className="qp-table-foot">
            <span className="qp-mono totals">
              {online} online · {counts.call} on a call · {counts.available} available · {counts.offline} offline
            </span>
            <span className="qp-mono totals">
              {handled.toLocaleString()} handled · {incoming.toLocaleString()} in · {outgoing.toLocaleString()} out
            </span>
          </div>
        </section>
      </div>
    </div>
  );
};

export default AgentsPage;
