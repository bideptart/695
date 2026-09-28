import { WelcomeModalPopup } from './welcome-modal';
import { useEffect, useMemo, useState } from 'react';
import VideoDashboard from './video-dashboard';
import { DASHBOARDCONST } from './constant';
import LiveDashboard from './live-dashboard';
import AiWallboard from './ai-wallboard';
import CallQueueContent from './call-dashboard/Call-queue-content';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useCompanyFeatures } from '@/hooks/rbac';

type DashboardTabValue = 'live_dashboard' | 'ai_wallboard' | 'video_dashboard' | 'call_queue';
type DashboardOption = { label: string; value: DashboardTabValue; shouldVisible: boolean };

const DASHBOARD_OPTIONS: DashboardOption[] = [
  { label: 'Enterprise Live Wallboard', value: 'live_dashboard', shouldVisible: true },
  { label: 'AI Wallboard', value: 'ai_wallboard', shouldVisible: false },
  { label: 'Call Queue', value: 'call_queue', shouldVisible: false },
  { label: 'Video Dashboard', value: 'video_dashboard', shouldVisible: false },
];

const Dashboard = () => {
  const { user, companyPlanFeatures: planFeatures } = useCompanyFeatures();
  const [selectedDashboard, setSelectedDashboard] = useState<DashboardOption>(DASHBOARD_OPTIONS[0]);

  const dashboardOptions = useMemo(
    () =>
      DASHBOARD_OPTIONS.map((option) => {
        if (option.value === 'live_dashboard') {
          return { ...option, shouldVisible: true };
        }

        if (option.value === 'video_dashboard') {
          return { ...option, shouldVisible: Boolean(planFeatures?.video?.IS_SHOW) };
        }

        if (option.value === 'call_queue') {
          return {
            ...option,
            shouldVisible: Boolean(planFeatures?.phone_system_action?.access?.QUEUE),
          };
        }

        if (option.value === 'ai_wallboard') {
          return { ...option, shouldVisible: Boolean(planFeatures?.ai?.IS_SHOW) };
        }

        return option;
      }),
    [planFeatures],
  );

  const visibleDashboardOptions = useMemo(
    () => dashboardOptions.filter((option) => option.shouldVisible),
    [dashboardOptions],
  );

  useEffect(() => {
    if (!user?.company_info) return;

    const defaultOption = visibleDashboardOptions[0];
    if (!defaultOption) return;

    const saved = localStorage.getItem(DASHBOARDCONST?.dashboardType);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        const savedValue = typeof parsed?.value === 'string' ? parsed.value : '';
        const matchedOption = visibleDashboardOptions.find((option) => option.value === savedValue);
        if (matchedOption) {
          setSelectedDashboard(matchedOption);
        } else {
          setSelectedDashboard(defaultOption);
          localStorage.setItem(DASHBOARDCONST?.dashboardType, JSON.stringify(defaultOption));
        }
      } catch {
        setSelectedDashboard(defaultOption);
        localStorage.setItem(DASHBOARDCONST?.dashboardType, JSON.stringify(defaultOption));
      }
    } else {
      setSelectedDashboard(defaultOption);
      localStorage.setItem(DASHBOARDCONST?.dashboardType, JSON.stringify(defaultOption));
    }
  }, [user?.company_info, visibleDashboardOptions]);

  return (
    <section className="w-full bg-white flex h-full overflow-hidden">
      <div className="pt-0 flex flex-col w-full h-full">
        <div className="px-3 flex gap-1 items-center justify-between bg-white border-b border-gray-200 min-h-16.25 md:flex-row flex-col pt-4 sm:pt-0 sm:gap-3">
          <h4 className="text-gray-900 font-semibold flex items-center text-xl">
            {selectedDashboard.label}
          </h4>
          <Tabs
            value={selectedDashboard.value}
            onValueChange={(value) => {
              const option = visibleDashboardOptions.find((item) => item.value === value);
              if (!option) return;
              setSelectedDashboard(option);
              localStorage.setItem(DASHBOARDCONST?.dashboardType, JSON.stringify(option));
            }}
            className="w-auto self-end -mb-px overflow-auto max-w-[375px] sm:max-w-[100%] px-4 sm:px-0"
          >
            <TabsList className="bg-transparent rounded-none p-0 h-auto">
              {visibleDashboardOptions.map((item) => (
                <TabsTrigger
                  key={item.value}
                  value={item.value}
                  className="h-10 rounded-none border-b-2 border-b-transparent px-2 sm:px-4 sm:text-sm font-semibold text-gray-700 cursor-pointer data-[state=active]:border-b-primary data-[state=active]:text-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                >
                  {item.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>

        <div className="flex-1 overflow-auto">
          {selectedDashboard.value === 'live_dashboard' && <LiveDashboard />}
          {selectedDashboard.value === 'ai_wallboard' && <AiWallboard />}
          {selectedDashboard.value === 'call_queue' && (
            <div className="p-3">
              <CallQueueContent />
            </div>
          )}
          {selectedDashboard.value === 'video_dashboard' && <VideoDashboard />}
        </div>
      </div>

      <WelcomeModalPopup />
    </section>
  );
};

export default Dashboard;
