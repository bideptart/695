import { getMonitoringCallTimestamp } from '@/pages/monitoring/live-call-helpers';
import { HBars } from '../kit/charts';
import { fmtN, fmtP } from '../kit/format';
import { EmptyState, Kpis, PageHead, Panel, Pill, Timer } from '../kit/ui';
import { Loading, ReportUnreachable, useAiCallsNow, useCaptainToday } from '../data/captain-data';
import { useAnalyticsTargets } from '../data/targets';
import { Foot, count, ranged } from './parts';
import '../contact-centre/live.css';

/* Captain's own figures for today, from the assistants report - the same
   figures the Overview card and the Captain dashboard widgets show. Always
   today, whatever range a link carries. */
const TodayFigures = () => {
  const CAPTAIN_SOLVED_GOAL = useAnalyticsTargets().targets.captainSolvedGoalPct;
  const today = useCaptainToday();
  if (today.state === 'loading') return <Loading />;
  if (today.state === 'off') return null;
  if (today.state === 'failed' && !today.on) return <ReportUnreachable onRetry={today.retryCaps} />;
  if (!today.figures) return <EmptyState title="Could not load today’s Captain figures">Try again in a moment.</EmptyState>;
  const f = today.figures;
  return (
    <>
      <Kpis
        items={[
          { label: 'AI chats today', icon: 'chat', value: fmtN(f.chats), sub: ranged('Today', `${fmtN(f.chatsOpen)} still open`), to: '/analytics/captain/chat' },
          { label: 'AI calls today', icon: 'phone', value: fmtN(f.calls), sub: ranged('Today', `${fmtN(f.callsTransferred)} transferred`), to: '/analytics/captain/voice' },
          {
            label: 'Solved without a person',
            icon: 'check',
            value: fmtP(f.solvedPct, 0, 'No conversations'),
            sub: ranged('Today', `AI containment, goal ${CAPTAIN_SOLVED_GOAL}%`),
            tone: f.solvedPct != null && f.solvedPct < CAPTAIN_SOLVED_GOAL ? 'warn' : '',
          },
          {
            label: 'Handed to a person',
            icon: 'users',
            value: fmtN(f.handed),
            sub: ranged('Today', `${count(f.handedChats, 'chat')}, ${count(f.handedCalls, 'call')}`),
          },
          { label: 'Leads captured', icon: 'note', value: fmtN(f.leads), sub: ranged('Today'), to: '/analytics/captain/leads' },
        ]}
      />
      <Panel title="Why conversations were handed over today">
        {f.reasons.length ? <HBars items={f.reasons} /> : <EmptyState title="No hand-overs today" />}
      </Panel>
    </>
  );
};

const callerOf = (c: any) => {
  const out = String(c?.direction || '').toLowerCase() === 'outbound';
  const number = String((out ? c?.called_number : c?.caller_number) || c?.caller_id_number || c?.from?.number || '').trim();
  return { number, name: String(c?.contact_name || '').trim() };
};

const STATUS_TONE: Record<string, string> = { connected: 'good', connecting: 'warn' };

/* Right now: the AI calls in progress, from the live call feed only. Chats are
   not on that feed (open chats are the "still open" count above), and the feed
   carries no sentiment or topic, so none is shown. */
const RightNow = () => {
  const calls = useAiCallsNow();
  const rows = calls
    .map((c: any, i: number) => ({
      id: String(c?.call_uuid || c?.uuid || c?.id || i),
      ...callerOf(c),
      assistant: String(c?.forward_name || c?.assistant_name || '').trim(),
      line: String(c?.did_number || '').trim(),
      status: String(c?.ai_agent_status || '').trim(),
      since: getMonitoringCallTimestamp(c),
    }))
    .sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity));
  return (
    <div className="lv-strip" data-testid="ai-right-now">
      <Panel
        title="Right now"
        flush={rows.length > 0}
        right={
          <Pill tone={rows.length ? 'good' : 'mute'} dot>
            {`${rows.length} AI ${rows.length === 1 ? 'call' : 'calls'} in progress`}
          </Pill>
        }
      >
        {rows.length === 0 ? (
          <p className="lv-empty">No AI calls in progress.</p>
        ) : (
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr>
                  <th>Caller</th>
                  <th>Assistant / line</th>
                  <th>Status</th>
                  <th>Duration</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span className="lv-mono">{r.number || 'Number withheld'}</span>
                      {r.name ? <div className="lv-call">{r.name}</div> : null}
                    </td>
                    <td>
                      {r.assistant ? <b>{r.assistant}</b> : <span className="ab-muted">Assistant not named</span>}
                      {r.line ? <div className="lv-call lv-mono">{r.line}</div> : null}
                    </td>
                    <td>{r.status ? <Pill tone={STATUS_TONE[r.status.toLowerCase()] || 'mute'}>{r.status}</Pill> : <span className="ab-muted">With the AI</span>}</td>
                    <td>{r.since ? <Timer since={r.since} /> : <span className="ab-muted">Starting</span>}</td>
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

const AiLivePage = () => (
  <div className="ab-page">
    <PageHead title="AI conversations" live sub="Captain’s figures for today, and the AI calls in progress right now." />
    <TodayFigures />
    <RightNow />
    <Foot>
      The tiles count every chat and call an assistant handled today, from the Captain report. Right now lists the calls an assistant is on at
      this moment, from the live call feed; a call the AI has passed to a person leaves the list. Chats in progress are the “still open” chats above.
    </Foot>
  </div>
);

export default AiLivePage;
