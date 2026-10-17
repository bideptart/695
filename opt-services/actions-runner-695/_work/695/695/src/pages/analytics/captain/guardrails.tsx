import { fmtN } from '../kit/format';
import { EmptyState, FilterBar, Kpis, PageHead, Panel } from '../kit/ui';
import { CaptainDown, Loading, NoAssistants, ReportUnreachable, SettingsLink, useCaptainAssistants, useCaptainReport } from '../data/captain-data';
import { ranged } from './parts';

interface ServerGuardrails {
  triggers: number;
  blocked: number;
  handed: number;
  rules: { what: string; did: string; assistant: string; times: number }[];
}

const ServerView = ({ data }: { data: ServerGuardrails }) => {
  const rules = Array.isArray(data.rules) ? data.rules : [];
  return (
    <>
      <Kpis
        items={[
          { label: 'Guardrail triggers', value: fmtN(data.triggers) },
          { label: 'Blocked answers', value: fmtN(data.blocked) },
          { label: 'Passed to a person', value: fmtN(data.handed) },
        ]}
      />
      <Panel title="By rule" flush>
        {rules.length ? (
          <div className="ab-tw">
            <table className="ab-table">
              <thead><tr><th>What happened</th><th>What Captain did</th><th>Assistant</th><th className="n">Times</th></tr></thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={`${r.assistant}-${r.what}-${r.did}`}><td><b>{r.what}</b></td><td>{r.did}</td><td>{r.assistant}</td><td className="n">{fmtN(r.times)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No guardrail triggers in this range" />
        )}
      </Panel>
    </>
  );
};

const AiGuardrailsPage = () => {
  const report = useCaptainReport<ServerGuardrails>('captain-guardrails', 'guardrails');
  const { data, isPending } = useCaptainAssistants();

  let body;
  if (!report.ready) {
    body = <Loading />;
  } else if (report.on) {
    body = report.isPending ? <Loading /> : report.isError || !report.data ? <EmptyState title="Could not load this report">Try again in a moment.</EmptyState> : <ServerView data={report.data} />;
  } else if (isPending) {
    body = <Loading />;
  } else if (!data || !data.reachable) {
    body = <CaptainDown />;
  } else if (!data.assistants.length) {
    body = <NoAssistants />;
  } else {
    const list = data.assistants;
    const rules = list.reduce((t, a) => t + a.guardrails.length, 0);
    const without = list.filter((a) => !a.guardrails.length);
    body = (
      <>
        {report.capsFailed ? <ReportUnreachable onRetry={report.retryCaps} /> : null}
        <Kpis
          items={[
            { label: 'Guardrail triggers', icon: 'shield', value: 'Not recorded', sub: ranged(report.rangeLabel, 'Captain does not log them') },
            { label: 'Guardrail rules', icon: 'list', value: fmtN(rules), sub: `set today, across ${list.length} assistants` },
            {
              label: 'Assistants without rules',
              icon: 'alert',
              value: fmtN(without.length),
              tone: without.length ? 'warn' : '',
              sub: without.length ? 'answer with no safety rules' : 'all have rules',
            },
            { label: 'Response guidelines', icon: 'note', value: fmtN(list.reduce((t, a) => t + a.response_guidelines.length, 0)), sub: 'set today' },
          ]}
        />
        <div className="ab-cols2">
          {list.map((a) => (
            <Panel key={a.id} title={a.name}>
              {a.guardrails.length ? (
                <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
                  {a.guardrails.map((g) => (
                    <li key={g} className="ab-small">{g}</li>
                  ))}
                </ul>
              ) : (
                <span className="ab-muted ab-small">No guardrails set for this assistant.</span>
              )}
            </Panel>
          ))}
        </div>
        <Panel title="When a rule stopped an answer">
          <EmptyState title="Rule triggers are not recorded" icon="alert">
            Guardrails are instructions the assistant is given with every reply; Captain does not check each answer against them afterwards, so
            there is no record of when one changed an answer. Nothing is shown rather than a guess.
          </EmptyState>
        </Panel>
        <p className="ab-small ab-muted" style={{ margin: 0 }}>
          These are the rules each assistant is configured with today. Counting when a rule fired needs Captain to check each answer against the
          rules and record the result, which it does not do yet. <SettingsLink to="/admin-settings/captain/guardrails">Edit guardrails</SettingsLink>
        </p>
      </>
    );
  }

  return (
    <div className="ab-page">
      <PageHead title="Guardrails" sub="The safety rules each assistant follows, and when they stopped an answer." />
      <FilterBar interval={false} />
      {body}
    </div>
  );
};

export default AiGuardrailsPage;
