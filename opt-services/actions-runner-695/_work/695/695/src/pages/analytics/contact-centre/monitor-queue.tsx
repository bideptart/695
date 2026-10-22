import { useMemo, type ReactNode } from 'react';
import { findMonitoringCallForMember, getMonitoringMemberValue } from '@/pages/monitoring/live-call-helpers';
import { fmtN } from '../kit/format';
import { EmptyState, Kpis, Panel, Pill, SkelBlock, Timer } from '../kit/ui';
import { STATE_LABEL, STATE_TONE as PERSON_TONE, nameOf, personNow, type PersonNow } from '../phone/presence-model';
import { MonitorButtons, type Monitor } from './monitor-actions';
import { CallerCell, PersonName, RouteCell } from './monitor-cells';
import { LiveCallPanel, LiveTable, usePickedCall } from './monitor-calls';
import { callsFor, normExt, type LiveRow, type MonQueue, type PeopleIndex, type PersonRef } from './monitor-model';

/* Monitoring › By queue: one queue or campaign at a time - its waiting
   callers, its calls in progress and its members with their presence - as
   the older Queues and Campaigns monitors showed it, on the same sources. */

export type QueueFeed = { byId: Map<string, number>; byName: Map<string, number> };

export interface QueueNow {
  calls: LiveRow[];
  waiting: LiveRow[];
  onCalls: LiveRow[];
  longest: number | null;
  free: number;
  freeFrom: 'feed' | 'presence';
}

const isFree = (n: PersonNow) => n.key === 'available' && !n.call;

/** One queue right now, from the board, the live queue feed and the members' presence. */
export const queueNow = (q: MonQueue, rows: LiveRow[], feed: QueueFeed, presence: any[], active: any[]): QueueNow => {
  const calls = callsFor(rows, q);
  const waiting = calls.filter((r) => r.state === 'waiting').sort((a, b) => (a.clock ?? Infinity) - (b.clock ?? Infinity));
  const onCalls = calls.filter((r) => r.state === 'talking' || r.state === 'hold');
  const fed = q.kind === 'queue' ? (feed.byId.get(q.id) ?? feed.byName.get(q.name.toLowerCase())) : undefined;
  const free =
    fed ??
    q.members.filter((m) => {
      const ext = normExt(getMonitoringMemberValue(m));
      return ext && isFree(personNow(ext, presence, active));
    }).length;
  return { calls, waiting, onCalls, longest: waiting[0]?.clock ?? null, free, freeFrom: fed === undefined ? 'presence' : 'feed' };
};

const memberRef = (m: any, people: PeopleIndex): { ext: string; person: PersonRef | null; name: string } => {
  const ext = normExt(getMonitoringMemberValue(m));
  const uuid = String(m?.user_uuid || m?.uuid || '').trim();
  const person = (uuid && people.list.find((p) => p.uuid === uuid)) || (ext ? people.byExt.get(ext) : undefined) || null;
  const own = String(m?.name || m?.label || '').trim() || (m?.first_name || m?.user_detail ? nameOf(m?.user_detail || m) : '');
  return { ext, person, name: person?.name || own };
};

