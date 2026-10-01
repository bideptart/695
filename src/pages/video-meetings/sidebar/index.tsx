import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  Calendar,
  ChevronDown,
  Clock,
  Contact,
  Crown,
  Disc,
  Folder,
  Inbox,
  LayoutDashboard,
  Lock,
  Settings,
  Share2,
  User,
  Users,
  Video,
} from 'lucide-react';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useVideoAccess, type VideoTier } from '@/lib/video-access';
import { getRoutePrefetchHandlers } from '@/router/route-prefetch';
import { cn } from '@/lib/utils';
import CustomTooltip from '@/components/custom/custom-tooltip';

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

/** Meetings + Workspace navigation for the hub, gated by plan and role. */
export const useHubNav = () => {
  const { features, IS_ADMIN } = useCompanyFeatures();
  const access = useVideoAccess();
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
    const workspace: HubNavItem[] = [
      { title: 'Dashboard', path: '/video/dashboard', icon: LayoutDashboard },
      ...(access.can('directory.view')
        ? [{ title: 'Directory', path: '/video/directory', icon: Contact }]
        : []),
      ...(access.can('analytics.view')
        ? [{ title: 'Analytics', path: '/video/analytics', icon: BarChart3 }]
        : []),
      ...(access.can('settings.view')
        ? [{ title: 'Settings', path: '/video/settings', icon: Settings }]
        : []),
    ];
    return { meetings, workspace };
  }, [IS_ADMIN, access, recordingsOn]);
};

const ROLE_ICON: Record<VideoTier, IconCmp> = {
  admin: Crown,
  location_admin: Building2,
  manager: Users,
  agent: User,
};

/** Static role pill (replaces the prototype's demo user switcher). */
export const RolePill = () => {
  const { tier, tierLabel, scopeLabel } = useVideoAccess();
  const RoleIcon = ROLE_ICON[tier];
  return (
    <CustomTooltip text={`Signed in as ${tierLabel} · ${scopeLabel}`} side="bottom">
      <span
        className="vmx-role-pill"
        data-role={tier}
        tabIndex={0}
        aria-label={`Your role: ${tierLabel}`}
      >
        <span className="vmx-role-pill-icon" aria-hidden="true">
          <RoleIcon size={13} aria-hidden={true} />
        </span>
        {tierLabel}
      </span>
    </CustomTooltip>
  );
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

/** Desktop sidebar: header (title + role pill), Meetings list, Workspace group. */
const Sidebar = () => {
  const { meetings, workspace } = useHubNav();
  return (
    <aside className="vmx-sidebar" aria-label="Meetings navigation">
      <div className="vmx-sidebar-header">
        <h2 className="vmx-sidebar-title">Meetings</h2>
        <RolePill />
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
        <h3 className="vmx-sidebar-group-title">Workspace</h3>
        <ul className="vmx-sidebar-list">
          {workspace.map((e) => (
            <li key={e.path}>
              <NavButton item={e} />
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  );
};

/** ≤810px: the sidebar becomes one horizontal strip of chips. */
export const MobileNav = () => {
  const { meetings, workspace } = useHubNav();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const flat: HubNavItem[] = [
    ...meetings.flatMap((e) => (isGroup(e) ? e.children : [e])),
    ...workspace,
  ].filter((i) => !i.locked);
  return (
    <nav className="vmx-mobile-nav" aria-label="Meetings sections">
      <RolePill />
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
