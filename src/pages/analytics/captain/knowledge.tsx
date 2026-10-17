import { useAnalyticsAccess } from '../access';
import { fmtN } from '../kit/format';
import { EmptyState, FilterBar, Kpis, PageHead, Panel, Pill } from '../kit/ui';
import {
  CaptainDown,
  Loading,
  NoAssistants,
  type KnowledgeRow,
  ReportMissing,
  ReportUnreachable,
  SettingsLink,
  sinceLabel,
  useCaptainAssistants,
  useCaptainKnowledge,
  useCaptainReport,
} from '../data/captain-data';
import { Foot, ranged } from './parts';

interface ServerKnowledge {
  measured_since: string | null;
  turns: number;
  checked: number;
  unanswered: number;
  unanswered_handed: number;
  different: number;
  answered_from_kb: number;
  by_channel: { channel: string; turns: number; unanswered: number }[];
  gaps: { question: string; assistant: string | null; times: number; handed: number; channels: string[]; last_at: string | null }[];
  sources: { name: string; type: string; assistant: string | null; times: number }[];
  documents_total: number;
  documents_used: number;
}

const CHANNEL: Record<string, string> = { website: 'Chat', voice: 'Voice' };

const ServerView = ({ data, range, inventory, canEdit }: { data: ServerKnowledge; range: string; inventory: KnowledgeRow[]; canEdit: boolean }) => {
  const gaps = Array.isArray(data.gaps) ? data.gaps : [];
  const sources = Array.isArray(data.sources) ? data.sources : [];
  const used = new Set(sources.map((s) => `${s.assistant || ''}|${s.name}`));
  /* Documents nobody's answer came from: on the first page of each assistant's list. */
  const never = inventory.flatMap((r) =>
    r.names.filter((d) => d.status === 'ready' && !used.has(`${r.assistantName}|${d.name}`)).map((d) => ({ name: d.name, assistant: r.assistantName })),
  );
  const faqs = inventory.reduce((t, r) => t + (r.faqs ?? 0), 0);
  const sourceRows = [
    ...sources.map((s) => ({ key: `${s.type}-${s.assistant}-${s.name}`, name: s.name, type: s.type === 'document' ? 'Document' : 'FAQ', assistant: s.assistant, times: s.times })),
    ...never.map((d) => ({ key: `never-${d.assistant}-${d.name}`, name: d.name, type: 'Document', assistant: d.assistant, times: 0 })),
  ];
  return (
    <>
      <Kpis
        items={[
          {
            label: 'Unanswered questions',
            icon: 'alert',
            value: fmtN(data.unanswered),
            tone: data.unanswered ? 'warn' : '',
            sub: ranged(range, `of ${fmtN(data.checked)} questions checked`),
          },
          { label: 'Different questions', icon: 'list', value: fmtN(data.different), sub: ranged(range, 'among the unanswered') },
          {
            label: 'Answered from knowledge',
            icon: 'book',
            value: fmtN(data.answered_from_kb),
            sub: ranged(range, `${fmtN(data.unanswered_handed)} handed over for lack of an answer`),
          },
          {
            label: 'Sources used',
            icon: 'check',
            value: `${fmtN(data.documents_used)} of ${fmtN(data.documents_total)}`,
            sub: ranged(range, `documents; ${fmtN(faqs)} FAQs in all`),
          },
          { label: 'Never used', icon: 'note', value: fmtN(Math.max(0, (data.documents_total || 0) - (data.documents_used || 0))), sub: ranged(range, 'documents to review or remove') },
        ]}
      />
      <div className="ab-cols2">
        <Panel title="Questions without an answer" flush>
          {gaps.length ? (
            <div className="ab-tw">
              <table className="ab-table">
                <thead>
                  <tr>
                    <th>Question</th>
                    <th>Assistant</th>
                    <th>Where</th>
                    <th className="n">Times asked</th>
                    <th className="n">Handed over</th>
                    {canEdit ? <th aria-label="Add an FAQ" /> : null}
                  </tr>
                </thead>
                <tbody>
                  {gaps.map((g) => (
                    <tr key={`${g.assistant}-${g.question}`}>
                      <td><b>{g.question}</b></td>
                      <td>{g.assistant || <span className="ab-muted">Not recorded</span>}</td>
                      <td>{(g.channels || []).map((c) => CHANNEL[c] || c).join(', ')}</td>
                      <td className="n">{fmtN(g.times)}</td>
                      <td className="n">{fmtN(g.handed)}</td>
                      {canEdit ? (
                        <td>
                          <SettingsLink to="/admin-settings/captain/faqs">Add FAQ</SettingsLink>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No unanswered questions in this range" />
          )}
        </Panel>
        <Panel title="Most used sources" flush>
          {sourceRows.length ? (
            <div className="ab-tw">
              <table className="ab-table">
                <thead><tr><th>Source</th><th>Type</th><th>Assistant</th><th className="n">Times used</th></tr></thead>
                <tbody>
                  {sourceRows.map((s) => (
                    <tr key={s.key}>
                      <td><b>{s.name}</b></td>
                      <td>{s.type}</td>
                      <td>{s.assistant || <span className="ab-muted">Not recorded</span>}</td>
                      <td className="n">{s.times ? fmtN(s.times) : <Pill>Never</Pill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No answers came from the knowledge base in this range" />
          )}
        </Panel>
      </div>
      <Foot>
        {sinceLabel(data.measured_since)}. A question is unanswered when the assistant searched its knowledge base and nothing came close, or it handed
        the chat over while nothing matched. Greetings and small talk are not searched, so they are not counted. Never used lists ready documents on the
        first page of each assistant’s list that no answer came from.
      </Foot>
    </>
  );
};

const AiKnowledgePage = () => {
  const report = useCaptainReport<ServerKnowledge>('captain-knowledge', 'knowledge');
  const { data, isPending } = useCaptainAssistants();
  const { reach } = useAnalyticsAccess();
  const know = useCaptainKnowledge(report.ready ? data?.assistants || [] : []);

  let body;
  if (!report.ready) {
    body = <Loading />;
  } else if (report.on) {
    body = report.isPending ? (
      <Loading />
    ) : report.isError || !report.data ? (
      <EmptyState title="Could not load this report">Try again in a moment.</EmptyState>
    ) : (
      <ServerView data={report.data} range={report.rangeLabel} inventory={know.data || []} canEdit={reach === 'company'} />
    );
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
        {report.capsFailed ? <ReportUnreachable onRetry={report.retryCaps} /> : null}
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
