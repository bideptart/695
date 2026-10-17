import AllCallMonitoring from '@/pages/monitoring/all-calls';
import CallQueueMonitoring from '@/pages/monitoring/call-queue';
import { QUEUE_TYPE } from '@/pages/monitoring/constants';
import { LIVE_CALLS_REFRESH_MS, useLiveCallsRefresh } from '@/hooks/use-live-calls-refresh';
import { useAnalyticsAccess } from '../access';
import { PageHead, TabBar } from '../kit/ui';
import { useTab } from '../kit/range';
import MonitoringSummary from './monitoring-summary';
import '../phone/presence.css';

const TABS = ['all-calls', 'queues', 'campaigns'] as const;

/* Live calls with listen, whisper and barge. */
const CcMonitoringPage = () => {
  useLiveCallsRefresh(LIVE_CALLS_REFRESH_MS);
  const { passes } = useAnalyticsAccess();
  const showCampaigns = passes('campaign');
  const [tab, setTab] = useTab(TABS, 'all-calls');
  const active = tab === 'campaigns' && !showCampaigns ? 'all-calls' : tab;

  return (
    <div className="ab-page">
      <PageHead title="Monitoring" sub="Calls in progress, with listen, whisper and barge" live />
      <MonitoringSummary />
      <TabBar
        tabs={[
          { key: 'all-calls' as const, label: 'All calls' },
          { key: 'queues' as const, label: 'Queues' },
          ...(showCampaigns ? [{ key: 'campaigns' as const, label: 'Campaigns' }] : []),
        ]}
        value={active}
        onChange={setTab}
      />
      {active === 'all-calls' ? <AllCallMonitoring embedded /> : null}
      {active === 'queues' ? <CallQueueMonitoring queueType={QUEUE_TYPE.queue} /> : null}
      {active === 'campaigns' ? <CallQueueMonitoring queueType={QUEUE_TYPE.campaign} /> : null}
    </div>
  );
};

export default CcMonitoringPage;
