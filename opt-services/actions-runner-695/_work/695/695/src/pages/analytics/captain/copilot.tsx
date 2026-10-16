import { useAnalyticsAccess } from '../access';
import { fmtN, pct } from '../kit/format';
import { EmptyState, FilterBar, Kpis, Meter, PageHead, Panel } from '../kit/ui';
import { Loading, SettingsLink, useCaptainReport } from '../data/captain-data';

interface ServerCopilot {
  shown: number;
  used: number;
  rewrites: number;
  questions: number;
  saved_seconds: number | null;
  people: { name: string; shown: number; used: number; rewrites: number; questions: number }[];
}

const AiCopilotPage = () => {
  const { isAgent } = useAnalyticsAccess();
  const report = useCaptainReport<ServerCopilot>('captain-copilot', 'copilot');

  let body;
  if (!report.on) {
    body = (
      <EmptyState title="Copilot use is not counted yet" icon="brain">
        Copilot suggests replies, rewrites text and answers questions from the knowledge base while people work in the Inbox and on calls.
        How often each person uses it needs the Captain report on the server, so nothing is shown here until it is installed.
        <span style={{ display: 'block', marginTop: 10 }}>
          <SettingsLink to="/admin-settings/captain/settings">Open Captain settings</SettingsLink>
        </span>
      </EmptyState>
    );
  } else if (report.isPending) {
    body = <Loading />;
  } else if (report.isError || !report.data) {
    body = <EmptyState title="Could not load this report">Try again in a moment.</EmptyState>;
  } else {
    const d = report.data;
    const people = Array.isArray(d.people) ? d.people : [];
    body = (
      <>
        <Kpis
          items={[
            { label: 'Suggestions shown', value: fmtN(d.shown) },
            { label: 'Suggestions used', value: fmtN(d.used), sub: `${(pct(d.used, d.shown) ?? 0).toFixed(0)}% accepted` },
            { label: 'Rewrites', value: fmtN(d.rewrites) },
            { label: 'Questions asked', value: fmtN(d.questions) },
          ]}
        />
        <Panel title={isAgent ? 'My use' : 'By person'} flush>
          {people.length ? (
            <div className="ab-tw">
              <table className="ab-table">
                <thead><tr><th>Person</th><th className="n">Shown</th><th className="n">Used</th><th>Accepted</th><th className="n">Rewrites</th><th className="n">Questions</th></tr></thead>
                <tbody>
                  {people.map((p) => (
                    <tr key={p.name}>
                      <td><b>{p.name}</b></td><td className="n">{fmtN(p.shown)}</td><td className="n">{fmtN(p.used)}</td>
                      <td><Meter value={pct(p.used, p.shown)} goal={50} /></td>
                      <td className="n">{fmtN(p.rewrites)}</td><td className="n">{fmtN(p.questions)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No Copilot use in this range" />
          )}
        </Panel>
      </>
    );
  }

  return (
    <div className="ab-page">
      <PageHead
        title={isAgent ? 'My Copilot' : 'Copilot for agents'}
        sub="How people use Captain Copilot while they work: suggested replies, rewrites and questions to the knowledge base."
      />
      <FilterBar interval={false} />
      {body}
    </div>
  );
};

export default AiCopilotPage;
