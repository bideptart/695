import { NavLink } from 'react-router-dom';
import { Icon } from '@/assets/icons/icon';
import { SuspenseOutlet } from '@/components/custom/route-suspense';
import { cn } from '@/lib/utils';
import { SMS_NAV_GROUPS } from './sub-nav';

/**
 * SMS broadcasting workspace rail + content — mirrors Email broadcast layout
 * (neutral active states, titled aside, soft page background).
 */
const SmsBroadcastingLayout = () => (
  <section className="flex h-full min-h-0 w-full bg-gray-200/15 dark:bg-muted/15">
    <aside className="flex w-56 shrink-0 flex-col border-r border-gray-200 bg-white dark:border-border dark:bg-card">
      <div className="border-b border-gray-200 px-4 py-4 dark:border-border">
        <h2 className="text-base font-semibold text-gray-900 dark:text-foreground">SMS</h2>
      </div>
      <nav className="flex flex-1 flex-col gap-4 overflow-y-auto px-2 py-3">
        {SMS_NAV_GROUPS.map((group) => (
          <div key={group.label} className="flex flex-col gap-0.5">
            <p className="mb-1 px-2 text-[11px] font-medium uppercase tracking-wide text-gray-400 dark:text-muted-foreground">
              {group.label}
            </p>
            {group.links.map((link) => (
              <NavLink
                key={link.key}
                to={link.to}
                title={link.label}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors',
                    isActive
                      ? 'bg-gray-100 font-medium text-gray-900 dark:bg-muted dark:text-foreground'
                      : 'text-gray-600 hover:bg-gray-50 dark:text-muted-foreground dark:hover:bg-muted/50',
                  )
                }
              >
                <Icon name={link.icon} className="h-4 w-4 shrink-0" />
                <span className="truncate">{link.label}</span>
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
    </aside>

    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
      <SuspenseOutlet />
    </div>
  </section>
);

export default SmsBroadcastingLayout;
