import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Download, ShieldCheck, Sparkles } from 'lucide-react';
import Loader from '@/components/custom/loader';
import { downloadCsv } from '@/lib/csv-download';
import { getAiQualityReport } from '@/services/api';
import PerfStatCard from '../stat-card';

type Range = { from: string; to: string };
type QualityRow = {
  call_uuid: string;
  agent_uuid?: string;
  occurred_at?: string;
  agent_name?: string;
  contact?: string;
  issue_resolved?: boolean | null;
  policy_adherence?: boolean | null;
  factual_consistency?: boolean | null;
  escalation_needed?: boolean | null;
  sentiment?: string;
  predicted_csat?: number | null;
  tags?: string[];
  confidence?: number | null;
};

const unwrap = (response: any) => response?.data?.data?.result ?? response?.data?.result ?? {};
const yesNo = (value: boolean | null | undefined) => value == null ? '—' : value ? 'Yes' : 'No';
const percent = (value: unknown) => Number.isFinite(Number(value)) ? `${Math.round(Number(value))}%` : '—';
/* evaluated_at comes back as an ISO string; a null confidence is unknown, not 0%. */
const when = (value: unknown) => {
  const d = value ? new Date(String(value)) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
};
const conf = (value: unknown) => (value === null || value === undefined || value === '' ? '—' : percent(Number(value) * 100));
const score = (value: unknown) => Number.isFinite(Number(value)) ? `${Number(value).toFixed(1)} / 4` : '—';

const columnsFor = (reportId: string): { head: string[]; cells: (row: QualityRow) => (string | number)[] } => {
  const common = (row: QualityRow) => [when(row.occurred_at), row.call_uuid || '—', row.agent_name || 'Unassigned'];
  if (reportId === 'ai-sentiment-csat') return {
    head: ['Evaluated', 'Interaction', 'Agent', 'Sentiment', 'Predicted CSAT (0–4)', 'Confidence'],
    cells: (row) => [...common(row), row.sentiment || '—', score(row.predicted_csat), conf(row.confidence)],
  };
  if (reportId === 'ai-escalation-risk') return {
    head: ['Evaluated', 'Interaction', 'Agent', 'Escalation needed', 'Issue resolved', 'Confidence'],
    cells: (row) => [...common(row), yesNo(row.escalation_needed), yesNo(row.issue_resolved), conf(row.confidence)],
  };
  if (reportId === 'ai-policy-consistency') return {
    head: ['Evaluated', 'Interaction', 'Agent', 'Evidenced policy followed', 'Factually consistent', 'Confidence'],
    cells: (row) => [...common(row), yesNo(row.policy_adherence), yesNo(row.factual_consistency), conf(row.confidence)],
  };
  if (reportId === 'ai-interaction-tags') return {
    head: ['Evaluated', 'Interaction', 'Agent', 'AI tags', 'Sentiment', 'Confidence'],
    cells: (row) => [...common(row), (row.tags || []).join(', ') || '—', row.sentiment || '—', conf(row.confidence)],
  };
  return {
    head: ['Evaluated', 'Interaction', 'Agent', 'Resolved', 'Evidenced policy', 'Consistent', 'Escalation', 'Sentiment', 'Predicted CSAT (0–4)'],
    cells: (row) => [...common(row), yesNo(row.issue_resolved), yesNo(row.policy_adherence), yesNo(row.factual_consistency), yesNo(row.escalation_needed), row.sentiment || '—', score(row.predicted_csat)],
  };
};

