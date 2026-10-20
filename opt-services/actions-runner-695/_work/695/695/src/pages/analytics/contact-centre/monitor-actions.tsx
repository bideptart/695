import { useSyncExternalStore } from 'react';
import { Ic } from '@/components/mcm/icons';
import { type MonitorCode, type useMonitorActions } from '../phone/use-monitor-actions';

/*
 * Listen, whisper, barge, intercept and hang up on one live call, with the
 * same handler, guards and plan flags as Calls & presence
 * (phone/use-monitor-actions.ts): each button only when the company's plan
 * allows that move (plan_features.monitoring_features.action), and in place
 * of the buttons the reason they are not offered.
 *
 * Each request made from this browser is also noted in memory, for the
 * Sessions tab's "only yours, from this browser" list. 695 itself keeps no
 * record of monitoring.
 */

export type Monitor = ReturnType<typeof useMonitorActions>;

export type MyRequest = { at: number; action: string; agent: string; agentUuid: string; caller: string };

let mine: MyRequest[] = [];
const subs = new Set<() => void>();
const note = (r: MyRequest) => {
  mine = [r, ...mine].slice(0, 100);
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
export const useMyRequests = () => useSyncExternalStore(subscribe, () => mine, () => mine);

const LABEL: Record<MonitorCode, string> = { '*87': 'Listen', '*86': 'Whisper', '*88': 'Barge', '*89': 'Intercept' };

export const MonitorButtons = ({
  call,
  monitor,
  who,
  agentUuid = '',
  caller,
}: {
  call: any;
  monitor: Monitor;
  /** The agent's name, for the buttons' spoken labels. */
  who: string;
  agentUuid?: string;
  caller: string;
}) => {
  const why = monitor.blocked(call);
  /* Same rule as before (answered calls only); a held call just says it is held. */
  if (why)
    return (
      <span className="mon-why">
        {why === 'Offered once the call is answered' && String(call?.status || '').toLowerCase() === 'on_hold'
          ? 'Not offered while the call is on hold'
          : why}
      </span>
    );
  const p = monitor.plan;
  if (!p.listen && !p.whisper && !p.barge && !p.intercept && !p.hangup)
    return <span className="mon-why">Your plan has no listen, whisper or barge</span>;
  const go = (code: MonitorCode) => {
    note({ at: Date.now(), action: LABEL[code], agent: who, agentUuid, caller });
    monitor.start(code, call);
  };
  const hang = () => {
    note({ at: Date.now(), action: 'Hang up', agent: who, agentUuid, caller });
    monitor.hangup(call);
  };
  const of = who ? ` ${who}'s call` : ' this call';
  return (
    <span className="mon-acts" onClick={(e) => e.stopPropagation()}>
      {p.listen ? (
        <button type="button" className="ab-btn sm" title="Listen: only you hear the call" aria-label={`Listen to${of}`} onClick={() => go('*87')}>
          <Ic n="headset" size={12} />
          Listen
        </button>
      ) : null}
      {p.whisper ? (
        <button type="button" className="ab-btn sm mon-ic" title="Whisper: only the agent hears you" aria-label={`Whisper into${of}`} onClick={() => go('*86')}>
          <Ic n="mic" size={13} />
        </button>
      ) : null}
      {p.barge ? (
        <button type="button" className="ab-btn sm mon-ic" title="Barge: join the call" aria-label={`Barge into${of}`} onClick={() => go('*88')}>
          <Ic n="users" size={13} />
        </button>
      ) : null}
      {p.intercept ? (
        <button type="button" className="ab-btn sm mon-ic" title="Intercept: take the call over" aria-label={`Intercept${of}`} onClick={() => go('*89')}>
          <Ic n="transfer" size={13} />
        </button>
      ) : null}
      {p.hangup ? (
        <button type="button" className="ab-btn sm mon-ic" title="Hang up the call" aria-label={`Hang up${of}`} onClick={hang}>
          <Ic n="hangup" size={13} />
        </button>
      ) : null}
    </span>
  );
};
