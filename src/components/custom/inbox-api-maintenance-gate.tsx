import { useEffect, useState, type ReactNode } from 'react';
import ServerMaintenance from '@/components/custom/server-maintenance';
import { INBOX_API_MAINTENANCE_EVENT } from '@/services/api/inbox-axios';

interface InboxApiMaintenanceGateProps {
  children: ReactNode;
}

/**
 * App-wide takeover, mirroring OrganizationProvider's own ServerMaintenance
 * gate (src/context/organization-context.tsx) but triggered by inbox-api
 * itself rather than the main-site bootstrap call.
 *
 * Today this fires when the inbox-api dev server has pending migrations:
 * PendingMigrationJsonMiddleware (mcm-repos/inbox-api/app/middleware/) turns
 * that into a `maintenance`-shaped 503 instead of Rails' raw HTML debug
 * page, and inbox-axios.tsx's response interceptor dispatches
 * `inbox-api-maintenance` with detail:true for it -- and detail:false on
 * the next *successful* inbox-api call, so this self-clears once the
 * backend catches up (e.g. someone else running the pending migration)
 * without needing a manual refresh, though the button still offers one.
 *
 * Deliberately scoped around <RouterProvider> in App.tsx rather than the
 * whole provider tree the way OrganizationProvider is: inbox-api being down
 * shouldn't unmount auth/dialpad/etc. state that has nothing to do with it.
 */
const InboxApiMaintenanceGate = ({ children }: InboxApiMaintenanceGateProps) => {
  const [isMaintenance, setIsMaintenance] = useState(false);

  // Never block the public CSAT survey page — customers need it regardless of
  // whether inbox-api is up or down. Use window.location directly because this
  // component lives *outside* RouterProvider and can't use useLocation().
  const isSurveyPage = window.location.pathname.startsWith('/survey/');

  useEffect(() => {
    const handleMaintenanceEvent = (event: Event) => {
      setIsMaintenance(Boolean((event as CustomEvent<boolean>).detail));
    };
    window.addEventListener(INBOX_API_MAINTENANCE_EVENT, handleMaintenanceEvent);
    return () =>
      window.removeEventListener(INBOX_API_MAINTENANCE_EVENT, handleMaintenanceEvent);
  }, []);

  if (isMaintenance && !isSurveyPage) {
    return (
      <ServerMaintenance
        onRefresh={async () => {
          window.location.reload();
        }}
      />
    );
  }

  return <>{children}</>;
};

export default InboxApiMaintenanceGate;
