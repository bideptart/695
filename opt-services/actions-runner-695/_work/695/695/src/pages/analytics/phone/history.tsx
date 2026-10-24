import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useCompanyFeatures } from '@/hooks/rbac';
import { callInboundList, localCallList } from '@/services/api';
import type { ReportRange } from '@/pages/reports/report-range';
import { passesFeatureGate } from '@/lib/feature-gate';
import { useAnalyticsAccess } from '../access';
import { TabBar } from '../kit/ui';
import { ReportTabsSlot, ReportTopSlot } from '@/pages/reports/reports-content-layout';
import { ReportRangeControlContext } from '@/pages/reports/report-range';
import { useAnalyticsRange } from '../kit/range';
import { liveRefreshFor } from '../speed';
import { HistoryKpis, useCallHistoryStats } from './record-kpis';
import { useSearchParams } from 'react-router-dom';
import CallHistory from '@/pages/reports/call-logs/call-history';
import Inbound from '@/pages/reports/call-logs/inbound';
import Outbound from '@/pages/reports/call-logs/outbound';
import LocalCallList from '@/pages/reports/call-logs/local-call-list';
import Voicemail from '@/pages/reports/call-logs/voicemail';
import CallRecording from '@/pages/reports/call-logs/call-recording';

const TABS = ['all', 'in', 'out', 'missed', 'internal', 'voicemail'] as const;

/* Every call, cut by direction. Each tab is today's working screen and draws
   its own title bar (ReportsPageLayout); the tab row is handed to that bar so
   it sits under the title. The tabs carry the call list's own counts for the
   dates the screen shows, as the prototype's do. Received, Missed and All draw
   their own count cards; the other tabs get the same totals as a KPI row. */

/* Tabs whose screen has no count cards of its own. Internal is left out: the
   call totals do not count internal calls. */
const KPI_TABS = new Set(['out', 'voicemail', 'rec']);

/**
 * How many rows a tab's own list holds for the dates, from the list itself
 * (one row asked for, the server's total read). Received and Internal count
 * this way: the call totals' inbound_calls is answered incoming calls only,
 * while Received lists every incoming call, and the totals leave internal
 * calls out. The same request shape the tab's screen sends, so the number on
 * the tab is the number of rows under it.
 */
const useListTotal = (key: string, fetcher: (body: any) => Promise<any>, range: ReportRange, extra: Record<string, unknown> = {}) =>
  useQuery({
    queryKey: ['callHistoryTabTotal', key, range.from, range.to, range.timezone],
    queryFn: () =>
      fetcher({
        page: 1,
        limit: 1,
        ...extra,
        filter_date: { from: range.from, to: range.to, timezone: range.timezone },
      }),
    select: (res: any) => {
      const result = res?.data?.data?.result;
      const total = result?.totalItems ?? result?.total;
      return total === undefined || total === null ? undefined : Number(total) || 0;
    },
    enabled: Boolean(range.from && range.to),
    retry: false,
    ...liveRefreshFor(range.from, range.to),
  });

const BROWSER_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const PhoneHistoryPage = () => {
  const { features, companyFeatures, IS_ADMIN } = useCompanyFeatures();
  const { isAgent } = useAnalyticsAccess();
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab') as (typeof TABS)[number] | null;
  const tab = raw && TABS.includes(raw) ? raw : 'all';

  /* The same permission the old router checked before listing recordings. */
  const canListen = useMemo(
    () => passesFeatureGate({ permission: 'reports.action.call_recording_listen' }, { features, companyFeatures, IS_ADMIN }),
    [features, companyFeatures, IS_ADMIN],
  );
  const rec = params.get('rec') === '1' && canListen;
  /* The dates are the page's (?range=, 7 days unless the address says
     otherwise): every tab's screen reads and sets them, so a saved view or a
     link reopens on the same dates and a tab change keeps them. */
  const pageRange = useAnalyticsRange('7d');
  const rangeControl = { dropdownVal: pageRange.dropdownVal, setDropdownVal: pageRange.setDropdownVal };
  const stats = useCallHistoryStats(pageRange.value);
  const count = (key: string) => {
    const v = stats.data?.[key];
    return v === undefined || v === null ? undefined : Number(v) || 0;
  };
  const receivedTotal = useListTotal('in', callInboundList, pageRange.value, { filter: [], timezone: BROWSER_ZONE });
  const internalTotal = useListTotal('internal', localCallList, pageRange.value);

  const tabs: { key: string; label: string; count?: number; hint?: string }[] = [
    { key: 'all', label: isAgent ? 'All my calls' : 'All calls', count: count('total_calls') },
    { key: 'in', label: 'Received', count: receivedTotal.data, hint: 'Calls from outside numbers' },
    { key: 'out', label: 'Made', count: count('outbound_calls'), hint: 'Calls to outside numbers' },
    { key: 'missed', label: 'Missed', count: count('missed_calls') },
    { key: 'internal', label: 'Internal', count: internalTotal.data, hint: 'Calls between two extensions of your company (extension to extension)' },
    { key: 'voicemail', label: 'Voicemail', count: count('voicemail') },
  ];
  if (canListen) tabs.push({ key: 'rec', label: 'Recordings' });

  const current = rec ? 'rec' : tab;
  const choose = (key: string) => {
    const p = new URLSearchParams(params);
    p.delete('tab');
    p.delete('rec');
    if (key === 'rec') p.set('rec', '1');
    else if (key !== 'all') p.set('tab', key);
    setParams(p, { replace: true });
  };

  let body;
  switch (current) {
    case 'rec':
      body = <CallRecording />;
      break;
    case 'in':
      body = <Inbound />;
      break;
    case 'out':
      body = <Outbound />;
      break;
    case 'internal':
      body = <LocalCallList />;
      break;
    case 'voicemail':
      body = <Voicemail />;
      break;
    case 'missed':
      /* The call list has Missed as a built-in filter, so open it there. The key
         restarts it with that filter when the tab changes. */
      body = (
        <CallHistory
          key="missed"
          initialActiveTab="Missed Calls"
          initialFilters={[{ key: 'direction', value: 'Missed' }]}
        />
      );
      break;
    default:
      body = <CallHistory key="all" />;
  }

  return (
    <ReportRangeControlContext.Provider value={rangeControl}>
      <ReportTabsSlot.Provider value={<TabBar tabs={tabs} value={current} onChange={choose} />}>
        <ReportTopSlot.Provider
          value={KPI_TABS.has(current) ? <HistoryKpis stats={stats.data} isPending={stats.isPending} isError={stats.isError} /> : null}
        >
          {body}
        </ReportTopSlot.Provider>
      </ReportTabsSlot.Provider>
    </ReportRangeControlContext.Provider>
  );
};

export default PhoneHistoryPage;
