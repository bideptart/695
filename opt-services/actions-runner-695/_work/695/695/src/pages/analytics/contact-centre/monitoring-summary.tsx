import { useMemo } from 'react';
import { useSocketEvents } from '@/hooks/use-socket-events';
import {
  getMonitoringCallTimestamp,
  getMonitoringLiveCalls,
  isActiveMonitoringCall,
} from '@/pages/monitoring/live-call-helpers';
import { fmtN } from '../kit/format';
import { Kpis, Timer } from '../kit/ui';
import './kpi.css';

/* The headline row at the top of Monitoring, as in the prototype. It reads
   the same live board the tables below read (the socket's live-calls feed,
   with the same "is it live" rule), so it adds no request and no poller.
   The prototype's "At risk" (negative sentiment right now) has no live
   source - calls are scored after they end - so it is left out. */

const TALKING = ['answered', 'bridged'];
const RINGING = ['ringing', 'connecting', 'early'];

const isQueueCall = (call: any) =>
  String(call?.forward_type || '').toUpperCase() === 'QUEUE' || Boolean(call?.queue_uuid || call?.queue_id);

const MonitoringSummary = () => {
  const { liveCalls, eventLiveCallsData } = useSocketEvents();
  const calls = useMemo(
    () => getMonitoringLiveCalls(liveCalls, eventLiveCallsData).filter(isActiveMonitoringCall),
    [liveCalls, eventLiveCallsData],
  );

  const status = (c: any) => String(c?.status || '').toLowerCase();
  const talking = calls.filter((c) => TALKING.includes(status(c)) || c?.call_type === 'conference').length;
  const ringing = calls.filter((c) => RINGING.includes(status(c))).length;
  const onHold = calls.filter((c) => status(c) === 'on_hold').length;
  const waiting = calls.filter((c) => status(c) === 'waiting').length;
  const inQueues = calls.filter(isQueueCall).length;
  const oldest = calls.reduce<number | null>((min, c) => {
    if (!TALKING.includes(status(c)) && status(c) !== 'on_hold') return min;
    const at = getMonitoringCallTimestamp(c);
    return at && (min === null || at < min) ? at : min;
  }, null);

  return (
    <div className="cck-block" data-testid="cc-monitoring-summary">
      <Kpis
        items={[
          {
            label: 'Calls now',
            icon: 'headset',
            value: fmtN(calls.length),
            sub: calls.length ? `${talking} talking · ${ringing} ringing` : 'no call in progress',
          },
          {
            label: 'Longest call',
            icon: 'clock',
            value: oldest ? <Timer since={oldest} /> : '0:00',
            sub: oldest ? 'running now' : 'no call connected',
          },
          {
            label: 'On hold',
            icon: 'pause',
            value: fmtN(onHold),
            tone: onHold ? 'warn' : '',
            sub: 'callers held by an agent',
          },
          {
            label: 'Waiting in a queue',
            icon: 'users',
            value: fmtN(waiting),
            tone: waiting ? 'warn' : '',
            sub: `${fmtN(inQueues)} ${inQueues === 1 ? 'call' : 'calls'} through a queue`,
          },
        ]}
      />
    </div>
  );
};

export default MonitoringSummary;
