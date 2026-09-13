import { useEffect } from 'react';
import PageSidebarLayout from '@/layout/page-sidebar-layout';
import { SuspenseOutlet } from '@/components/custom/route-suspense';
import { useSocketEvents } from '@/hooks/use-socket-events';
import Sidebar from './sidebar';
import '@/components/mcm/mcm-page.css';

/* How often an open monitoring screen asks the server for the live calls.
   The push events refine rows in between; this is what makes a screen opened
   mid-call show the call, and a hung-up call leave. */
export const LIVE_CALLS_REFRESH_MS = 5000;

const Monitoring = () => {
  const { refreshLiveCalls } = useSocketEvents();

  useEffect(() => {
    if (typeof refreshLiveCalls !== 'function') return undefined;
    refreshLiveCalls();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      refreshLiveCalls();
    }, LIVE_CALLS_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [refreshLiveCalls]);

  return (
    <div className="mcm-page mcm-admin">
      <div className="sm:flex flex-col md:flex-row xs:gap-1 md:gap-0 w-full h-full">
        <PageSidebarLayout title="Monitoring" content={<Sidebar />} isTab={false} />
        <SuspenseOutlet />
      </div>
    </div>
  );
};

export default Monitoring;
