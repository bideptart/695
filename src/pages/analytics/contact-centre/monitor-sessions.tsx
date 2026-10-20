import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { handleDate } from '@/components/custom/date-dropdown/constant';
import { monitorActionLabel, sessionSeconds, useMonitorSessions } from '../data/gap-reports';
import { fmtN, mmss } from '../kit/format';
import { useExportRows } from '../kit/head-actions';
import { Kpis, Panel, Pill, SkelBlock } from '../kit/ui';
import { useLivePeople } from '../phone/live-sources';
import { nameOf } from '../phone/presence-model';
import { useMyRequests } from './monitor-actions';
import { NeedsBackend } from './monitor-ended';
import { personPath } from './monitor-links';

/* Monitoring › Sessions.
   With the server's sessions log ("monitor-sessions": every listen, whisper,
   barge, intercept and hang-up made through the app, call-queue
   monitor/sessions) this lists who monitored which call and agent, and for
   how long, for today or the last 7 days; managers see their scope and
   agents the sessions on their own calls (the server cuts it).
   Without it, 695 keeps no record: the actions go straight to the switch over
   the socket, so only what this browser itself asked for since the page was
   opened is listed, said as such. */

const at = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const stamp = (iso: string, withDay: boolean) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return withDay
    ? d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
};

const WINDOWS = { today: 'Today', '7d': 'Last 7 days' } as const;
type Win = keyof typeof WINDOWS;

const ServerSessions = () => {
  const [win, setWin] = useState<Win>('today');
  const body = useMemo(() => {
    const v = handleDate(win === 'today' ? 'Today' : 'Last 7 Days');
    return { from: v.from, to: v.to, tz: v.timezone };
  }, [win]);
  const s = useMonitorSessions(body);
  const roster = useLivePeople();
  const names = useMemo(() => {
    const map = new Map<string, string>();
    ((roster.data?.rows || []) as any[]).forEach((u) => u?.uuid && map.set(String(u.uuid), nameOf(u)));
    return map;
  }, [roster.data]);
  const rows = useMemo(() => [...(s.data?.rows || [])].sort((a, b) => String(b.started_at).localeCompare(String(a.started_at))), [s.data]);
  const count = (a: string) => rows.filter((r) => String(r.action).toLowerCase() === a).length;
  const measured = rows.map(sessionSeconds).filter((v): v is number => v != null);
  const monitors = new Set(rows.map((r) => r.actor_uuid || r.actor_name)).size;

  useExportRows(
    'monitor-sessions',
    ['Started', 'Ended', 'Who', 'Action', 'Agent', 'Call', 'Seconds'],
    s.isPending
      ? null
      : rows.map((r) => [r.started_at, r.ended_at || '', r.actor_name || '', monitorActionLabel(r.action), r.target_agent_uuid ? names.get(r.target_agent_uuid) || r.target_agent_uuid : '', r.call_id, sessionSeconds(r) ?? '']),
  );

  return (
    <>
      <Kpis
        items={[
          { label: 'Sessions', icon: 'headset', value: s.isPending ? 'Loading' : fmtN(rows.length), sub: WINDOWS[win].toLowerCase() },
          { label: 'Listen', value: s.isPending ? 'Loading' : fmtN(count('listen')) },
          { label: 'Whisper', value: s.isPending ? 'Loading' : fmtN(count('whisper')) },
          { label: 'Barge', value: s.isPending ? 'Loading' : fmtN(count('barge') + count('intercept')), sub: 'barge and intercept' },
          { label: 'Average length', icon: 'clock', value: s.isPending ? 'Loading' : measured.length ? mmss(measured.reduce((a, b) => a + b, 0) / measured.length) : 'None ended' },
          { label: 'People monitoring', icon: 'users', value: s.isPending ? 'Loading' : fmtN(monitors) },
        ]}
      />
      <Panel
        title="Monitoring sessions"
        flush
        right={
          <span style={{ display: 'inline-flex', gap: 6 }} role="group" aria-label="Dates">
            {(Object.keys(WINDOWS) as Win[]).map((k) => (
              <button key={k} type="button" className={`ab-btn sm${win === k ? ' pri' : ''}`} aria-pressed={win === k} onClick={() => setWin(k)}>
                {WINDOWS[k]}
              </button>
            ))}
          </span>
        }
      >
        {s.isPending ? (
          <SkelBlock table rows={4} label="Loading monitoring sessions…" />
        ) : s.isError ? (
          <p className="ab-small ab-muted mon-p" style={{ padding: '12px 16px' }}>
            The sessions log could not be read. Try again in a moment.
          </p>
        ) : rows.length ? (
          <div className="ab-tw">
            <table className="ab-table mon-table" data-testid="mon-sessions">
              <thead>
                <tr>
                  <th>Started</th>
                  <th>Who</th>
                  <th>Action</th>
                  <th>Agent on the call</th>
                  <th className="n">Length</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 200).map((r) => {
                  const secs = sessionSeconds(r);
                  const agent = r.target_agent_uuid ? names.get(r.target_agent_uuid) || 'A former colleague' : '';
                  return (
                    <tr key={r.id}>
                      <td className="ab-tnum">{stamp(r.started_at, win !== 'today')}</td>
                      <td>
                        {r.actor_uuid ? (
                          <Link className="mon-plink" to={personPath(r.actor_uuid)}>
                            {r.actor_name || names.get(r.actor_uuid) || 'A colleague'}
                          </Link>
                        ) : (
                          r.actor_name || 'A colleague'
                        )}
                      </td>
                      <td>
                        <Pill tone="mute">{monitorActionLabel(r.action)}</Pill>
                      </td>
                      <td>
                        {r.target_agent_uuid ? (
                          <Link className="mon-plink" to={personPath(r.target_agent_uuid)}>
                            {agent}
                          </Link>
                        ) : (
                          <span className="ab-muted">Not known</span>
                        )}
                      </td>
                      <td className="n">{secs != null ? mmss(secs) : r.ended_at ? '' : <Pill tone="live">Now</Pill>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="ab-small ab-muted mon-p" style={{ padding: '12px 16px' }}>
            Nobody monitored a call {win === 'today' ? 'today' : 'in the last 7 days'}.
          </p>
        )}
      </Panel>
      <p className="ab-small ab-muted mon-p">
        From the monitoring sessions log (call-queue monitor/sessions): each listen, whisper, barge, intercept or hang-up made through the app and
        accepted by the switch, with who made it and the agent on the call. A session is counted to the end of the call it joined, because the switch
        does not say when the supervisor’s own leg hung up; one still going says Now.
      </p>
    </>
  );
};

export const SessionsView = () => {
  const s = useMonitorSessions({ from: '', to: '' }, false);
  const mine = useMyRequests();
  if (s.on) return <ServerSessions />;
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
