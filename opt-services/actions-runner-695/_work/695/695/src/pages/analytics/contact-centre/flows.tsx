import { useQuery } from '@tanstack/react-query';
import FlowsTab from '@/pages/performance/flows-tab';
import { callList, ivrList } from '@/services/api';
import { HBars } from '../kit/charts';
import { fmtN, fmtP, pct } from '../kit/format';
import { EmptyState, FilterBar, Kpis, PageHead, Panel, SampleNote } from '../kit/ui';
import { navLabel } from '../nav';
import { useAnalyticsRange } from '../kit/range';
import { useExportRows } from '../kit/head-actions';
import './kpi.css';

const siteOf = (site: unknown) => {
  if (typeof site !== 'string' || !site) return '';
  try {
    return String(JSON.parse(site)?.label || '');
  } catch {
    return '';
  }
};

/* The flows and the entries the screen below counts, from the same two
   requests (same keys, shared cache), offered for Export. Entries are counted
   the way the screen counts them: by flow name, from the latest 200 calls. */
const useFlowRows = (selectedRange: { from: string; to: string }) => {
  const flows = useQuery({
    queryKey: ['performanceFlowsSummary'],
    queryFn: () => ivrList({ page: 1, limit: 200 } as any),
    select: (res: any) => ({
      rows: res?.data?.data?.result?.rows || [],
      total: Number(res?.data?.data?.result?.totalItems ?? res?.data?.data?.result?.total ?? 0) || 0,
    }),
  });
  const calls = useQuery({
    queryKey: ['performanceFlowsRangeCalls', selectedRange.from, selectedRange.to],
    queryFn: () => callList({ page: 1, limit: 200, filter_date: selectedRange }),
    select: (res: any) => ({
      rows: res?.data?.data?.result?.rows || [],
      total: Number(res?.data?.data?.result?.totalItems ?? res?.data?.data?.result?.total ?? 0) || 0,
    }),
  });
  if (!flows.data || !calls.data) return null;
  /* A call names its flow by uuid (forward_value); forward_name is cut to 25
     characters at ingest, so the name is only the fallback for calls whose
     uuid matches no flow. */
  const flowIds = new Set((flows.data.rows as any[]).map((f) => String(f?.uuid || '')).filter(Boolean));
  const entries: Record<string, number> = {};
  const byId: Record<string, number> = {};
  const ivrCalls = (calls.data.rows as any[]).filter((c) => String(c?.forward_type || '').toUpperCase() === 'IVR');
  ivrCalls.forEach((c) => {
    const id = String(c?.forward_value || '');
    if (id && flowIds.has(id)) {
      byId[id] = (byId[id] || 0) + 1;
      return;
    }
    const name = String(c?.forward_name || '').trim();
    if (name) entries[name] = (entries[name] || 0) + 1;
  });
  const rows = (flows.data.rows as any[]).map((f) => {
    const name = String(f?.name || '').trim();
    const n = (byId[String(f?.uuid || '')] ?? 0) + (entries[name] ?? 0);
    return [name, String(f?.extension ?? ''), siteOf(f?.site), n] as [string, string, string, number];
  });
  return {
    rows,
    flowCount: flows.data.total || rows.length,
    callsRead: calls.data.rows.length as number,
    callsTotal: calls.data.total,
    ivrCalls: ivrCalls.length,
  };
};

/* The headline row and the "Entries by flow" card, as in the prototype, from
   the same two answers the screen below counts (no extra request). Key
   presses and drop-off per flow are not recorded anywhere yet, so the
   prototype's "what callers pressed" and "Completed / Dropped" are left out. */
const FlowsSummary = ({ data }: { data: ReturnType<typeof useFlowRows> }) => {
  if (!data) return null;
  const used = data.rows.filter((r) => r[3] > 0);
  const top = [...used].sort((a, b) => b[3] - a[3]).slice(0, 8);
  const sampled = data.callsTotal > data.callsRead;
  return (
    <div className="cck-block" data-testid="cc-flows-summary">
      <Kpis
        items={[
          {
            label: 'Entries',
            icon: 'route',
            value: fmtN(data.ivrCalls),
            sub: sampled ? `in the latest ${fmtN(data.callsRead)} calls` : 'calls that entered a flow',
          },
          {
            label: 'Share of calls',
            icon: 'phone',
            value: fmtP(pct(data.ivrCalls, data.callsRead), 0),
            /* The call list leaves extension-to-extension calls out, so the count says so (Calls & numbers counts them). */
            sub: sampled ? `of the latest ${fmtN(data.callsRead)} calls, internal not counted` : `of ${fmtN(data.callsRead)} calls in the range, internal not counted`,
          },
          {
            label: 'Busiest flow',
            icon: 'trend',
            value: top[0] ? top[0][0] : 'None yet',
            sub: top[0] ? `${fmtN(top[0][3])} entries` : 'no call entered a flow',
          },
          {
            label: 'Flows in use',
            icon: 'check',
            value: `${fmtN(used.length)} of ${fmtN(data.flowCount)}`,
            sub: `${fmtN(data.rows.length - used.length)} with no entries`,
          },
        ]}
      />
      <Panel title="Entries by flow" right={sampled ? <SampleNote shown={data.callsRead} total={data.callsTotal} /> : null}>
        {top.length ? (
          <HBars items={top.map((r) => ({ label: r[0], value: r[3] }))} />
        ) : (
          <EmptyState title="No call entered a flow in this range" icon="route">
            A call is counted here when a number or a queue sends it to one of your IVR menus.
          </EmptyState>
        )}
      </Panel>
    </div>
  );
};

const CcFlowsPage = () => {
  const range = useAnalyticsRange();
  const data = useFlowRows(range.value);
  useExportRows('call-flows', ['Flow', 'Extension', 'Site', 'Entries'], data ? data.rows : null);
  return (
    <div className="ab-page">
      <PageHead saveView title={navLabel('cc-flows')} sub="How callers moved through your IVR menus" />
      <FilterBar interval={false} />
      <FlowsSummary data={data} />
      <FlowsTab selectedRange={range.value} />
    </div>
  );
};

export default CcFlowsPage;
