import PageSidebarLayout from '@/layout/page-sidebar-layout';
import Sidebar from './sidebar';
import { SuspenseOutlet } from '@/components/custom/route-suspense';
import AccountStateBanner from '@/components/mcm/account-state-banner';
import '@/components/mcm/mcm-page.css';

// Admin Hub chrome shared by /admin-settings and /channels so the sidebar
// survives moving between them. /channels must stay top-level: Instagram and
// email OAuth redirect_uris are pinned to /channels/inboxes/new/... externally.
const AdminHubShell = () => (
  <div className="mcm-page mcm-admin">
    <div className="flex h-full min-h-0 w-full flex-col gap-1 lg:flex-row lg:gap-0">
      <PageSidebarLayout isTab={false} title="Admin Hub" content={<Sidebar />} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <AccountStateBanner />
        <div className="flex min-h-0 min-w-0 flex-1">
          <SuspenseOutlet />
        </div>
      </div>
    </div>
  </div>
);

export default AdminHubShell;
