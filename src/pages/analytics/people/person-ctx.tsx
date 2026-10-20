import { Ic } from '@/components/mcm/icons';
import type { RtaRow, ScheduleRowLike } from '@/lib/workforce-analytics';
import type { Reach } from '../nav';
import type { useAnalyticsRange } from '../kit/range';
import type { Group, PersonNow } from '../phone/presence-model';
import type { useMonitorActions } from '../phone/use-monitor-actions';
import type { useWfClock, useWfCodes } from '../workforce/data';

/* What every tab of a person's page is handed: who, now, and the dates. */
export interface PersonCtx {
  uuid: string;
  user: any;
  name: string;
  first: string;
  ext: string;
  own: boolean;
  groups: string[];
  groupList: Group[];
  queues: any[];
  now: PersonNow;
  duty: any | null;
  rta: RtaRow | null;
  schedToday: ScheduleRowLike | null;
  clock: ReturnType<typeof useWfClock>;
  codes: ReturnType<typeof useWfCodes>;
  range: ReturnType<typeof useAnalyticsRange>;
  wfOn: boolean;
  ccOn: boolean;
  aiOn: boolean;
  reach: Reach;
  monitor: ReturnType<typeof useMonitorActions>;
}

/* Listen, whisper and barge on the person's live call: the same handler,
   plan switches and guards as Calls & presence (use-monitor-actions). */
export const MonitorButtons = ({ call, monitor, name }: { call: any; monitor: ReturnType<typeof useMonitorActions>; name: string }) => {
  if (!call) return null;
  const why = monitor.blocked(call);
  if (why) return <span className="ab-muted ab-small">{why}</span>;
  const p = monitor.plan;
  if (!p.listen && !p.whisper && !p.barge) return null;
  return (
    <span className="pr-acts" data-testid="person-monitor">
      {p.listen ? (
        <button type="button" className="ab-btn sm" onClick={() => monitor.start('*87', call)} aria-label={`Listen to ${name}’s call`}>
          <Ic n="headset" size={12} />
          Listen
        </button>
      ) : null}
      {p.whisper ? (
        <button type="button" className="ab-btn sm" onClick={() => monitor.start('*86', call)} title="Whisper: only they hear you" aria-label={`Whisper to ${name}`}>
          <Ic n="mic" size={12} />
          Whisper
        </button>
      ) : null}
      {p.barge ? (
        <button type="button" className="ab-btn sm" onClick={() => monitor.start('*88', call)} title="Barge: join the call" aria-label={`Barge into ${name}’s call`}>
          <Ic n="users" size={12} />
          Barge
        </button>
      ) : null}
    </span>
  );
};
