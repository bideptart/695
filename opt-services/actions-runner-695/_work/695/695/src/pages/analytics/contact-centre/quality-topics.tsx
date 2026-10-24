import { Link } from 'react-router-dom';
import { sharePct, topicName, useAiTopics } from '../data/gap-reports';
import { HBars } from '../kit/charts';
import { fmtN, fmtP } from '../kit/format';
import { useExportRows } from '../kit/head-actions';
import { useAnalyticsRange } from '../kit/range';
import { Kpis, Panel, Pill, SkelBlock } from '../kit/ui';
import { personPath } from '../people/links';

/* Quality › Topics, from the AI topics report ("ai-topics", ai/report/topics):
   what calls were about, from the AI recaps and quality evaluations (intent,
   keywords, tags), for the page's dates and the viewer's scope, with the top
   topics of each agent. Only calls that have a recap are counted, and the
   page says so. Without the report the tab keeps the live AI wallboard alone. */

const sentimentPill = (v: number | null | undefined) => {
  if (v == null || !Number.isFinite(Number(v))) return <span className="ab-muted">Not measured</span>;
  const n = Number(v);
  return <Pill tone={n > 0.15 ? 'good' : n < -0.15 ? 'crit' : 'mute'}>{n.toFixed(2)}</Pill>;
};

export const TopicsReport = () => {
  const range = useAnalyticsRange();
  const t = useAiTopics(range.body);
  const rows = t.data?.rows || [];
  const agents = t.data?.by_agent || [];
  useExportRows(
    'ai-topics',
    ['Topic', 'Calls', 'Share %', 'Average sentiment'],
    t.isPending || !t.on ? null : rows.map((r) => [r.topic, Number(r.calls) || 0, sharePct(r.share) == null ? '' : sharePct(r.share)!.toFixed(1), r.avg_sentiment ?? '']),
  );
  if (!t.on) return null;
  if (t.isPending) return <SkelBlock rows={4} label="Loading topics…" />;
  if (t.isError) return <p className="ab-muted">The topics report could not be read. Try again in a moment.</p>;
  const measured = Number(t.data?.measured_calls) || 0;
  return (
    <>
      <Kpis
        items={[
          { label: 'Calls with a recap', icon: 'brain', value: fmtN(measured), sub: 'the calls these topics come from' },
          { label: 'Topics', icon: 'list', value: fmtN(rows.length) },
          { label: 'Top topic', value: rows[0]?.topic || 'None', sub: rows[0] ? `${fmtN(rows[0].calls)} calls` : '' },
          { label: 'Agents with topics', icon: 'users', value: fmtN(agents.length) },
        ]}
      />
      <div className="ab-cols2">
        <Panel title="What calls were about" right={<Pill tone="ai">AI-generated · check before acting</Pill>}>
          {rows.length ? <HBars items={rows.slice(0, 10).map((r) => ({ label: r.topic, value: Number(r.calls) || 0 }))} /> : <p className="ab-muted" style={{ margin: 0 }}>No calls with an AI recap in these dates.</p>}
        </Panel>
        <Panel title="Topics" flush>
          {rows.length ? (
            <div className="ab-tw">
              <table className="ab-table" data-testid="quality-topics">
                <thead>
                  <tr>
                    <th>Topic</th>
                    <th className="n">Calls</th>
                    <th className="n">Share</th>
                    <th>Sentiment</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 20).map((r) => (
                    <tr key={r.topic}>
                      <td>{r.topic}</td>
                      <td className="n">{fmtN(r.calls)}</td>
                      <td className="n">{sharePct(r.share) == null ? '' : fmtP(sharePct(r.share))}</td>
                      <td>{sentimentPill(r.avg_sentiment)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
              No topics.
            </p>
          )}
        </Panel>
      </div>
      <Panel title="Top topics by agent" flush>
        {agents.length ? (
          <div className="ab-tw">
            <table className="ab-table" data-testid="quality-topics-agents">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th className="n">Calls</th>
                  <th>Top topics</th>
                </tr>
              </thead>
              <tbody>
                {agents.slice(0, 50).map((a) => (
                  <tr key={a.user_uuid}>
                    <td>
                      <Link className="ab-plink" to={personPath(a.user_uuid, 'quality')}>
                        <b>{a.name || 'A colleague'}</b>
                      </Link>
                    </td>
                    <td className="n">{fmtN(a.calls)}</td>
                    <td className="ab-small">{(a.top_topics || []).map(topicName).filter(Boolean).slice(0, 4).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
            No topics by agent yet.
          </p>
        )}
      </Panel>
      <p className="ab-small ab-muted" style={{ margin: 0 }}>
        From the AI topics report (ai/report/topics): the intent of each AI recap and the tags of each quality evaluation. Only the {fmtN(measured)} calls
        that have a recap are counted; calls without one are not in these figures. A call can have several topics, so shares can add up to more than
        100%. Sentiment runs from -1 (negative) to 1 (positive). The live AI wallboard follows.
      </p>
    </>
  );
};
