import { useQuery } from '@tanstack/react-query';
import FlowsTab from '@/pages/performance/flows-tab';
import { callList, ivrList } from '@/services/api';
import { FilterBar, PageHead } from '../kit/ui';
import { useAnalyticsRange } from '../kit/range';
import { useExportRows } from '../kit/head-actions';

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
  const entries: Record<string, number> = {};
  (calls.data.rows as any[])
    .filter((c) => String(c?.forward_type || '').toUpperCase() === 'IVR')
    .forEach((c) => {
      const name = String(c?.forward_name || '').trim();
      if (name) entries[name] = (entries[name] || 0) + 1;
    });
  return (flows.data.rows as any[]).map((f) => {
    const name = String(f?.name || '').trim();
    return [name, String(f?.extension ?? ''), siteOf(f?.site), entries[name] ?? 0];
  });
};

const CcFlowsPage = () => {
  const range = useAnalyticsRange();
  useExportRows('call-flows', ['Flow', 'Extension', 'Site', 'Entries'], useFlowRows(range.value));
  return (
    <div className="ab-page">
      <PageHead saveView title="Call flows" sub="How calls moved through your call flows" />
      <FilterBar interval={false} />
      <FlowsTab selectedRange={range.value} />
    </div>
  );
};

export default CcFlowsPage;
