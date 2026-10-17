import { useMemo } from 'react';
import { AGENT_STATES, buildAgentRows } from '@/pages/performance/agent-rows';
import { Donut } from '../kit/charts';
import { fmtN } from '../kit/format';
import { Panel } from '../kit/ui';
import './kpi.css';

/* "Status now", as in the prototype: everyone's live state as a ring, beside
   Find a person. Built from the same rows and the same state rule Find a
   person and the agents table use (buildAgentRows over the live feed), so
   the three cannot disagree and nothing extra is fetched. */

const COLOUR: Record<string, string> = {
  'On Call': 'var(--live)',
  Ringing: 'var(--accent)',
  'On Hold': 'color-mix(in oklab, var(--live) 50%, var(--surface))',
  Available: 'var(--ab-good)',
  Busy: 'var(--warn)',
  'Do Not Disturb': 'var(--crit)',
  Offline: 'var(--ink-4)',
};

type Props = {
  agentRows: any[];
  queues: any[];
  usersOnlineStatus: any[];
  activeQueueCalls: any[];
};

const StatusNow = ({ agentRows, queues, usersOnlineStatus, activeQueueCalls }: Props) => {
  const people = useMemo(
    () => buildAgentRows({ agentRows, queues, usersOnlineStatus, activeQueueCalls }),
    [agentRows, queues, usersOnlineStatus, activeQueueCalls],
  );
  const counts = AGENT_STATES.map((s) => ({ label: s, value: people.filter((p) => p.status === s).length }));
  const online = people.length - (counts.find((c) => c.label === 'Offline')?.value || 0);

  return (
    <div className="lv-strip" data-testid="status-now">
      <Panel title="Status now">
        <div className="cck-donut">
          <Donut
            size={132}
            centre={fmtN(online)}
            sub="online"
            parts={counts.filter((c) => c.value).map((c) => ({ ...c, color: COLOUR[c.label] }))}
          />
          <ul className="cck-states">
            {counts
              .filter((c) => c.value || c.label === 'Available' || c.label === 'On Call')
              .map((c) => (
                <li key={c.label}>
                  <i style={{ background: COLOUR[c.label] }} aria-hidden="true" />
                  <span>{c.label === 'On Call' ? 'On a call' : c.label}</span>
                  <b>{fmtN(c.value)}</b>
                </li>
              ))}
          </ul>
        </div>
      </Panel>
    </div>
  );
};

export default StatusNow;
