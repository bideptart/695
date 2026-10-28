import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { downloadCsv } from '@/lib/csv-download';
import { fmtN, fmtTalk, mmss } from '../kit/format';
import { EmptyState, Kpis, Panel, Pill, SkelBlock, Timer, type KpiProps } from '../kit/ui';
import {
  STATE_LABEL,
  STATE_ORDER,
  STATE_TONE,
  memberKeys,
  personNow,
  presenceFor,
  signedInSince,
  spanText,
  type StateKey,
} from '../phone/presence-model';
import { MonitorButtons, type Monitor } from './monitor-actions';
import { EMPTY_DAY, useAgentDay, type AgentDay } from './monitor-agent-day';
import { DirCell, PersonName } from './monitor-cells';
import { type LiveRow, type MonQueue, type PeopleIndex } from './monitor-model';

/* Monitoring › By agent: the live agent report. One row per person in the
   viewer's scope (the people list Calls & presence reads) with their status
   right now, the call they are on with the supervisor actions, and their
   figures for today - calls, answered, missed, outbound, talk time and
   average handle time. Above it the floor in tiles; a Cards view keeps the
   older "who is on what" cards.

   Status and the call in progress come from the socket (live); today's
   figures from the agents report, asked again every 30 seconds. The
   presence service sends no time for a status change, so an idle person's
   time is the time since they signed in, said as such. */

const PAGE = 48;

const useNow = (ms = 30_000) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
};

type SortKey = 'status' | 'name' | 'total' | 'answered' | 'missed' | 'outbound' | 'talk' | 'avg';
/* Figures read biggest first on the first click; names and status A to Z / floor order. */
const FIRST_DOWN: SortKey[] = ['total', 'answered', 'missed', 'outbound', 'talk', 'avg'];
const AWAY: StateKey[] = ['busy', 'dnd', 'away'];
const BUSY: StateKey[] = ['call', 'ringing', 'hold'];

