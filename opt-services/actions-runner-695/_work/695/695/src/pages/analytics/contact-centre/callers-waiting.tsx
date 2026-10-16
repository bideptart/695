import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { getMonitoringCallTimestamp, isMonitoringCallForForwardValue } from '@/pages/monitoring/live-call-helpers';
import { useAnalyticsAccess } from '../access';
import { Panel, Pill, Timer } from '../kit/ui';
import './live.css';

type Props = { waitingCalls: any[]; queues: { uuid?: string; name?: string }[] };

/* Each caller waiting right now, from the same live feed the queue table
   reads. Position is the caller's place in that queue by arrival time. Waiting
   callers have no listen/whisper/barge (those need an answered call), so the
   only action is the existing Monitoring screen, shown to people who may open it. */
const CallersWaiting = ({ waitingCalls, queues }: Props) => {
  const navigate = useNavigate();
  const { passes } = useAnalyticsAccess();
  const canMonitor = passes('monitoring');

  const rows = useMemo(() => {
    const keyed = waitingCalls.map((call, i) => {
      const queue = queues.find((q) => q.uuid && isMonitoringCallForForwardValue(call, q.uuid));
      return {
        id: String(call?.uuid || call?.call_uuid || call?.id || i),
        queueKey: queue?.uuid || String(call?.queue_uuid || call?.forward_value || ''),
        queueName: queue?.name || call?.queue_name || 'Queue',
        caller: call?.caller_number || call?.caller_id_number || call?.ani || 'Unknown number',
        name: call?.contact_name as string | undefined,
        since: getMonitoringCallTimestamp(call),
      };
    });
    keyed.sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity));
    const seen: Record<string, number> = {};
    return keyed.map((r) => {
      seen[r.queueKey] = (seen[r.queueKey] || 0) + 1;
      return { ...r, position: seen[r.queueKey] };
    });
  }, [waitingCalls, queues]);

  return (
    <div className="lv-strip" data-testid="callers-waiting">
      <Panel
        title="Callers waiting"
        flush={rows.length > 0}
        right={<Pill tone={rows.length ? 'warn' : 'mute'}>{rows.length} now</Pill>}
      >
        {rows.length === 0 ? (
          <p className="lv-empty">Nobody is waiting.</p>
        ) : (
          <div className="lv-scroll">
            <table className="ab-table">
              <thead>
                <tr>
                  <th>Queue</th>
                  <th>Caller</th>
                  <th className="n">Position</th>
                  <th>Waiting</th>
                  {canMonitor ? <th /> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <b>{r.queueName}</b>
                    </td>
                    <td>
                      <span className="lv-mono">{r.caller}</span>
                      {r.name ? <div className="lv-call">{r.name}</div> : null}
                    </td>
                    <td className="n">{r.position}</td>
                    <td>{r.since ? <Timer since={r.since} /> : <span className="lv-call">—</span>}</td>
                    {canMonitor ? (
                      <td className="n">
                        <button
                          type="button"
                          className="ab-btn"
                          onClick={() => navigate('/analytics/contact-centre/monitoring?tab=queues')}
                        >
                          Open in Monitoring
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
};

export default CallersWaiting;
