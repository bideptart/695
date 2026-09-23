import PageSidebarLayout from '@/layout/page-sidebar-layout';
import { SuspenseOutlet } from '@/components/custom/route-suspense';
import { LIVE_CALLS_REFRESH_MS, useLiveCallsRefresh } from '@/hooks/use-live-calls-refresh';
import Sidebar from './sidebar';
import '@/components/mcm/mcm-page.css';

export { LIVE_CALLS_REFRESH_MS };

const Monitoring = () => {
  useLiveCallsRefresh(LIVE_CALLS_REFRESH_MS);

  return (
    <div className="mcm-page mcm-admin">
      <div className="sm:flex flex-col md:flex-row xs:gap-1 md:gap-0 w-full min-w-0 h-full overflow-hidden">
        <PageSidebarLayout title="Monitoring" content={<Sidebar />} isTab={false} />
        {/* Every page under Monitoring has a `w-full` root, and a bare flex
            child reads that as 100% of the ROW - not of the space left beside
            the nav. So each one rendered 1200px wide starting 256px in and ran
            off the right of the screen, with nothing able to scroll to it: the
            Caller column on Groups, and the same on Call Queue, Campaign and
            All Calls. This gives the outlet a box of its own to be full of. */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <SuspenseOutlet />
        </div>
      </div>
    </div>
  );
};

export default Monitoring;
