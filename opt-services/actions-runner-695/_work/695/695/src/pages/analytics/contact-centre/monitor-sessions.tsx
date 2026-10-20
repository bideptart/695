import { Link } from 'react-router-dom';
import { Panel } from '../kit/ui';
import { useMyRequests } from './monitor-actions';
import { NeedsBackend } from './monitor-ended';
import { personPath } from './monitor-links';

/* Monitoring › Sessions. 695 keeps no record of monitoring: listen, whisper,
   barge and intercept are sent to the switch over the socket (call-monitor)
   and nothing is stored, so there is no list of sessions to show. What this
   browser itself asked for since the page was opened is listed, said as such. */

const at = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const SessionsView = () => {
  const mine = useMyRequests();
  return (
    <>
      <NeedsBackend>
        695 keeps no record of monitoring. Listen, whisper, barge and intercept are sent straight to the switch and nothing is
        stored, so who monitored which call, and for how long, cannot be listed. The server would need to log each session: who,
        which action, which call and agent, when it started and ended.
      </NeedsBackend>
      {mine.length ? (
        <Panel
          title="Only yours, from this browser"
          flush
          right={<span className="ab-small ab-muted">What you asked for on this page since it was opened; gone when it is reloaded</span>}
        >
          <div className="ab-tw">
            <table className="ab-table mon-table" data-testid="mon-my-requests">
              <thead>
                <tr>
                  <th>Asked at</th>
                  <th>Action</th>
                  <th>Agent</th>
                  <th>Caller</th>
                </tr>
              </thead>
              <tbody>
                {mine.map((r, i) => (
                  <tr key={`${r.at}-${i}`}>
                    <td className="ab-tnum">{at(r.at)}</td>
                    <td>{r.action}</td>
                    <td>{r.agentUuid ? <Link className="mon-plink" to={personPath(r.agentUuid)}>{r.agent}</Link> : r.agent || <span className="ab-muted">Not known</span>}</td>
                    <td>{r.caller || <span className="ab-muted">Number not sent</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : (
        <p className="ab-small ab-muted mon-p">
          Listen, whisper, barge or intercept a call on this page and your own requests are listed here until the page is reloaded.
        </p>
      )}
    </>
  );
};
