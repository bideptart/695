import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import TableManager from '@/components/custom/table-manager';
import { callList, ivrList } from '@/services/api';
import PerfStatCard from './stat-card';

const getSiteLabel = (site: unknown) => {
  if (typeof site !== 'string' || !site) return '—';
  try {
    return JSON.parse(site)?.label || '—';
  } catch {
    return '—';
  }
};

const FlowsTab = ({ selectedRange }: { selectedRange: { from: string; to: string } }) => {
  const FLOW_LIMIT = 200;
  const CALL_LIMIT = 200;

  const { data: flowsData } = useQuery({
    queryKey: ['performanceFlowsSummary'],
    queryFn: () => ivrList({ page: 1, limit: FLOW_LIMIT } as any),
    select: (res: any) => ({
      rows: res?.data?.data?.result?.rows || [],
      total: Number(res?.data?.data?.result?.totalItems ?? res?.data?.data?.result?.total ?? 0) || 0,
    }),
  });
  const flows = flowsData?.rows || [];
  const isFlowsSampled = (flowsData?.total || 0) > flows.length;

  const { data: rangeCallsData } = useQuery({
    queryKey: ['performanceFlowsRangeCalls', selectedRange.from, selectedRange.to],
    queryFn: () =>
      callList({
        page: 1,
        limit: CALL_LIMIT,
        filter_date: selectedRange,
      }),
    select: (res: any) => ({
      rows: res?.data?.data?.result?.rows || [],
      total: Number(res?.data?.data?.result?.totalItems ?? res?.data?.data?.result?.total ?? 0) || 0,
    }),
  });
  const rangeCalls = rangeCallsData?.rows || [];
  const isCallsSampled = (rangeCallsData?.total || 0) > rangeCalls.length;

  /* Joined by `forward_name` — the flow name the call itself carries — the
     same field the canonical Flow Performance report (reports/builders.ts
     flowPerformance()) already uses. This used to join on
     destination_number/via_did against a flow's `extension`; via_did is the
     DID the caller dialled, not a flow identifier (confirmed against
     reports/builders.ts:269, which groups by via_did for DNIS/per-number
     reporting — a different field entirely), so most entries went uncounted. */
  /* By flow uuid (forward_value) first: forward_name is cut to 25 characters
     at ingest. The name is the fallback for calls whose uuid matches no flow. */
  const { entriesByFlowName, entriesByFlowId } = useMemo(() => {
    const map: Record<string, number> = {};
    const byId: Record<string, number> = {};
    const flowIds = new Set(flows.map((f: any) => String(f?.uuid || '')).filter(Boolean));
    rangeCalls
      .filter((call: any) => String(call?.forward_type || '').toUpperCase() === 'IVR')
      .forEach((call: any) => {
        const id = String(call?.forward_value || '');
        if (id && flowIds.has(id)) {
          byId[id] = (byId[id] || 0) + 1;
          return;
        }
        const name = String(call?.forward_name || '').trim();
        if (!name) return;
        map[name] = (map[name] || 0) + 1;
      });
    return { entriesByFlowName: map, entriesByFlowId: byId };
  }, [rangeCalls, flows]);

  const siteEntries = useMemo(() => {
    const map: Record<string, number> = {};
    flows.forEach((flow: any) => {
      const site = getSiteLabel(flow?.site);
      map[site] = (map[site] || 0) + 1;
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [flows]);

  const columns = [
    { header: 'Flow', accessorKey: 'name' },
    { header: 'Extension', accessorKey: 'extension' },
    {
      header: 'Site',
      accessorKey: 'site',
      cell: ({ row }: any) => getSiteLabel(row.original?.site),
    },
    {
      header: 'Entries',
      accessorKey: 'entries',
      cell: ({ row }: any) => {
        const name = String(row.original?.name || '').trim();
        return (entriesByFlowId[String(row.original?.uuid || '')] ?? 0) + (entriesByFlowName[name] ?? 0);
      },
    },
  ];

  return (
    <div className="flex w-full flex-col gap-3 px-[22px] py-4">
      <p className="page-note">
        IVR call flows configured for this account. "Entries" counts calls routed through each
        flow's name over the selected date range — deeper per-path (which key was pressed,
        where callers dropped off) analytics aren't wired up yet.
        {isFlowsSampled ? ` Showing the first ${FLOW_LIMIT} flows.` : ''}
        {isCallsSampled
          ? ` Entries are counted from the most recent ${CALL_LIMIT} calls in this range — older calls aren't included.`
          : ''}
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <PerfStatCard label="Total flows" value={String(flows.length)} />
        <PerfStatCard
          label="Flows by site"
          value={siteEntries.length ? siteEntries[0][0] : '—'}
          sub={
            siteEntries.length
              ? siteEntries.map(([site, count]) => `${site}: ${count}`).join(' · ')
              : undefined
          }
        />
      </div>
      <TableManager
        columns={columns}
        fetcherKey="performanceFlowsList"
        fetcherFn={ivrList}
        emptyTablePlaceholder="No call flows configured"
        descriptionEmptyTable="IVR menus you create show up here."
      />
    </div>
  );
};

export default FlowsTab;
