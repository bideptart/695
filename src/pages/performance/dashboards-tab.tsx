import { useContext, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bot, Headset, Megaphone, PhoneCall, Timer as TimerIcon, Users } from 'lucide-react';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { SocketEvents } from '@/context/socket-events-context';
import { useUser } from '@/hooks/use-user';
import { handleDate } from '@/components/custom/date-dropdown/constant';
import { callQueueList, campaignList } from '@/services/api';
import { useAnimatedNumber } from './use-animated-number';
import { useCallStats } from '@/hooks/use-call-stats';
import { formatSecsToClock } from './format';
import PerfStatCard from './stat-card';

/* Recomputed on an interval, not a module constant. This is a board meant to
   be left running on a screen — a module-level `handleDate('Today')` was
   evaluated once, the moment the page first loaded, and then never again:
   "Answered Today" and "Avg Handle Time" would keep quoting the day the tab
   was opened, forever, past midnight, until somebody manually reloaded. */
const useTodayRange = () => {
  const [range, setRange] = useState(() => handleDate('Today'));
  useEffect(() => {
    const id = setInterval(() => {
      setRange((prev) => {
        const next = handleDate('Today');
        return next.from === prev.from ? prev : next;
      });
    }, 60000);
    return () => clearInterval(id);
  }, []);
  return range;
};

const DashboardsTab = () => {
  const { usersOnlineStatus } = useSocketEvents();
  const { campaignAiLiveCallData, getAiLiveWallboardData, isSocketConnected } =
    useContext(SocketEvents);
  const { user } = useUser();
  const todayRange = useTodayRange();

  const canRefreshAi = Boolean(
    user?.sip_credentials?.domain &&
    user?.company_info?.uuid &&
    user?.user_info?.uuid &&
    isSocketConnected,
  );

  useEffect(() => {
    if (!canRefreshAi) return;
    getAiLiveWallboardData({
      domain: user?.sip_credentials?.domain,
      company_uuid: user?.company_info?.uuid,
      user_uuid: user?.user_info?.uuid,
    });
  }, [canRefreshAi]);

  const aiContainment = campaignAiLiveCallData?.data?.result?.ai_containment_percent;

  const { data: queues = [] } = useQuery({
    queryKey: ['performanceQueueList'],
    queryFn: () => callQueueList({ page: 1, limit: 200, filters: [], search: '' }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
  });

  const { data: campaigns = [] } = useQuery({
    queryKey: ['performanceDashboardCampaignList'],
    queryFn: () => campaignList({ page: 1, limit: 100, filters: [] }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
  });

  // "Answered Today" / AHT previously summed callLogQueueList across all time
  // and labelled it "today". The call log is the real per-day source.
  const callStats = useCallStats(todayRange);

  const activeCampaignsCount = campaigns.filter((c: any) =>
    ['ACTIVE', 'PROCESSING', 'RUNNING'].includes(String(c?.campaignStatus || '').toUpperCase()),
  ).length;
  const onlineAgentsCount = (usersOnlineStatus || []).filter((u: any) => u?.online).length;
  const avgHandleTime = callStats.avgHandleSec ?? 0;

  const queuesAnimated = useAnimatedNumber(queues.length);
  const campaignsAnimated = useAnimatedNumber(activeCampaignsCount);
  const agentsAnimated = useAnimatedNumber(onlineAgentsCount);
  const answeredAnimated = useAnimatedNumber(callStats.answeredCalls);
  const ahtAnimated = useAnimatedNumber(avgHandleTime);

  return (
    <div className="w-full px-[22px] py-4">
      <p className="page-note" style={{ marginBottom: 12 }}>
        A quick-glance overview across queues, campaigns and agents.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <PerfStatCard
          label="Active Queues"
          value={String(Math.round(queuesAnimated))}
          icon={Headset}
        />
        <PerfStatCard
          label="Active Campaigns"
          value={String(Math.round(campaignsAnimated))}
          sub={`of ${campaigns.length} total`}
          icon={Megaphone}
        />
        <PerfStatCard
          label="Agents Online"
          value={String(Math.round(agentsAnimated))}
          icon={Users}
        />
        <PerfStatCard
          label="Answered Today"
          value={String(Math.round(answeredAnimated))}
          icon={PhoneCall}
        />
        <PerfStatCard
          label="Avg Handle Time"
          value={callStats.avgHandleSec === null ? '—' : formatSecsToClock(ahtAnimated)}
          icon={TimerIcon}
        />
        <PerfStatCard
          label="AI Containment"
          value={typeof aiContainment === 'number' ? `${Math.round(aiContainment)}%` : '—'}
          sub="resolved without a human"
          icon={Bot}
        />
      </div>
    </div>
  );
};

export default DashboardsTab;
