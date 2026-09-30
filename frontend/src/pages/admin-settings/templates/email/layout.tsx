import { NavLink, Outlet } from 'react-router-dom';
import { Icon, IconName } from '@/assets/icons/icon';
import { cn } from '@/lib/utils';

const BASE = '/admin-settings/templates/email';

const NAV_GROUPS: {
  label: string;
  links: { key: string; label: string; path: string; icon: IconName }[];
}[] = [
  {
    label: 'Compose',
    links: [{ key: 'send', label: 'Send Email', path: `${BASE}/send`, icon: 'MailIcon' }],
  },
  {
    label: 'Account',
    links: [
      { key: 'senders', label: 'Manage Senders', path: `${BASE}/senders`, icon: 'MailIcon' },
    ],
  },
  {
    label: 'Templates',
    links: [
      {
        key: 'templates',
        label: 'Email Templates',
        path: `${BASE}/templates`,
        icon: 'MessageStrokIcon',
      },
    ],
  },
  {
    label: 'Reports',
    links: [
      {
        key: 'delivery',
        label: 'Delivery Reports',
        path: `${BASE}/delivery`,
        icon: 'AnalyticsIcon',
      },
      {
        key: 'scheduled',
        label: 'Scheduled',
        path: `${BASE}/scheduled`,
        icon: 'CalendarIcon',
      },
    ],
  },
];

const EmailBroadcastLayout = () => {
  return (
    <section className="w-full flex h-full min-h-0 bg-gray-200/15 dark:bg-muted/15">
      <aside className="w-56 shrink-0 border-r border-gray-200 dark:border-border bg-white dark:bg-card flex flex-col">
        <div className="px-4 py-4 border-b border-gray-200 dark:border-border">
          <h2 className="text-base font-semibold text-gray-900 dark:text-foreground">Email</h2>
        </div>
        <nav className="flex-1 overflow-y-auto px-2 py-3 flex flex-col gap-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="flex flex-col gap-0.5">
              <p className="px-2 mb-1 text-[11px] font-medium uppercase tracking-wide text-gray-400 dark:text-muted-foreground">
                {group.label}
              </p>
              {group.links.map((link) => (
                <NavLink
                  key={link.key}
                  to={link.path}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors',
                      isActive
                        ? 'bg-gray-100 dark:bg-muted text-gray-900 dark:text-foreground font-medium'
                        : 'text-gray-600 dark:text-muted-foreground hover:bg-gray-50 dark:hover:bg-muted/50',
                    )
                  }
                >
                  <Icon name={link.icon} className="w-4 h-4 shrink-0" />
                  <span>{link.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </aside>
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        <Outlet />
      </div>
    </section>
  );
};

export default EmailBroadcastLayout;
