import { useMemo, useState } from 'react';
import { buildAgentRows, AGENT_STATES, type AgentState } from '@/pages/performance/agent-rows';
import { Panel, Pill, Timer } from '../kit/ui';
import './live.css';

const TONE: Record<string, string> = {
  'On Call': 'live',
  Ringing: 'warn',
  'On Hold': 'warn',
  Available: 'good',
  Busy: 'warn',
  'Do Not Disturb': 'crit',
  Offline: 'mute',
};

type Props = {
  agentRows: any[];
  queues: any[];
  usersOnlineStatus: any[];
  activeQueueCalls: any[];
};

/* Scroll the matching row of the agents table into view and mark it. The table
   is the older screen's, so it is found by the person's name and extension. */
const highlightRow = (name: string, extension?: string) => {
  const rows = Array.from(document.querySelectorAll<HTMLElement>('.qp-tr[role="row"]'));
  const hit = rows.find((el) => {
    const n = el.querySelector('.qa-agent .n')?.textContent?.trim();
    const d = el.querySelector('.qa-agent .d')?.textContent || '';
    return n === name && (!extension || d.includes(String(extension)));
  });
  if (!hit) return false;
  document.querySelectorAll('.qp-tr.lv-hit').forEach((el) => el.classList.remove('lv-hit'));
  hit.classList.add('lv-hit');
  hit.scrollIntoView({ block: 'center', behavior: 'smooth' });
  window.setTimeout(() => hit.classList.remove('lv-hit'), 4000);
  return true;
};

const FindPerson = ({ agentRows, queues, usersOnlineStatus, activeQueueCalls }: Props) => {
  const [q, setQ] = useState('');
  const [state, setState] = useState<'all' | AgentState>('all');
  const [missed, setMissed] = useState('');

  const people = useMemo(
    () => buildAgentRows({ agentRows, queues, usersOnlineStatus, activeQueueCalls }),
    [agentRows, queues, usersOnlineStatus, activeQueueCalls],
  );
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    people.forEach((p) => {
      c[p.status] = (c[p.status] || 0) + 1;
    });
    return c;
  }, [people]);
  const needle = q.trim().toLowerCase();
  const results = people.filter(
    (p) =>
      (state === 'all' || p.status === state) &&
      (!needle ||
        p.name.toLowerCase().includes(needle) ||
        String(p.extension ?? '').includes(needle)),
  );

  return (
    <div className="lv-strip" data-testid="find-person">
      <Panel
        title="Find a person"
        right={
          <span className="lv-call">
            {results.length} of {people.length}
          </span>
        }
      >
        <div className="lv-find">
          <label className="lv-search">
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name or extension"
              aria-label="Find a person by name or extension"
            />
          </label>
          <div className="lv-chips" role="group" aria-label="Filter by status">
            <button
              type="button"
              className="lv-chip"
              aria-pressed={state === 'all'}
              onClick={() => setState('all')}
            >
              All <b>{people.length}</b>
            </button>
            {AGENT_STATES.filter((s) => counts[s]).map((s) => (
              <button
                key={s}
                type="button"
                className="lv-chip"
                aria-pressed={state === s}
                onClick={() => setState(s)}
              >
                {s} <b>{counts[s]}</b>
              </button>
            ))}
          </div>
          {results.length === 0 ? (
            <p className="lv-empty">No one matches.</p>
          ) : (
            <ul className="lv-results">
              {results.slice(0, 50).map((p) => (
                <li key={p.uuid || p.extension}>
                  <button
                    type="button"
                    className="lv-res"
                    onClick={() =>
                      setMissed(
                        highlightRow(p.name, p.extension)
                          ? ''
                          : `${p.name} is not in the table below.`,
                      )
                    }
                  >
                    <span>
                      <b>{p.name}</b> <span className="lv-call">ext {p.extension || '—'}</span>
                    </span>
                    <Pill tone={TONE[p.status] || 'mute'} dot>
                      {p.status}
                    </Pill>
                    <span className="lv-mono">
                      {p.callStart ? <Timer since={p.callStart} /> : '—'}
                    </span>
                    <span className="lv-call">
                      {p.isOnCall
                        ? [
                            p.queueOrCampaign !== '--' ? p.queueOrCampaign : '',
                            p.callerId !== '--' ? p.callerId : '',
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'On a call'
                        : 'No call'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {missed ? <p className="lv-empty">{missed}</p> : null}
        </div>
      </Panel>
    </div>
  );
};

export default FindPerson;
