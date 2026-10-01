import PageSidebarLayout from '@/layout/page-sidebar-layout';
import Sidebar from './sidebar';
import { SuspenseOutlet } from '@/components/custom/route-suspense';
import AccountStateBanner from '@/components/mcm/account-state-banner';
import '@/components/mcm/mcm-page.css';

/**
 * The Admin Hub chrome — the "Admin Hub" sidebar (adminSettingArr) plus the
 * account-state banner, wrapped around whatever route renders inside it.
 *
 * Extracted out of `AdminSettings` (this file's former sole tenant, now a
 * re-export of this one — see `pages/admin-settings/index.tsx`) so Channels
 * can share the exact same chrome without actually being nested under
 * `/admin-settings`. Its route has to stay at the top-level `/channels`:
 * Instagram's and the email providers' OAuth redirect_uri are pinned to
 * `/channels/inboxes/new/...` in their external app dashboards (see
 * nav-areas.ts's AREA_VIEWS.admin comment, lib/channels/instagram-oauth.ts
 * and lib/channels/email-oauth.ts), so the URL itself can't move without
 * updating those dashboards too.
 *
 * Both `/admin-settings/*` and `/channels/*` mount this same component as
 * their route `element` (see router/index.tsx), each with its own
 * `<Outlet/>` beneath it via `SuspenseOutlet`. That's what keeps the Admin
 * sidebar on screen when the "Channels" entry there opens "All Inboxes" or
 * "New Inbox" — before this, leaving `/admin-settings` for the sibling
 * `/channels` route unmounted the sidebar along with everything else in
 * `AdminSettings`, the same way navigating to any other unrelated page
 * would.
 */
const AdminHubShell = () => (
  <div className="mcm-page mcm-admin">
    <div className="flex h-full min-h-0 w-full flex-col gap-1 lg:flex-row lg:gap-0">
      <PageSidebarLayout isTab={false} title="Admin Hub" content={<Sidebar />} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Above every screen this shell wraps, because what it says applies
            to the whole console. Seven screens quietly disable their buttons
            when the plan lapses and none of them says why — this is the
            sentence that was missing. It renders nothing when the account is
            fine. */}
        <AccountStateBanner />
        <div className="flex min-h-0 min-w-0 flex-1">
          <SuspenseOutlet />
        </div>
      </div>
    </div>
  </div>
);

export default AdminHubShell;
