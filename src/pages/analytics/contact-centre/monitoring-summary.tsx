import { useMemo } from 'react';
import { useSocketEvents } from '@/hooks/use-socket-events';
import {
  getMonitoringCallTimestamp,
  getMonitoringLiveCalls,
  isActiveMonitoringCall,
} from '@/pages/monitoring/live-call-helpers';
import { fmtN } from '../kit/format';
import { Kpis, Timer, type KpiProps } from '../kit/ui';
import './kpi.css';

/* The headline row at the top of Monitoring, as in the prototype. The first
   four tiles read the same live board the tables below read (the socket's
   live-calls feed, with the same "is it live" rule), so they add no request
   and no poller; until the board has answered once they shimmer. The fifth,
   "Ended, last hour", is handed in by the page from the exact call list.
   The prototype's "At risk" (negative sentiment right now) has no live
   source - calls are scored after they end - so it is left out. */

const TALKING = ['answered', 'bridged'];
const RINGING = ['ringing', 'connecting', 'early'];

const isQueueCall = (call: any) =>
  String(call?.forward_type || '').toUpperCase() === 'QUEUE' || Boolean(call?.queue_uuid || call?.queue_id);

const MonitoringSummary = ({ ended, ready = true }: { ended?: KpiProps | null; ready?: boolean }) => {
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
  const v = (x: KpiProps['value']) => (ready ? x : 'Loading');

  return (
    <div className="cck-block" data-testid="cc-monitoring-summary">
      <Kpis
        items={[
          {
            label: 'Calls now',
            icon: 'headset',
            value: v(fmtN(calls.length)),
            sub: !ready ? 'asking the call board' : calls.length ? `${talking} talking · ${ringing} ringing` : 'no call in progress',
          },
          {
            label: 'Longest call',
            icon: 'clock',
            value: v(oldest ? <Timer since={oldest} /> : '0:00'),
            sub: !ready ? ' ' : oldest ? 'running now' : 'no call connected',
          },
          {
            label: 'On hold',
            icon: 'pause',
            value: v(fmtN(onHold)),
            tone: onHold ? 'warn' : '',
            sub: 'callers held by an agent',
          },
          {
            label: 'Waiting in a queue',
            icon: 'list',
            value: v(fmtN(waiting)),
            tone: waiting ? 'warn' : '',
            sub: `${fmtN(inQueues)} ${inQueues === 1 ? 'call' : 'calls'} through a queue`,
          },
          ...(ended ? [ended] : []),
        ]}
      />
    </div>
  );
};

export default MonitoringSummary;
