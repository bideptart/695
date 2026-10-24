import VoiceCalls from '@/pages/admin-settings/captain/voice-calls';
import { HBars, StackBars } from '../kit/charts';
import { fmtN, fmtP, ofShare, pct } from '../kit/format';
import { EmptyState, FilterBar, Kpis, Meter, PageHead, Panel } from '../kit/ui';
import { useAnalyticsTargets } from '../data/targets';
import { Loading, ReportUnreachable, useCaptainAssistants, useCaptainReport } from '../data/captain-data';
import type { ServerAssistants } from './assistants';
import { Foot, count, dayRows, lengthOf, mergeReasons, ranged, sparkOf } from './parts';


/* The tiles, the calls chart and the per-number table come from the assistants
   report (counted on the server from every AI call); the line list and each
   line's call history underneath are the Captain screen itself. */
const CallFigures = ({ data, range, lines }: { data: ServerAssistants; range: string; lines: any[] }) => {
  /* The solved-by-AI goal, from Analytics › Settings. */
  const GOAL = useAnalyticsTargets().targets.captainSolvedGoalPct;
  const t = data.totals;
  const days = dayRows(data.by_day).map((d) => ({ ...d, other: Math.max(0, d.calls - d.calls_ai_resolved - d.calls_transferred) }));
  const reasons = mergeReasons(data.handover?.voice);
  const rows = Array.isArray(data.assistants) ? data.assistants : [];
  const byAssistant = new Map(rows.map((r) => [String(r.id), r]));
  const linesOf = (id: string) => lines.filter((l: any) => String(l?.assistant_id) === id).length;
  const table = lines.map((l: any) => ({ line: l, r: byAssistant.get(String(l?.assistant_id)), shared: linesOf(String(l?.assistant_id)) > 1 }));
  const solved = pct(t.calls_ai_resolved, t.calls);
  return (
    <>
      <Kpis
        items={[
          { label: 'AI calls', icon: 'phone', value: fmtN(t.calls), sub: ranged(range, 'answered by an assistant'), spark: sparkOf(days.map((d) => d.calls)) },
          {
            label: 'Solved by AI',
            icon: 'check',
            value: fmtP(solved, 0, 'No calls'),
            sub: ranged(range, `${count(t.calls_ai_resolved, 'call')}, goal ${GOAL}%`),
            tone: solved != null && solved < GOAL ? 'warn' : '',
          },
          {
            label: 'Transferred to a person',
            icon: 'transfer',
            value: fmtN(t.calls_transferred),
            sub: ranged(range, ofShare(t.calls_transferred, t.calls, 'of calls', 'no calls')),
          },
          { label: 'Hung up during AI', icon: 'hangup', value: fmtN(t.calls_no_exchange), sub: ranged(range, 'caller left before an answer') },
          {
            label: 'Avg call length',
            icon: 'clock',
            value: lengthOf(t.call_avg_seconds ?? t.call_median_seconds, 'No calls'),
            sub: ranged(range, t.call_median_seconds == null ? 'no typical length yet' : `typical ${lengthOf(t.call_median_seconds)}`),
          },
        ]}
      />
      {days.length > 1 ? (
        <Panel title="AI calls">
          <StackBars
            data={days}
            keys={[
              { key: 'calls_ai_resolved', label: 'Solved by AI' },
              { key: 'calls_transferred', label: 'Transferred' },
              { key: 'other', label: 'Hung up or never closed' },
            ]}
          />
        </Panel>
      ) : null}
      <div className="ab-cols3">
        <Panel title="By number" flush>
          {table.length ? (
            <div className="ab-tw">
              <table className="ab-table">
                <thead>
                  <tr>
                    <th>Number</th>
                    <th>Assistant</th>
                    <th className="n">Calls</th>
                    <th>Solved by AI</th>
                    <th className="n">Transferred</th>
                    <th className="n">Typical call</th>
                  </tr>
                </thead>
                <tbody>
                  {table.map(({ line, r, shared }) => (
                    <tr key={String(line?.id)}>
                      <td>
                        <span className="cap-mono">{String(line?.phone_number || 'No number')}</span>
                        <span className="cap-sub">{line?.enabled === false ? 'Switched off' : 'Answering'}</span>
                      </td>
                      <td>
                        {String(line?.assistant_name || r?.name || 'Assistant')}
                        {shared ? <span className="cap-sub">all of this assistant’s lines</span> : null}
                      </td>
                      <td className="n">{fmtN(r?.calls)}</td>
                      <td>{r?.calls ? <Meter value={pct(r.calls_ai_resolved, r.calls)} goal={GOAL} /> : <span className="ab-muted ab-small">No calls</span>}</td>
                      <td className="n">{fmtN(r?.calls_transferred)}</td>
                      <td className="n">{r?.calls ? lengthOf(r.call_median_seconds) : <span className="ab-muted">No calls</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No number is answered by an assistant" icon="phone">
              Connect a number to an assistant in Captain settings and its calls show here.
            </EmptyState>
          )}
        </Panel>
        <Panel title="Why calls were transferred">
          {reasons.length ? <HBars items={reasons} /> : <EmptyState title="No transfers in this range" />}
        </Panel>
      </div>
      <Foot>
        A call is solved by AI when it ended without a transfer after the caller and the AI both spoke; hung up means the caller left before that.
        {t.calls_unfinished ? ` ${count(t.calls_unfinished, 'call')} never closed.` : ''} A number shows the figures of the assistant that answers it.
      </Foot>
    </>
  );
};

/* Calls answered by Captain, line by line. Connecting or disconnecting a
   number stays in Settings; this page only reads. */
const AiVoicePage = () => {
  const report = useCaptainReport<ServerAssistants>('captain-reports', 'assistants');
  const { data } = useCaptainAssistants();

  let figures = null;
  if (!report.ready || report.isPending) figures = <Loading />;
  else if (report.on && report.data) figures = <CallFigures data={report.data} range={report.rangeLabel} lines={data?.voiceChannels || []} />;
  else if (report.on) figures = <EmptyState title="Could not load the call figures">Try again in a moment.</EmptyState>;
  else if (report.capsFailed) figures = <ReportUnreachable onRetry={report.retryCaps} />;

  return (
    <div className="ab-page">
      <PageHead title="Voice AI calls" sub="Phone calls answered by a Captain voice assistant, and what happened next." />
      <FilterBar interval={false} />
      {figures}
      <Panel title="Lines and their calls">
        <div className="cap-embed">
          <VoiceCalls analytics />
        </div>
      </Panel>
    </div>
  );
};

export default AiVoicePage;
