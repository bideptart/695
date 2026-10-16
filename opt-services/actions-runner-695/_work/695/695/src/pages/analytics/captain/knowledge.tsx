import { fmtN } from '../kit/format';
import { EmptyState, FilterBar, Kpis, PageHead, Panel, Pill } from '../kit/ui';
import {
  CaptainDown,
  Loading,
  NoAssistants,
  ReportMissing,
  SettingsLink,
  useCaptainAssistants,
  useCaptainKnowledge,
  useCaptainReport,
} from '../data/captain-data';

interface ServerKnowledge {
  unanswered: number;
  different: number;
  gaps: { question: string; assistant: string; times: number }[];
  sources: { name: string; type: string; times: number }[];
}

const ServerView = ({ data }: { data: ServerKnowledge }) => {
  const gaps = Array.isArray(data.gaps) ? data.gaps : [];
  const sources = Array.isArray(data.sources) ? data.sources : [];
  return (
    <>
      <Kpis
        items={[
          { label: 'Unanswered questions', value: fmtN(data.unanswered), tone: data.unanswered ? 'warn' : '' },
          { label: 'Different questions', value: fmtN(data.different) },
          { label: 'Sources used', value: `${sources.filter((s) => s.times > 0).length} of ${sources.length}` },
          { label: 'Never used', value: fmtN(sources.filter((s) => !s.times).length), sub: 'safe to review or remove' },
        ]}
      />
      <div className="ab-cols2">
        <Panel title="Questions without an answer" flush>
          {gaps.length ? (
            <div className="ab-tw">
              <table className="ab-table">
                <thead><tr><th>Question</th><th>Assistant</th><th className="n">Times asked</th></tr></thead>
                <tbody>
                  {gaps.map((g) => (
                    <tr key={`${g.assistant}-${g.question}`}><td><b>{g.question}</b></td><td>{g.assistant}</td><td className="n">{fmtN(g.times)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No unanswered questions in this range" />
          )}
        </Panel>
        <Panel title="Most used sources" flush>
          {sources.length ? (
            <div className="ab-tw">
              <table className="ab-table">
                <thead><tr><th>Source</th><th>Type</th><th className="n">Times used</th></tr></thead>
                <tbody>
                  {sources.map((s) => (
                    <tr key={`${s.type}-${s.name}`}><td><b>{s.name}</b></td><td>{s.type}</td><td className="n">{s.times ? fmtN(s.times) : <Pill>Never</Pill>}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No source data in this range" />
          )}
        </Panel>
      </div>
    </>
  );
};

const AiKnowledgePage = () => {
  const report = useCaptainReport<ServerKnowledge>('captain-knowledge', 'knowledge');
  const { data, isPending } = useCaptainAssistants();
  const know = useCaptainKnowledge(report.on ? [] : data?.assistants || []);

  let body;
  if (report.on) {
    body = report.isPending ? <Loading /> : report.isError || !report.data ? <EmptyState title="Could not load this report">Try again in a moment.</EmptyState> : <ServerView data={report.data} />;
  } else if (isPending || (data?.assistants.length && know.isPending)) {
    body = <Loading />;
  } else if (!data || !data.reachable) {
    body = <CaptainDown />;
  } else if (!data.assistants.length) {
    body = <NoAssistants />;
  } else {
    const rows = know.data || [];
    const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((t, r) => t + f(r), 0);
    const empty = rows.filter((r) => (r.documents ?? 0) === 0 && (r.faqs ?? 0) === 0);
    body = (
      <>
        <Kpis
          items={[
            { label: 'Documents', value: fmtN(sum((r) => r.documents ?? 0)), sub: `${fmtN(sum((r) => r.processing))} still processing on page 1` },
            { label: 'FAQs', value: fmtN(sum((r) => r.faqs ?? 0)) },
            { label: 'Failed documents', value: fmtN(sum((r) => r.failed)), tone: sum((r) => r.failed) ? 'warn' : '', sub: 'could not be read' },
            { label: 'Assistants with no knowledge', value: fmtN(empty.length), tone: empty.length ? 'warn' : '', sub: 'no document and no FAQ' },
            { label: 'Unanswered questions', value: 'Needs report', sub: 'waits for the Captain report' },
          ]}
        />
        <div className="ab-cols3">
          <Panel title="What each assistant knows" flush>
            <div className="ab-tw">
              <table className="ab-table">
                <thead>
                  <tr><th>Assistant</th><th className="n">Documents</th><th className="n">Ready</th><th className="n">Processing</th><th className="n">Failed</th><th className="n">FAQs</th></tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.assistantId}>
                      <td><b>{r.assistantName}</b></td>
                      <td className="n">{r.documents == null ? <span className="ab-muted">Not loaded</span> : fmtN(r.documents)}</td>
                      <td className="n">{fmtN(r.ready)}</td>
                      <td className="n">{fmtN(r.processing)}</td>
                      <td className="n">{fmtN(r.failed)}</td>
                      <td className="n">{r.faqs == null ? <span className="ab-muted">Not loaded</span> : fmtN(r.faqs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel title="Questions without an answer">
            <ReportMissing title="Knowledge gaps are not recorded yet" />
          </Panel>
        </div>
        <p className="ab-small ab-muted" style={{ margin: 0 }}>
          Ready, processing and failed are counted on the first page of each assistant’s documents. Which sources are used in answers and which
          questions had no answer wait for the Captain report on the server.{' '}
          <SettingsLink to="/admin-settings/captain/documents">Open documents</SettingsLink>{' '}
          <SettingsLink to="/admin-settings/captain/faqs">Open FAQs</SettingsLink>
        </p>
      </>
    );
  }

  return (
    <div className="ab-page">
      <PageHead title="Knowledge gaps" sub="What Captain has to answer from, and the questions it could not answer." />
      <FilterBar interval={false} compare={false} />
      {body}
    </div>
  );
};

export default AiKnowledgePage;
