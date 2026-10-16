import { useMemo } from 'react';
import { useCompanyFeatures } from '@/hooks/rbac';
import { passesFeatureGate } from '@/lib/feature-gate';
import { useAnalyticsAccess } from '../access';
import { TabBar } from '../kit/ui';
import { ReportTabsSlot } from '@/pages/reports/reports-content-layout';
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
   it sits under the title. */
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

  const tabs: { key: string; label: string }[] = [
    { key: 'all', label: isAgent ? 'All my calls' : 'All calls' },
    { key: 'in', label: 'Received' },
    { key: 'out', label: 'Made' },
    { key: 'missed', label: 'Missed' },
    { key: 'internal', label: 'Internal' },
    { key: 'voicemail', label: 'Voicemail' },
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
    <ReportTabsSlot.Provider value={<TabBar tabs={tabs} value={current} onChange={choose} />}>
      {body}
    </ReportTabsSlot.Provider>
  );
};

export default PhoneHistoryPage;
