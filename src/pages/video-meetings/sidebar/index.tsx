import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Calendar,
  ChevronDown,
  Clock,
  Disc,
  Folder,
  Inbox,
  Lock,
  Share2,
  User,
  Video,
} from 'lucide-react';
import { useCompanyFeatures } from '@/hooks/rbac';
import { getRoutePrefetchHandlers } from '@/router/route-prefetch';
import { cn } from '@/lib/utils';

type IconCmp = ComponentType<{ size?: number; 'aria-hidden'?: boolean }>;

export interface HubNavItem {
  title: string;
  path: string;
  icon: IconCmp;
  locked?: boolean;
}
export interface HubNavGroup {
  title: string;
  icon: IconCmp;
  locked?: boolean;
  children: HubNavItem[];
}
export type HubNavEntry = HubNavItem | HubNavGroup;
const isGroup = (e: HubNavEntry): e is HubNavGroup => 'children' in e;

const UPCOMING_PATHS = ['/video', '/video/', '/video/upcoming-meetings'];
export const isNavActive = (pathname: string, path: string) =>
  path === '/video'
    ? UPCOMING_PATHS.includes(pathname)
    : pathname === path || pathname.startsWith(`${path}/`);

/** Meetings navigation for the hub, gated by plan. */
export const useHubNav = () => {
  const { features, IS_ADMIN } = useCompanyFeatures();
  const recordingsOn = Boolean(features?.plan_features?.video?.access?.RECORDING);

  return useMemo(() => {
    const meetings: HubNavEntry[] = [
      { title: 'Upcoming Meetings', path: '/video', icon: Calendar },
      { title: 'Ongoing Meetings', path: '/video/ongoing-meetings', icon: Video },
      { title: 'Invited Meetings', path: '/video/invited-meetings', icon: Inbox },
      { title: 'Past Meetings', path: '/video/past-meetings', icon: Clock },
    ];
    // Admins see Recordings even when the plan lacks it (locked); everyone else only when it's on.
    if (recordingsOn || IS_ADMIN) {
      meetings.push({
        title: 'Recordings',
        icon: Disc,
        locked: !recordingsOn,
        children: [
          { title: 'All Recordings', path: '/video/recordings/all', icon: Folder, locked: !recordingsOn },
          { title: 'My Recordings', path: '/video/recordings/my', icon: User, locked: !recordingsOn },
          {
            title: 'Shared with me',
            path: '/video/recordings/shared-with-me',
            icon: Share2,
            locked: !recordingsOn,
          },
        ],
      });
    }
    return { meetings };
  }, [IS_ADMIN, recordingsOn]);
};

const NavButton = ({ item, child = false }: { item: HubNavItem; child?: boolean }) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const active = isNavActive(pathname, item.path);
  const Icon = item.icon;
  return (
    <button
      type="button"
      className={cn(child ? 'vmx-sidebar-subitem' : 'vmx-sidebar-item', active && 'is-active')}
      aria-current={active ? 'page' : undefined}
      aria-disabled={item.locked || undefined}
      title={item.locked ? 'Not included in your plan' : undefined}
      onClick={() => !item.locked && navigate(item.path)}
      {...(item.locked ? {} : getRoutePrefetchHandlers(item.path))}
    >
      <span className={child ? 'vmx-sub-icon' : 'vmx-sidebar-icon'} aria-hidden="true">
        <Icon size={child ? 14 : 16} aria-hidden={true} />
      </span>
      <span className="vmx-sidebar-label">{item.title}</span>
      {item.locked && <Lock size={12} className="vmx-sidebar-lock" aria-hidden="true" />}
    </button>
  );
};

const NavGroup = ({ group }: { group: HubNavGroup }) => {
  const { pathname } = useLocation();
  const containsActive = group.children.some((c) => isNavActive(pathname, c.path));
  const [open, setOpen] = useState(containsActive);
  useEffect(() => {
    if (containsActive) setOpen(true);
  }, [containsActive]);
  const Icon = group.icon;
  const listId = `vmx-nav-${group.title.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <li>
      <button
        type="button"
        className={cn('vmx-sidebar-item', open && 'is-expanded')}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="vmx-sidebar-icon" aria-hidden="true">
          <Icon size={16} aria-hidden={true} />
        </span>
        <span className="vmx-sidebar-label">{group.title}</span>
        <ChevronDown size={14} className="vmx-chevron" aria-hidden="true" />
      </button>
      <ul id={listId} className="vmx-sidebar-sublist" hidden={!open}>
        {group.children.map((c) => (
          <li key={c.path}>
            <NavButton item={c} child />
          </li>
        ))}
      </ul>
    </li>
  );
};

/** Desktop sidebar: "Meetings" title and the meetings list. */
const Sidebar = () => {
  const { meetings } = useHubNav();
  return (
    <aside className="vmx-sidebar" aria-label="Meetings navigation">
      <div className="vmx-sidebar-header">
        <h2 className="vmx-sidebar-title">Meetings</h2>
      </div>
      <nav className="vmx-sidebar-body">
        <ul className="vmx-sidebar-list">
          {meetings.map((e) =>
            isGroup(e) ? (
              <NavGroup key={e.title} group={e} />
            ) : (
              <li key={e.path}>
                <NavButton item={e} />
              </li>
            ),
          )}
        </ul>
      </nav>
    </aside>
  );
};

/** ≤810px: the sidebar becomes one horizontal strip of chips. */
export const MobileNav = () => {
  const { meetings } = useHubNav();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const flat: HubNavItem[] = meetings
    .flatMap((e) => (isGroup(e) ? e.children : [e]))
    .filter((i) => !i.locked);
  return (
    <nav className="vmx-mobile-nav" aria-label="Meetings sections">
      {flat.map((item) => {
        const active = isNavActive(pathname, item.path);
        const Icon = item.icon;
        return (
          <button
            key={item.path}
            type="button"
            className={cn('vmx-mobile-chip', active && 'is-active')}
            aria-current={active ? 'page' : undefined}
            onClick={() => navigate(item.path)}
          >
            <Icon size={14} aria-hidden={true} />
            {item.title}
          </button>
        );
      })}
    </nav>
  );
};

export default Sidebar;