const clockText = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const AgentsView = ({
  people,
  rows,
  queues,
  presence,
  active,
  monitor,
}: {
  people: PeopleIndex;
  rows: LiveRow[];
  queues: MonQueue[];
  presence: any[];
  active: any[];
  monitor: Monitor;
}) => {
  const nowMs = useNow();
  const day = useAgentDay(people);
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'cards' ? 'cards' : 'table';
  const setView = (v: 'table' | 'cards') => {
    const p = new URLSearchParams(params);
    if (v === 'table') p.delete('view');
    else p.set('view', v);
    setParams(p, { replace: true });
  };
  const [st, setSt] = useState<'all' | StateKey>('all');
  const [qid, setQid] = useState('all');
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [sort, setSort] = useState<{ k: SortKey; d: 1 | -1 }>({ k: 'status', d: 1 });

  const cards = useMemo(
    () =>
      people.list.map((p) => {
        const now = personNow(p.ext, presence, active);
        const row = now.call ? rows.find((r) => r.call === now.call) || null : null;
        const d: AgentDay | null = p.ext ? day.byExt.get(p.ext) || null : null;
        return { p, now, row, presence: presenceFor(presence, p.ext), day: d };
      }),
    [people.list, presence, active, rows, day.byExt],
  );
  type Card = (typeof cards)[number];

  /* The queue filter: the people the queue lists as members. */
  const inQueue = useMemo(() => {
    if (qid === 'all') return null;
    const queue = queues.find((x) => x.id === qid);
    const keys = new Set((queue?.members || []).flatMap(memberKeys));
    return (c: Card) => [c.p.uuid, c.p.ext].some((k) => k && keys.has(k));
  }, [qid, queues]);
  const scoped = inQueue ? cards.filter(inQueue) : cards;

  const counts = useMemo(() => {
    const m = new Map<StateKey, number>();
    scoped.forEach((c) => m.set(c.now.key, (m.get(c.now.key) || 0) + 1));
    return m;
  }, [scoped]);
  const needle = q.trim().toLowerCase();
  const val = (c: Card, k: SortKey): number | string => {
    const d = c.day || EMPTY_DAY;
    if (k === 'name') return c.p.name.toLowerCase();
    if (k === 'status') return STATE_ORDER.indexOf(c.now.key);
    if (k === 'total') return d.total;
    if (k === 'answered') return d.answered;
    if (k === 'missed') return d.missed;
    if (k === 'outbound') return d.outbound;
    if (k === 'talk') return d.talkSec;
    return d.avgSec ?? -1;
  };
  const shown = scoped
    .filter((c) => (st === 'all' || c.now.key === st) && (!needle || c.p.name.toLowerCase().includes(needle) || c.p.ext.includes(needle)))
    .sort((a, b) => {
      const x = val(a, sort.k);
      const y = val(b, sort.k);
      const by = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number);
      return by * sort.d || STATE_ORDER.indexOf(a.now.key) - STATE_ORDER.indexOf(b.now.key) || a.p.name.localeCompare(b.p.name);
    });
  const page = all ? shown : shown.slice(0, PAGE);
  const qName = (id: string) => queues.find((x) => x.id === id)?.name || '';

  /* The floor, over the people in the queue filter (or everyone). */
  const n = (keys: StateKey[]) => keys.reduce((s, k) => s + (counts.get(k) || 0), 0);
  const signedIn = scoped.filter((c) => c.now.key !== 'offline').length;
  const sum = (f: (d: AgentDay) => number) => scoped.reduce((s, c) => s + (c.day ? f(c.day) : 0), 0);
  const answered = sum((d) => d.answered);
  const missed = sum((d) => d.missed);
  const talk = sum((d) => d.talkSec);
  const dayValue = (v: ReactNode) => (day.pending ? 'Loading' : day.failed ? 'Not available' : v);
  const tiles: KpiProps[] = [
    {
      label: 'Signed in',
      icon: 'users',
      value: `${fmtN(signedIn)} of ${fmtN(scoped.length)}`,
      sub: `${fmtN(counts.get('offline') || 0)} signed out`,
    },
    {
      label: 'On a call',
      icon: 'headset',
      value: fmtN(n(BUSY)),
      sub: `${fmtN(counts.get('ringing') || 0)} ringing · ${fmtN(counts.get('hold') || 0)} on hold`,
    },
    { label: 'Free', icon: 'check', value: fmtN(counts.get('available') || 0), sub: 'ready to take a call' },
    {
      label: 'Busy, away or DND',
      icon: 'pause',
      value: fmtN(n(AWAY)),
      tone: n(AWAY) && n(AWAY) >= signedIn / 2 ? 'warn' : '',
      sub: `${fmtN(counts.get('busy') || 0)} busy · ${fmtN(counts.get('away') || 0)} away · ${fmtN(counts.get('dnd') || 0)} DND`,
    },
    {
      label: 'Calls today',
      icon: 'phone',
      value: dayValue(fmtN(sum((d) => d.total))),
      sub: day.failed ? "today's report did not answer" : `${fmtN(answered)} answered · ${fmtN(missed)} missed`,
      tone: !day.pending && !day.failed && missed ? 'warn' : '',
    },
    {
      label: 'Talk time today',
      icon: 'clock',
      value: dayValue(fmtTalk(talk)),
      sub: day.failed ? ' ' : `average handle ${answered ? mmss(talk / answered) : '0:00'}`,
    },
  ];

  if (people.roster.isPending && !people.list.length) return <SkelBlock rows={6} label="Loading people…" />;
  if (people.roster.isError && !people.list.length)
    return <EmptyState title="Could not load the people list">Try again in a moment.</EmptyState>;

  const detail = (c: Card): ReactNode => {
    const r = c.row;
    if (r) {
      const other = r.party.name || r.party.number || 'an unknown number';
      const queue = r.queueId ? qName(r.queueId) : '';
      return (
        <>
          {r.state === 'ringing' ? 'Ringing · ' : r.dir === 'out' ? 'Calling ' : 'With '}
          {other}
          {queue ? ` · ${queue}` : ''}
          {r.clock ? (
            <>
              {' · '}
              <Timer since={r.clock} />
            </>
          ) : null}
        </>
      );
    }
    if (c.now.key === 'call') return 'On a call the board has not listed yet';
    if (c.now.key === 'offline') return 'Signed out';
    const since = signedInSince(c.presence);
    const label = c.now.key === 'available' ? 'Free' : STATE_LABEL[c.now.key];
    return since ? `${label} · signed in ${spanText(nowMs - since)} ago` : label;
  };

  /* How long in the state, where the sources say: the call's clock, else the sign-in. */
  const forHow = (c: Card): ReactNode => {
    if (c.row?.clock) return <Timer since={c.row.clock} />;
    if (c.now.key === 'offline') return null;
    const since = signedInSince(c.presence);
    return since ? `signed in ${spanText(nowMs - since)} ago` : null;
  };

  const sorter = (k: SortKey, label: string) => (
    <button
      type="button"
      onClick={() => setSort((s) => ({ k, d: s.k === k ? (s.d === 1 ? -1 : 1) : FIRST_DOWN.includes(k) ? -1 : 1 }))}
      aria-label={`Sort by ${label}`}
    >
      {label}
      {sort.k === k ? (sort.d === 1 ? ' ↑' : ' ↓') : ''}
    </button>
  );
  const ariaSort = (k: SortKey) => (sort.k === k ? (sort.d === 1 ? 'ascending' : 'descending') : undefined);
  const fig = (c: Card, f: (d: AgentDay) => ReactNode) =>
    c.day ? f(c.day) : day.pending ? <span className="ab-skel ab-skel-v" aria-label="Loading" /> : <span className="ab-muted">0</span>;

  const exportCsv = () => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
    downloadCsv(
      `agent-live-report-${stamp}`,
      ['Agent', 'Extension', 'Status', 'Doing now', 'Calls today', 'Answered', 'Inbound', 'Missed', 'Outbound', 'Talk time (s)', 'Average handle (s)'],
      shown.map((c) => {
        const d = c.day || EMPTY_DAY;
        const r = c.row;
        const queue = r?.queueId ? qName(r.queueId) : '';
        const now = r ? `${r.dir === 'out' ? 'Calling' : 'With'} ${r.party.name || r.party.number || 'an unknown number'}${queue ? ` (${queue})` : ''}` : '';
        return [c.p.name, c.p.ext, STATE_LABEL[c.now.key], now, d.total, d.answered, d.inbound, d.missed, d.outbound, Math.round(d.talkSec), d.avgSec === null ? '' : Math.round(d.avgSec)];
      }),
    );
  };

  const filtered = st !== 'all' || qid !== 'all' || Boolean(needle);
  const idleText = (c: Card) =>
    c.now.key === 'call'
      ? 'On a call the board has not listed yet'
      : c.now.key === 'offline'
        ? 'Signed out'
        : c.now.key === 'available'
          ? 'Free'
          : STATE_LABEL[c.now.key];

  return (
    <>
      <div className="cck-block" data-testid="mon-agent-kpis">
        <Kpis items={tiles} />
      </div>
      <div className="mon-agbar">
        <div className="ab-chips" role="group" aria-label="Filter by status">
          <button type="button" className="ab-chip" aria-pressed={st === 'all'} onClick={() => setSt('all')}>
            Everyone <span className="ab-ct-n">{scoped.length}</span>
          </button>
          {STATE_ORDER.filter((k) => counts.get(k)).map((k) => (
            <button key={k} type="button" className="ab-chip" aria-pressed={st === k} onClick={() => setSt(k)}>
              {STATE_LABEL[k]} <span className="ab-ct-n">{counts.get(k)}</span>
            </button>
          ))}
        </div>
        <div className="mon-agtools">
          {queues.length ? (
            <label className="ab-fld">
              <span>Queue</span>
              <select value={qid} onChange={(e) => setQid(e.target.value)} aria-label="Show the members of a queue">
                <option value="all">Everyone</option>
                {queues.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="pr-search">
            <Ic n="search" size={13} />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or extension" aria-label="Find a person by name or extension" />
          </label>
          <div className="mon-seg" role="group" aria-label="Show as">
            <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')}>
              <Ic n="list" size={12} />
              Table
            </button>
            <button type="button" aria-pressed={view === 'cards'} onClick={() => setView('cards')}>
              <Ic n="grid" size={12} />
              Cards
            </button>
          </div>
        </div>
      </div>
      <Panel
        title={
          <>
            Agent live report{' '}
            <span className="ab-small ab-muted">{filtered ? `${fmtN(shown.length)} of ${fmtN(cards.length)}` : fmtN(cards.length)}</span>
          </>
        }
        right={
          <span className="mon-agright">
            <span className="ab-small ab-muted" data-testid="mon-agent-updated">
              {day.failed
                ? "Today's figures could not be loaded; status is live"
                : day.updatedAt
                  ? `Status live · today's figures at ${clockText(day.updatedAt)}, every 30 s`
                  : "Status live · loading today's figures"}
            </span>
            <button type="button" className="ab-btn sm" onClick={exportCsv} disabled={!shown.length} title="Download these rows as a CSV file">
              <Ic n="dl" size={12} />
              Export
            </button>
          </span>
        }
        flush={view === 'table' && page.length > 0}
      >
        {!page.length ? (
          <EmptyState title="Nobody matches" icon="users">
            {cards.length ? 'Pick another status or queue, or clear the search.' : 'People you look after appear here once they are added to the company.'}
          </EmptyState>
        ) : view === 'table' ? (
          <div className="ab-tw">
            <table className="ab-table mon-table mon-agtable" data-testid="mon-agent-report">
              <thead>
                <tr>
                  <th aria-sort={ariaSort('name')}>{sorter('name', 'Agent')}</th>
                  <th aria-sort={ariaSort('status')}>{sorter('status', 'Status')}</th>
                  <th>Doing now</th>
                  <th className="n" aria-sort={ariaSort('total')} title="Every call today, in and out">
                    {sorter('total', 'Calls')}
                  </th>
                  <th className="n" aria-sort={ariaSort('answered')} title="Calls connected today, in and out">
                    {sorter('answered', 'Answered')}
                  </th>
                  <th className="n" aria-sort={ariaSort('missed')} title="Incoming calls that rang this person today and were not answered">
                    {sorter('missed', 'Missed')}
                  </th>
                  <th className="n" aria-sort={ariaSort('outbound')} title="Calls this person made today">
                    {sorter('outbound', 'Out')}
                  </th>
                  <th className="n" aria-sort={ariaSort('talk')} title="Time talking on connected calls today">
                    {sorter('talk', 'Talk')}
                  </th>
                  <th className="n" aria-sort={ariaSort('avg')} title="Talk time per connected call today">
                    {sorter('avg', 'Avg')}
                  </th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {page.map((c) => {
                  const how = forHow(c);
                  const queue = c.row?.queueId ? qName(c.row.queueId) : '';
                  return (
                    <tr key={c.p.uuid || c.p.ext || c.p.name} data-person={c.p.ext} className={c.row ? 'mon-agon' : undefined}>
                      <td>
                        <PersonName person={c.p} ext={c.p.ext} sub={c.p.ext ? `Ext ${c.p.ext}` : 'No extension'} />
                      </td>
                      <td>
                        <span className="mon-who">
                          <Pill tone={STATE_TONE[c.now.key]} dot>
                            {STATE_LABEL[c.now.key]}
                          </Pill>
                          {how ? <small>{how}</small> : null}
                        </span>
                      </td>
                      <td className="mon-agnow">
                        {c.row ? (
                          <span className="mon-who">
                            <b>{c.row.party.name || c.row.party.number || 'Unknown number'}</b>
                            <small>
                              <DirCell dir={c.row.dir} />
                              {queue ? ` · ${queue}` : ''}
                            </small>
                          </span>
                        ) : (
                          <span className="ab-muted">{idleText(c)}</span>
                        )}
                      </td>
                      <td className="n">{fig(c, (d) => fmtN(d.total))}</td>
                      <td className="n">{fig(c, (d) => fmtN(d.answered))}</td>
                      <td className="n">{fig(c, (d) => (d.missed ? <b className="mon-agmiss">{fmtN(d.missed)}</b> : '0'))}</td>
                      <td className="n">{fig(c, (d) => fmtN(d.outbound))}</td>
                      <td className="n">{fig(c, (d) => fmtTalk(d.talkSec))}</td>
                      <td className="n">{fig(c, (d) => (d.avgSec === null ? '0:00' : mmss(d.avgSec)))}</td>
                      <td className="mon-act-td">
                        {c.row ? (
                          <MonitorButtons
                            call={c.row.call}
                            monitor={monitor}
                            who={c.p.name}
                            agentUuid={c.p.uuid}
                            caller={c.row.party.name || c.row.party.number}
                          />
                        ) : (
                          <span className="ab-muted ab-small">Not on a call</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mon-astrip" data-testid="mon-agent-cards">
            {page.map((c) => (
              <div key={c.p.uuid || c.p.ext || c.p.name} className={`mon-acard${c.row ? ' oncall' : ''}`} data-person={c.p.ext}>
                <div className="mon-ah">
                  <PersonName person={c.p} ext={c.p.ext} sub={c.p.ext ? `Ext ${c.p.ext}` : 'No extension'} />
                  <Pill tone={STATE_TONE[c.now.key]} dot>
                    {STATE_LABEL[c.now.key]}
                  </Pill>
                </div>
                <div className="mon-ad">{detail(c)}</div>
                <div className="mon-aday" aria-label="Today">
                  {fig(c, (d) => (
                    <>
                      <span>
                        <b>{fmtN(d.total)}</b> calls
                      </span>
                      <span>
                        <b>{fmtN(d.answered)}</b> answered
                      </span>
                      <span className={d.missed ? 'mon-agmiss' : undefined}>
                        <b>{fmtN(d.missed)}</b> missed
                      </span>
                      <span>
                        <b>{fmtTalk(d.talkSec)}</b> talk
                      </span>
                    </>
                  ))}
                </div>
                {c.row ? (
                  <MonitorButtons
                    call={c.row.call}
                    monitor={monitor}
                    who={c.p.name}
                    agentUuid={c.p.uuid}
                    caller={c.row.party.name || c.row.party.number}
                  />
                ) : null}
              </div>
            ))}
          </div>
        )}
        {shown.length > PAGE ? (
          <div className="mon-more">
            <button type="button" className="ab-btn sm" onClick={() => setAll((v) => !v)}>
              {all ? `Show the first ${PAGE}` : `Show all ${shown.length}`}
            </button>
          </div>
        ) : null}
      </Panel>
    </>
  );
};
