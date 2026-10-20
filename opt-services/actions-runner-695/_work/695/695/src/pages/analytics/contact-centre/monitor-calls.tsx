import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { isMonitoringCallForForwardValue } from '@/pages/monitoring/live-call-helpers';
import { useAnalyticsAccess } from '../access';
import { EmptyState, Panel, Pill } from '../kit/ui';
import { usePhoneDepartments } from '../phone/live-sources';
import { groupsFrom, isMemberOf } from '../phone/presence-model';
import { MonitorButtons, type Monitor } from './monitor-actions';
import { CallerCell, DirCell, DurationCell, PersonName, RecFlag, RouteCell, StateCell, WaitCell } from './monitor-cells';
import { personPath } from './monitor-links';
import {
  DIR_TEXT,
  STATE_TEXT,
  STATE_TONE,
  isQueueLive,
  startedAt,
  type LiveRow,
  type LiveState,
  type MonQueue,
  type PeopleIndex,
} from './monitor-model';

/* Monitoring › All calls: every call in progress in the viewer's scope, with
   filters, and a side panel per call with its route so far and the actions. */

const LIVE_HEAD = ['Caller', 'Direction', 'Route path', 'Agent', 'State', 'Duration', 'Wait', 'Actions'];

export const LiveTable = ({
  rows,
  monitor,
  openId,
  onOpen,
  lateAfter,
  testId = 'mon-live-table',
}: {
  rows: LiveRow[];
  monitor: Monitor;
  openId?: string | null;
  onOpen: (r: LiveRow) => void;
  lateAfter: (r: LiveRow) => number | null;
  testId?: string;
}) => (
  <div className="ab-tw">
    <table className="ab-table mon-table" data-testid={testId}>
      <thead>
        <tr>
          {LIVE_HEAD.map((h) => (
            <th key={h} className={h === 'Duration' || h === 'Wait' ? 'n' : undefined}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const who = r.agent.person?.name || r.agent.name || (r.agent.ext ? `Ext ${r.agent.ext}` : '');
          return (
            <tr
              key={r.id}
              data-call={r.id}
              className={`mon-row${openId === r.id ? ' on' : ''}`}
              tabIndex={0}
              aria-label={`${STATE_TEXT[r.state]} call, ${r.party.name || r.party.number || 'unknown caller'}: open its route so far`}
              onClick={(e) => {
                if ((e.target as HTMLElement).closest('a,button')) return;
                onOpen(r);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(r);
              }}
            >
              <td>
                <CallerCell p={r.party} />
              </td>
              <td>
                <DirCell dir={r.dir} />
              </td>
              <td className="mon-route-td">
                <RouteCell route={r.route} />
              </td>
              <td>
                {r.state === 'waiting' ? (
                  <span className="ab-muted">Waiting for an agent</span>
                ) : who ? (
                  <PersonName person={r.agent.person} name={r.agent.name} ext={r.agent.ext} />
                ) : (
                  <span className="ab-muted">No agent yet</span>
                )}
              </td>
              <td>
                <StateCell r={r} />
              </td>
              <td className="n">
                <DurationCell r={r} lateAfter={lateAfter(r)} />
              </td>
              <td className="n">
                <WaitCell r={r} />
              </td>
              <td className="mon-act-td">
                <MonitorButtons
                  call={r.call}
                  monitor={monitor}
                  who={who}
                  agentUuid={r.agent.person?.uuid}
                  caller={r.party.name || r.party.number}
                />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);

/* ---------- the side panel ---------------------------------------------- */

const Kv = ({ k, children }: { k: string; children: ReactNode }) => (
  <div className="ab-cd-kv">
    <dt>{k}</dt>
    <dd>{children}</dd>
  </div>
);

const clock = (ms: number | null) =>
  ms ? new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';

/**
 * One call in progress: who, the route so far, the legs the board knows, and
 * listen / whisper / barge. When the call ends the panel says so and leads to
 * the call's details under Calls & numbers (by its SIP call id).
 */
export const LiveCallPanel = ({
  row,
  ended,
  monitor,
  onClose,
}: {
  row: LiveRow;
  ended: boolean;
  monitor: Monitor;
  onClose: () => void;
}) => {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const c = row.call;
  const who = row.agent.person?.name || row.agent.name || (row.agent.ext ? `Ext ${row.agent.ext}` : '');
  const sip = String(c?.sip_call_id || c?.sipCallId || '').trim();
  const title = row.dir === 'out' ? 'Outgoing call' : row.dir === 'internal' ? 'Internal call' : 'Incoming call';
  const start = startedAt(c) ?? row.clock;
  const members: any[] = Array.isArray(c?.conference_members)
    ? c.conference_members
    : Array.isArray(c?.conferenceData?.conference_members)
      ? c.conferenceData.conference_members
      : [];
  const did = String(c?.did_number || '').trim();

  return (
    <>
      <div className="ab-cd-back" onClick={onClose} aria-hidden="true" />
      <aside className="ab-cd" role="dialog" aria-modal="true" aria-labelledby="mon-lp-title" data-testid="mon-live-panel">
        <header className="ab-cd-h">
          <div className="ab-cd-ht">
            <h2 id="mon-lp-title">
              {title}{' '}
              {ended ? <Pill tone="mute">Ended</Pill> : <Pill tone="live" dot>In progress</Pill>}
            </h2>
            <small>
              {start ? `Started ${clock(start)} today · ` : ''}from the live call board
            </small>
          </div>
          <button ref={closeRef} type="button" className="ab-btn sm" onClick={onClose} aria-label="Close the call panel">
            <Ic n="x" size={13} />
          </button>
        </header>
        <div className="ab-cd-b">
          {ended ? (
            <div className="mon-note" data-testid="mon-live-ended">
              <Ic n="check" size={14} />
              <span>
                This call has ended.{' '}
                {sip ? (
                  <>
                    Its legs, recording and recap are in{' '}
                    <Link to={`/analytics/phone/calls?tab=calls&call=${encodeURIComponent(sip)}`}>the call's details</Link> once the
                    call record is written, a few seconds after the end.
                  </>
                ) : (
                  'It appears under Calls & numbers once the call record is written.'
                )}
              </span>
            </div>
          ) : null}
          <dl className="ab-cd-grid">
            <Kv k="Caller">
              <CallerCell p={row.party} />
            </Kv>
            <Kv k="Direction">{DIR_TEXT[row.dir]}</Kv>
            <Kv k="Agent">
              {row.state === 'waiting' ? (
                <span className="ab-muted">Waiting for an agent</span>
              ) : who ? (
                <PersonName person={row.agent.person} name={row.agent.name} ext={row.agent.ext} />
              ) : (
                <span className="ab-muted">No agent yet</span>
              )}
            </Kv>
            <Kv k="State">
              <span className="mon-state">
                <Pill tone={ended ? 'mute' : STATE_TONE[row.state]} dot={!ended}>
                  {ended ? 'Ended' : STATE_TEXT[row.state]}
                </Pill>
                {row.rec && !ended ? <RecFlag /> : null}
              </span>
            </Kv>
            <Kv k="Duration">{ended ? <span className="ab-muted">Ended</span> : <DurationCell r={row} />}</Kv>
            <Kv k="Wait">{ended ? <span className="ab-muted">Ended</span> : <WaitCell r={row} />}</Kv>
          </dl>
          <section className="ab-cd-sec" aria-labelledby="mon-lp-route">
            <h3 id="mon-lp-route">Route so far</h3>
            <ol className="ab-cd-path" data-testid="mon-live-route">
              <li>
                <small>{row.dir === 'out' ? 'Called' : 'Caller'}</small>
                <span>{[row.party.name, row.party.number].filter(Boolean).join(' · ') || 'Number not sent'}</span>
              </li>
              {did ? (
                <li>
                  <small>{row.dir === 'out' ? 'Shown as' : 'Dialled'}</small>
                  <span>{did}</span>
                </li>
              ) : null}
              {row.route.map((s, i) => (
                <li key={`${s}-${i}`}>
                  <small>Step {i + 1}</small>
                  <span>{s}</span>
                </li>
              ))}
              {row.state !== 'waiting' && who ? (
                <li>
                  <small>{row.state === 'ringing' ? 'Ringing' : 'Answered by'}</small>
                  <span>
                    {who}
                    {row.agent.ext && who !== `Ext ${row.agent.ext}` ? ` · Ext ${row.agent.ext}` : ''}
                  </span>
                </li>
              ) : null}
            </ol>
          </section>
          <section className="ab-cd-sec" aria-labelledby="mon-lp-legs">
            <h3 id="mon-lp-legs">Legs</h3>
            {members.length ? (
              <ol className="ab-cd-legs">
                {members.map((m, i) => (
                  <li key={`${m?.extension || m?.number || i}-${i}`}>
                    <div className="ab-cd-leg-h">
                      <span className="ab-cd-leg-who">{String(m?.name || m?.username || m?.number || m?.extension || 'Member')}</span>
                      {m?.left ? <Pill tone="mute">Left</Pill> : <Pill tone="live">In the call</Pill>}
                    </div>
                    <div className="ab-cd-leg-d">{String(m?.extension || m?.number || '')}</div>
                  </li>
                ))}
              </ol>
            ) : (
              <ol className="ab-cd-legs">
                <li>
                  <div className="ab-cd-leg-h">
                    <span className="ab-cd-leg-who">{row.dir === 'out' ? 'The person called' : 'The caller'}</span>
                  </div>
                  <div className="ab-cd-leg-d">{row.party.number || 'Number not sent'}</div>
                </li>
                {c?.b_leg_uuid || (who && row.state !== 'waiting') ? (
                  <li>
                    <div className="ab-cd-leg-h">
                      <span className="ab-cd-leg-who">{who || 'The agent'}</span>
                    </div>
                    <div className="ab-cd-leg-d">{row.agent.ext ? `Ext ${row.agent.ext}` : 'Extension not sent'}</div>
                  </li>
                ) : null}
              </ol>
            )}
          </section>
          {!ended ? (
            <section className="ab-cd-sec" aria-labelledby="mon-lp-acts">
              <h3 id="mon-lp-acts">Listen, whisper or barge</h3>
              <MonitorButtons call={c} monitor={monitor} who={who} agentUuid={row.agent.person?.uuid} caller={row.party.name || row.party.number} />
              <p className="ab-small ab-muted">
                Each action is sent to the switch for this call; the agent hears you only on whisper and barge.
              </p>
            </section>
          ) : null}
        </div>
        <footer className="ab-cd-f">
          {row.agent.person?.uuid ? (
            <Link className="ab-btn sm" to={personPath(row.agent.person.uuid)}>
              <Ic n="user" size={12} />
              Open {row.agent.person.name.split(' ')[0]}'s reports
            </Link>
          ) : (
            <span />
          )}
          <button type="button" className="ab-btn sm" onClick={onClose}>
            Close
          </button>
        </footer>
      </aside>
    </>
  );
};

/** Keeps the call a panel was opened on, so the panel can say it ended rather than vanish. */
export const usePickedCall = (rows: LiveRow[]) => {
  const [picked, setPicked] = useState<LiveRow | null>(null);
  const live = picked ? rows.find((r) => r.id === picked.id) || null : null;
  return {
    row: live || picked,
    ended: Boolean(picked && !live),
    open: setPicked,
    close: () => setPicked(null),
  };
};

/* ---------- All calls ---------------------------------------------------- */

type Filters = { q: string; g: string; o: string; dir: string; st: string; s: string };
const NONE: Filters = { q: 'all', g: 'all', o: 'all', dir: 'all', st: 'all', s: '' };

export const AllCallsView = ({
  rows,
  queues,
  people,
  monitor,
  lateAfter,
}: {
  rows: LiveRow[];
  queues: MonQueue[];
  people: PeopleIndex;
  monitor: Monitor;
  lateAfter: (r: LiveRow) => number | null;
}) => {
  const { reach } = useAnalyticsAccess();
  const [f, setF] = useState<Filters>(NONE);
  const set = (k: keyof Filters, v: string) => setF((p) => ({ ...p, [k]: v }));
  const departments = usePhoneDepartments();
  const groups = useMemo(() => groupsFrom(departments.data || []), [departments.data]);
  const offices = useMemo(() => {
    const m = new Map<string, string>();
    people.list.forEach((p) => p.siteUuid && m.set(p.siteUuid, p.siteName || 'Unnamed office'));
    return [...m.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [people.list]);
  const showOffice = (reach === 'company' || reach === 'location') && offices.length > 1;
  const panel = usePickedCall(rows);

  const needle = f.s.trim().toLowerCase();
  const list = useMemo(
    () =>
      rows.filter((r) => {
        if (f.q !== 'all' && !(isQueueLive(r.call) && isMonitoringCallForForwardValue(r.call, f.q))) return false;
        if (f.g !== 'all') {
          const g = groups.find((x) => x.id === f.g);
          const routed = isMonitoringCallForForwardValue(r.call, f.g);
          if (!g || !(routed || (r.agent.person && isMemberOf(g, r.agent.person.user)))) return false;
        }
        if (f.o !== 'all' && r.agent.person?.siteUuid !== f.o) return false;
        if (f.dir !== 'all' && r.dir !== f.dir) return false;
        if (f.st !== 'all' && r.state !== f.st) return false;
        if (needle) {
          const hay = [r.party.name, r.party.number, r.agent.person?.name, r.agent.name, r.agent.ext, ...r.route].join(' ').toLowerCase();
          if (!hay.includes(needle)) return false;
        }
        return true;
      }),
    [rows, f, groups, needle],
  );
  const filtered = JSON.stringify(f) !== JSON.stringify(NONE);
  const sel = (k: keyof Filters, label: string, opts: [string, string][]) => (
    <label className="ab-fld">
      <span>{label}</span>
      <select value={f[k]} onChange={(e) => set(k, e.target.value)} aria-label={`Filter by ${label.toLowerCase()}`}>
        {opts.map(([v, n]) => (
          <option key={v} value={v}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      <div className="ab-fbar mon-fbar">
        <div className="ab-fbar-box">
          {queues.length ? sel('q', 'Queue', [['all', 'All queues'], ...queues.map((q) => [q.id, q.name] as [string, string])]) : null}
          {groups.length ? sel('g', 'Group', [['all', 'All groups'], ...groups.map((g) => [g.id, g.name] as [string, string])]) : null}
          {showOffice ? sel('o', 'Office', [['all', 'All offices'], ...offices.map((o) => [o.id, o.name] as [string, string])]) : null}
          {sel('dir', 'Direction', [
            ['all', 'All'],
            ['in', 'Inbound'],
            ['out', 'Outbound'],
            ['internal', 'Internal'],
          ])}
          {sel('st', 'State', [['all', 'All'], ...(['talking', 'hold', 'ringing', 'waiting'] as LiveState[]).map((s) => [s, STATE_TEXT[s]] as [string, string])])}
          <label className="pr-search mon-search">
            <Ic n="search" size={13} />
            <input
              type="search"
              value={f.s}
              onChange={(e) => set('s', e.target.value)}
              placeholder="Caller, number or agent"
              aria-label="Search live calls"
            />
          </label>
          {filtered ? (
            <button type="button" className="ab-btn sm ghost" onClick={() => setF(NONE)}>
              <Ic n="x" size={12} />
              Clear
            </button>
          ) : null}
        </div>
      </div>
      <Panel
        title={
          <>
            Calls in progress{' '}
            <span className="mon-count">
              {list.length} of {rows.length}
            </span>
          </>
        }
        flush={list.length > 0}
        right={<span className="ab-small ab-muted">Click a call for its route so far</span>}
      >
        {list.length ? (
          <LiveTable rows={list} monitor={monitor} openId={panel.row?.id} onOpen={panel.open} lateAfter={lateAfter} />
        ) : (
          <EmptyState title={rows.length ? 'No call matches these filters' : 'No calls in progress'} icon="headset">
            {rows.length
              ? 'Clear a filter to see the others.'
              : 'Calls appear here the moment they ring, with listen, whisper and barge once answered.'}
          </EmptyState>
        )}
      </Panel>
      {panel.row ? <LiveCallPanel row={panel.row} ended={panel.ended} monitor={monitor} onClose={panel.close} /> : null}
    </>
  );
};