const AiQualityReport = ({ selectedRange, reportId }: { selectedRange: Range; reportId: string }) => {
  const query = useQuery({
    queryKey: ['aiQualityReport', selectedRange],
    queryFn: () => getAiQualityReport({ date_from: selectedRange.from, date_to: selectedRange.to }),
    select: unwrap,
  });
  const rows: QualityRow[] = Array.isArray(query.data?.rows) ? query.data.rows : [];
  const summary = query.data?.summary || {};
  const table = useMemo(() => columnsFor(reportId), [reportId]);
  const csvRows = useMemo(() => rows.map(table.cells), [rows, table]);
  /* With nothing evaluated the summary sends 0 for every share: that is not a
     score of 0%, so the tiles say nothing was measured. */
  const evaluated = Number(summary.evaluated) || rows.length;
  const judged = (text: string) => (evaluated ? text : 'Not measured');
  const judgedSub = evaluated ? `of ${evaluated} judged ${evaluated === 1 ? 'call' : 'calls'}` : 'No AI-scored calls';

  if (query.isPending) return <div style={{ display: 'flex', justifyContent: 'center', padding: 48 }}><Loader variant="blue" size="md" /></div>;
  if (query.isError) return (
    <div className="panel-card"><div className="pc-body" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', color: 'var(--crit)' }}>
      <AlertTriangle size={18} /><div><strong>AI Quality data could not be loaded.</strong><div style={{ marginTop: 4, color: 'var(--ink-3)' }}>The reporting service may not be configured yet. No scores have been invented.</div></div>
    </div></div>
  );

  return <>
    <div className="grid4">
      <PerfStatCard label="Evaluated interactions" value={String(evaluated)} sub={evaluated ? 'judged by AI in these dates' : 'No AI-scored calls in these dates'} />
      <PerfStatCard label="Resolved" value={judged(percent(summary.issue_resolved_pct))} sub={judgedSub} />
      <PerfStatCard label="Evidenced policy followed" value={judged(percent(summary.policy_adherence_pct))} sub={judgedSub} />
      <PerfStatCard
        label="Predicted CSAT"
        value={judged(score(summary.avg_predicted_csat))}
        sub={evaluated ? `of ${evaluated} judged ${evaluated === 1 ? 'call' : 'calls'} · 0 = very dissatisfied, 4 = very satisfied` : judgedSub}
      />
    </div>
    <div className="panel-card">
      <div className="pc-head"><h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Sparkles size={16} />AI Quality</h3>
        <button type="button" className="btn ghost sm" disabled={!rows.length} onClick={() => downloadCsv(`${reportId}_${selectedRange.from}_${selectedRange.to}`, table.head, csvRows)}><Download size={14} />Export CSV</button>
      </div>
      <div className="pc-body tight">
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', margin: '10px 0', padding: '9px 12px', border: '1px solid var(--accent-edge)', borderRadius: 'var(--r)', background: 'var(--accent-wash)', color: 'var(--accent-ink)', fontSize: 11.5 }}>
          <ShieldCheck size={14} /><span>Scores are generated from stored interaction evidence. Low-confidence results remain visible for supervisor review and are never treated as confirmed facts.</span>
        </div>
        <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', minWidth: 'max-content', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead><tr style={{ borderBottom: '1px solid var(--line)' }}>{table.head.map((heading) => <th key={heading} style={{ padding: '8px 12px', textAlign: 'left', fontSize: 10, textTransform: 'uppercase', letterSpacing: '.09em', color: 'var(--ink-4)' }}>{heading}</th>)}</tr></thead>
          <tbody>{rows.length ? csvRows.map((row, i) => <tr key={rows[i]?.call_uuid || i} style={{ borderBottom: '1px solid var(--line-2)' }}>{row.map((cell, j) => <td key={j} style={{ padding: '8px 12px', whiteSpace: 'nowrap', fontWeight: j === 0 ? 700 : 500, color: j === 0 ? 'var(--ink)' : 'var(--ink-2)' }}>{cell}</td>)}</tr>) : <tr><td colSpan={table.head.length} style={{ padding: 32, textAlign: 'center', color: 'var(--ink-4)' }}>No evaluated interactions in this range</td></tr>}</tbody>
        </table></div>
      </div>
    </div>
  </>;
};

export default AiQualityReport;