export const QueueView = ({
  q,
  rows,
  people,
  monitor,
  feed,
  presence,
  active,
  picker,
}: {
  q: MonQueue | null;
  rows: LiveRow[];
  people: PeopleIndex;
  monitor: Monitor;
  feed: QueueFeed;
  presence: any[];
  active: any[];
  picker: ReactNode;
}) => {
  const now = useMemo(() => (q ? queueNow(q, rows, feed, presence, active) : null), [q, rows, feed, presence, active]);
  const panel = usePickedCall(rows);
  if (!q || !now) return <div className="ab-fbar mon-fbar"><div className="ab-fbar-box">{picker}</div></div>;

  const late = q.target?.seconds ?? null;
  const isIdle = now.calls.length === 0;
  /* Below the whole company, only the members inside the viewer's reach are listed. */
  const shownMembers = people.roster.reach.all ? q.members : q.members.filter((m) => memberRef(m, people).person);
  const members = shownMembers.map((m) => {
    const ref = memberRef(m, people);
    const state = personNow(ref.ext, presence, active);
    const call = findMonitoringCallForMember(now.calls.map((r) => r.call), m);
    const row = call ? now.calls.find((r) => r.call === call) || null : null;
    return { m, ref, state, row };
  });
  const rank = (x: (typeof members)[number]) => (x.row ? 0 : x.state.call ? 1 : x.state.key === 'available' ? 2 : 3);
  members.sort((a, b) => rank(a) - rank(b) || a.ref.name.localeCompare(b.ref.name));

  const goal =
    q.kind === 'queue' ? (q.target?.percent ? `Goal ${q.target.percent}% answered within ${q.target.seconds} s` : '') : q.info;

  return (
    <>
      <div className="ab-fbar mon-fbar">
        <div className="ab-fbar-box">
          {picker}
          {goal ? <span className="ab-small ab-muted">{goal}</span> : null}
        </div>
      </div>
      <Kpis
        items={[
          { label: 'Waiting', value: fmtN(now.waiting.length), tone: now.waiting.length > 2 ? 'warn' : '' },
          {
            label: 'Longest wait',
            value: now.longest ? <Timer since={now.longest} /> : '0:00',
            tone: now.longest && late != null && (Date.now() - now.longest) / 1000 > late ? 'crit' : '',
            sub: now.longest ? 'waiting now' : 'nobody waiting',
          },
          { label: 'On calls', value: fmtN(now.onCalls.length), sub: 'talking or on hold' },
          {
            label: 'Available',
            value: fmtN(now.free),
            sub: now.freeFrom === 'feed' ? 'members free now' : 'members free, by presence',
          },
          { label: 'Members', value: fmtN(shownMembers.length) },
        ]}
      />
      {isIdle ? (
        <div className="ab-mon-idle" data-testid="monitoring-idle">
          <b>No calls in progress</b>
          <span>in {q.name}. Calls appear here as they ring, with listen, whisper and barge once answered.</span>
        </div>
      ) : (
        <>
          {now.waiting.length || q.kind === 'queue' ? (
            <Panel
              title={`Waiting callers (${now.waiting.length})`}
              flush={now.waiting.length > 0}
              right={<span className="ab-small ab-muted">Waiting callers have no listen, whisper or barge</span>}
            >
              {now.waiting.length ? (
                <div className="ab-tw">
                  <table className="ab-table mon-table" data-testid="mon-waiting-table">
                    <thead>
                      <tr>
                        <th className="n">Position</th>
                        <th>Caller</th>
                        <th>State</th>
                        <th className="n">Waiting</th>
                        <th>Route path</th>
                      </tr>
                    </thead>
                    <tbody>
                      {now.waiting.map((r, i) => (
                        <tr key={r.id} className="mon-row" tabIndex={0} onClick={() => panel.open(r)} onKeyDown={(e) => e.key === 'Enter' && panel.open(r)}>
                          <td className="n">{i + 1}</td>
                          <td>
                            <CallerCell p={r.party} />
                          </td>
                          <td>
                            <Pill tone="warn" dot>
                              Waiting
                            </Pill>
                          </td>
                          <td className="n">
                            {r.clock ? (
                              <span className={late != null && (Date.now() - r.clock) / 1000 > late ? 'mon-late' : undefined}>
                                <Timer since={r.clock} />
                              </span>
                            ) : (
                              <span className="ab-muted">Not sent</span>
                            )}
                          </td>
                          <td className="mon-route-td">
                            <RouteCell route={r.route} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState title="No callers waiting" icon="list">
                  Callers holding for an agent in this queue appear here.
                </EmptyState>
              )}
            </Panel>
          ) : null}
          <Panel title={`Calls in progress (${now.calls.length - now.waiting.length})`} flush={now.calls.length > now.waiting.length}>
            {now.calls.length > now.waiting.length ? (
              <LiveTable
                rows={now.calls.filter((r) => r.state !== 'waiting')}
                monitor={monitor}
                openId={panel.row?.id}
                onOpen={panel.open}
                lateAfter={() => late}
                testId="mon-queue-calls"
              />
            ) : (
              <EmptyState title="No calls in progress" icon="headset">
                Answered calls in {q.name} appear here with listen, whisper and barge.
              </EmptyState>
            )}
          </Panel>
        </>
      )}
      <Panel title={`Agents (${shownMembers.length})`} flush={shownMembers.length > 0}>
        {shownMembers.length ? (
          <div className="ab-tw">
            <table className="ab-table mon-table" data-testid="mon-members">
              <thead>
                <tr>
                  <th>Members</th>
                  <th>Status</th>
                  {isIdle ? null : (
                    <>
                      <th>Contact</th>
                      <th className="n">Duration</th>
                      <th>Actions</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {members.map(({ m, ref, state, row }, i) => {
                  const elsewhere = !row && (state.call || state.key === 'call');
                  return (
                    <tr key={`${ref.ext || ref.name}-${i}`} data-member={ref.ext}>
                      <td>
                        <PersonName person={ref.person} name={ref.name || String(m?.email || '')} ext={ref.ext} />
                      </td>
                      <td>
                        <span className="mon-state">
                          <Pill tone={PERSON_TONE[state.key]} dot>
                            {STATE_LABEL[state.key]}
                          </Pill>
                          {elsewhere ? <small className="ab-muted">On another call</small> : null}
                        </span>
                      </td>
                      {isIdle ? null : (
                        <>
                          <td>{row ? <CallerCell p={row.party} /> : <span className="ab-muted">No call</span>}</td>
                          <td className="n">{row?.clock ? <Timer since={row.clock} /> : null}</td>
                          <td className="mon-act-td">
                            {row ? (
                              <MonitorButtons
                                call={row.call}
                                monitor={monitor}
                                who={ref.name}
                                agentUuid={ref.person?.uuid}
                                caller={row.party.name || row.party.number}
                              />
                            ) : null}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title={q.kind === 'campaign' ? 'Nobody is assigned to this campaign' : 'Nobody is a member of this queue'} icon="users">
            {q.kind === 'campaign' ? 'Agents added to the campaign appear here.' : 'Members added to the queue appear here.'}
          </EmptyState>
        )}
      </Panel>
      {panel.row ? <LiveCallPanel row={panel.row} ended={panel.ended} monitor={monitor} onClose={panel.close} /> : null}
    </>
  );
};

export const QueuePicker = ({
  queues,
  campaigns,
  value,
  onChange,
}: {
  queues: MonQueue[];
  campaigns: MonQueue[];
  value: string;
  onChange: (v: string) => void;
}) => (
  <label className="ab-fld">
    <span>Monitoring ›</span>
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Queue or campaign">
      {queues.length ? (
        <optgroup label="Call queues">
          {queues.map((q) => (
            <option key={q.id} value={q.id}>
              {q.name}
            </option>
          ))}
        </optgroup>
      ) : null}
      {campaigns.length ? (
        <optgroup label="Campaigns">
          {campaigns.map((c) => (
            <option key={c.id} value={`camp:${c.id}`}>
              {c.name}
            </option>
          ))}
        </optgroup>
      ) : null}
    </select>
  </label>
);

export const QueuesLoading = () => <SkelBlock table rows={5} label="Loading queues…" />;

export const NoQueues = () => (
  <EmptyState title="No queues to monitor" icon="list">
    Queues you belong to or look after, and running campaigns, appear here with their agents and calls in progress.
  </EmptyState>
);
