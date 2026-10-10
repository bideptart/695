import Header from '@/components/custom/header';
import Sidebar from '@/components/custom/sidebar';
import { useAreaNav } from '@/components/custom/use-area-nav';
import { createContext, useContext, type ReactNode } from 'react';
/* The header offset (.mcm-app-content padding-top) and the rail's position live
   here, and only auth-layout.tsx imported it. Opening /video-meet straight from
   an invite link never loads that chunk, so the lobby slid under the fixed
   header and the rail lost its offset. */
import '@/layout/mobile-layout.css';

/* The app chrome around the parts of a meeting that are not the call itself.
 *
 * /video-meet is a top-level route rather than a child of AuthLayout, so it has
 * never had the rail or the header. It cannot simply be moved under AuthLayout
 * either: that route is wrapped in AuthProvider, which sends anyone without a
 * token to "/", and an external guest joining a meeting has no token. The same
 * trap is documented on /crm-widget. So the shell is reproduced here instead,
 * matching auth-layout.tsx, and every provider it needs (user, organization,
 * dialpad, campaign, query client) is mounted above the router in App.tsx.
 *
 * Deliberately NOT used during the live call: that view is dark and sizes
 * itself against the whole viewport, so a header above it would leave the
 * controls off the bottom of the screen. Green room, waiting and post-meeting
 * are ordinary pages and take the chrome happily. */
/* Lets MeetingShell know the real rail and header are already on screen, so it
   drops its own top bar instead of stacking a second one. A guest never sees
   this provider, so their MeetingShell keeps its self-contained header. */
const MeetingAppChromeContext = createContext(false);
export const useHasMeetingAppChrome = () => useContext(MeetingAppChromeContext);

const MeetingAppShell = ({ children }: { children: ReactNode }) => {
  const { hasRail } = useAreaNav();

  return (
    <MeetingAppChromeContext.Provider value={true}>
      <div className="mcm-app-shell flex h-full min-w-0 w-full">
        <Sidebar />
        <div className={`h-full min-w-0 w-full p-0 ${hasRail ? 'md:pl-20' : ''}`}>
          <Header />
          <div className="mcm-app-content flex h-full min-h-0 min-w-0 w-full">{children}</div>
        </div>
      </div>
    </MeetingAppChromeContext.Provider>
  );
};

export default MeetingAppShell;
