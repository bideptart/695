import { PageHead, TabBar } from '../kit/ui';
import { useTab } from '../kit/range';
import { LIVE_CALLS_REFRESH_MS, useLiveCallsRefresh } from '@/hooks/use-live-calls-refresh';
import AllUserMonitoring from '@/pages/monitoring/all-users';
import DepartmentMonitoring from '@/pages/monitoring/department';
import { LiveKpis } from './record-kpis';

const TABS = ['people', 'groups'] as const;

/* Who is free or busy and every call in progress, for people and for groups.
   Monitoring refreshed the live call list itself; this page is now the host. */
const PhoneLivePage = () => {
  useLiveCallsRefresh(LIVE_CALLS_REFRESH_MS);
  const [tab, setTab] = useTab(TABS, 'people');

  return (
    <div className="ab-page">
      <PageHead title="Calls & presence" sub="Who is free or busy, and every call in progress" live />
      <LiveKpis />
      <TabBar
        tabs={[
          { key: 'people', label: 'People' },
          { key: 'groups', label: 'Groups' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {/* The people table is told it is hosted, so its own "Monitoring > All
          Extensions" bar is not drawn under ours. Groups has no bar of its own. */}
      {tab === 'people' ? <AllUserMonitoring embedded /> : <DepartmentMonitoring />}
    </div>
  );
};

export default PhoneLivePage;
