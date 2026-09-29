import { Icon } from '@/assets/icons/icon';
import { useAreaNav } from './use-area-nav';
import { useMobileRail } from './use-mobile-rail';
import type { IconType } from '@/assets/icons/type';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
// import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { Fragment, type MouseEvent } from 'react';
import { getRoutePrefetchHandlers, prefetchRoute } from '@/router/route-prefetch';

export interface NavItem {
  id: number;
  name: string;
  link: string;
  isActive?: boolean;
  icon?: string;
  enabled?: boolean;
  visible?: boolean;
}

export const navList = (features: any, IS_ADMIN: boolean): NavItem[] =>
  [
    {
      id: 1,
      name: 'Home',
      link: '/dashboard',
      icon: 'HomeIcon',
    },
    {
      id: 14,
      name: 'Performance',
      link: '/performance',
      icon: 'AnalyticsIcon',
    },
    {
      id: 2,
      name: 'Phone',
      link: '/phone',
      icon: 'PhoneIcon',
    },
    {
      id: 8,
      name: 'Chat',
      link: '/messenger',
      icon: 'MessageIcon',
      // Chat is free on every plan -- always shown/enabled.
      enabled: true,
      visible: true,
    },
    {
      id: 12,
      name: 'Agent Chat',
      link: '/agent-chat',
      // Keep the agent workspace distinguishable from the general Chat area.
      icon: 'SupportAgentLine',
      enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
      visible: Boolean(features?.plan_features?.ai?.action?.agent?.view),
    },

    {
      id: 4,
      name: 'Video',
      link: '/video',
      icon: 'VideoIcon',
      enabled: Boolean(features?.plan_features?.video?.IS_SHOW),
      visible: Boolean(features?.plan_features?.video?.action?.view),
    },
    {
      id: 5,
      name: 'Inbox',
      link: '/inbox',
      icon: 'InboxIcon',
      enabled: Boolean(features?.plan_features?.messages?.IS_SHOW),
      visible:
        Boolean(features?.plan_features?.messages?.action?.send_fax) ||
        Boolean(features?.plan_features?.messages?.action?.send_message) ||
        Boolean(features?.plan_features?.messages?.action?.send_mms),
    },
    /* Channels moved to the Admin Hub sidebar (see
       pages/admin-settings/sidebar/index.tsx's adminSettingArr) — it's
       inbox/channel *configuration*, not something an agent works from
       minute to minute the way the rest of this rail is. Removed here
       rather than left disabled, so it doesn't also claim an Activity
       rail slot; nav-areas.ts's AREA_VIEWS.admin still routes `/channels`
       pages to the Admin tab. */
    {
      id: 6,
      name: 'Contact',
      link: '/contact',
      icon: 'ContactIcon',
      enabled: Boolean(features?.plan_features?.contact?.IS_SHOW),
      visible: Boolean(features?.plan_features?.contact?.action?.view),
    },

    {
      id: 7,
      name: 'Groups',
      link: '/department/extension',
      icon: 'DepartmentIcon',
      enabled:
        Boolean(features?.plan_features?.phone_system_action?.access?.DEPARTMENT) ||
        Boolean(features?.plan_features?.account_setting?.access?.USER?.action?.view),
      visible:
        Boolean(features?.plan_features?.account_setting?.access?.USER?.action?.view) ||
        (Boolean(features?.plan_features?.phone_system_action?.access?.DEPARTMENT) &&
          Boolean(features?.plan_features?.phone_system_action?.action?.view)),
    },
    {
      id: 9,
      name: 'Campaign',
      link: '/campaign/all-campaigns',
      icon: 'DialerIcon',
      enabled: Boolean(features?.plan_features?.campaign?.IS_SHOW),
      visible: Boolean(features?.plan_features?.campaign?.action?.view),
    },
    {
      id: 10,
      name: 'Reports',
      link: '/reports',
      icon: 'ReportsLineIcon',
      enabled: Boolean(features?.plan_features?.reports?.IS_SHOW),
      visible: true,
    },
  ]
    ?.filter(Boolean)
    ?.filter((item) => {
      if (IS_ADMIN) return true;
      return item?.visible !== false && item?.enabled !== false;
    });
/**
 * One tile style for the whole left rail.
 *
 * Behaviour, rather than three shades of the same idea:
 *   selected  brand tint + brand ink, and a bar on the leading edge so the
 *             state is not carried by colour alone (WCAG 1.4.1)
 *   hover     a neutral lift — deliberately NOT the selected colour, so
 *             hovering does not look like selecting
 *   locked    dimmed and non-interactive, no hover response at all
 *
 * Both themes come from tokens, so the rail follows the theme in one place.
 */
const railItemClass = (lit: boolean, isEnabled: boolean) =>
  [
    'group relative flex min-h-[3.25rem] w-full items-center justify-center rounded-xl px-1 py-2',
    'transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
    lit
      ? 'bg-ucass-active-bg text-ucass-active shadow-[inset_0_0_0_1px_rgba(37,99,235,0.12)]'
      : isEnabled
        ? 'bg-transparent text-slate-600 dark:text-muted-foreground hover:bg-slate-100/80 dark:hover:bg-muted hover:text-slate-900 dark:hover:text-foreground'
        : 'bg-transparent text-slate-400 dark:text-muted-foreground/60 cursor-not-allowed',
  ].join(' ');

/** The leading-edge bar that marks the selected tile without relying on colour. */
const RailActiveMarker = () => (
  <span
    aria-hidden
    className="absolute left-0 top-1/2 h-7 w-[3px] -translate-y-1/2 rounded-r-full bg-ucass-active"
  />
);

export const navListBottom = (features: any, IS_ADMIN: boolean): NavItem[] => {
  const permissions = features?.plan_features;
  const hasAdminAccess =
    IS_ADMIN ||
    Boolean(permissions?.account_setting?.access?.SITE?.action?.view) ||
    Boolean(permissions?.account_setting?.access?.USER?.action?.view) ||
    Boolean(permissions?.virtual_numbers?.action?.view) ||
    Boolean(permissions?.phone_system_action?.action?.view) ||
    Boolean(permissions?.ai?.IS_SHOW) ||
    Boolean(permissions?.billing?.action?.view) ||
    Boolean(permissions?.calling_rates?.action?.view) ||
    Boolean(permissions?.omni_channel?.action?.view);

  return [
    hasAdminAccess && {
      id: 13,
      name: 'Admin',
      link: '/admin-settings',
      icon: 'AdminIcon',
    },
  ].filter(Boolean) as NavItem[];
};

const Sidebar = () => {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { groupChatUnreadCount, directMessageUnreadCount, aiChatRequests } = useSocketEvents();
  const totalUnreadCount = (groupChatUnreadCount || 0) + (directMessageUnreadCount || 0);
  const pendingAiChatCount = Array.isArray(aiChatRequests)
    ? aiChatRequests.filter((r: any) => r?.status === 'pending').length
    : 0;
  // The rail shows one area at a time, matching whichever area the top nav has
  // lit, and disappears entirely when that area holds a single item.
  const { railTop: visibleNavList, railBottom: visibleBottomNavList, hasRail } = useAreaNav();
  // Toggle lives in the header beside search; this only reads the shared open
  // state so the drawer stays in sync on phones.
  const { isOpen: isMobileSidebarOpen } = useMobileRail();

  // Landing on an area without `?view=` shows its first view, so the rail lights
  // the same one the page opens on.
  const firstViewKey = (visibleNavList[0] as any)?.viewKey;
  const currentView = new URLSearchParams(search).get('view') || firstViewKey;

  const handleSidebarLinkClick = (
    event: MouseEvent<HTMLAnchorElement>,
    link: string,
    isEnabled = true,
  ) => {
    if (!isEnabled) {
      event.preventDefault();
      return;
    }

    // Keep the rail open after a pick — it is a sidebar, not a modal, so the
    // page beside it stays usable and the next section is one tap away.

    if (event.button !== 0 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) {
      return;
    }

    event.preventDefault();
    prefetchRoute(link);
    navigate(link, { flushSync: true });
  };

  // Home has no rail in the console, and neither does any area that narrows to
  // a single item — a one-item column only restates the page you are on.
  if (!hasRail) return null;

  return (
    <section
      id="mobile-sidebar-nav"
      className={`mcm-area-rail fixed left-0 top-16 z-20 h-[calc(100vh-4rem)] w-20 border-r border-slate-200/90 dark:border-border bg-[#f7f8fb] dark:bg-card transition-transform duration-200 ease-out ${
        isMobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
      } md:translate-x-0`}
    >
        {/* This wrapper had no height, so the scroller's `h-full` below
            resolved against auto and never constrained anything — the views
            past the fold simply overflowed the rail with no way to reach
            them. */}
        <div className="flex h-full min-h-0 flex-col items-center">
          {/* The brand moved into the top bar, so the rail is nav only. */}
          <div className="rail-scroll flex h-full min-h-0 flex-col justify-between gap-1 overflow-y-auto px-1.5 w-full pt-3 pb-3">
            <div className="flex flex-col gap-1 items-stretch">
              {visibleNavList?.map((navItem: any, index: number) => {
                const { id, link, icon, name, enabled, viewKey, sep } = navItem;
                // A view item shares its path with every sibling, so the `?view=`
                // value decides which is lit — path alone would light them all.
                const activeLink = viewKey
                  ? pathname?.startsWith(link.split('?')[0]) && currentView === viewKey
                  : pathname?.startsWith(link);
                const isEnabled = enabled !== false;
                /* Computed here rather than from NavLink's `isActive`, which compares
                   pathnames only: a locked item's `to` is "#", and React Router
                   resolves that against the current location, so `isActive` came back
                   true for every locked item and the whole rail rendered as selected.
                   `activeLink` already covers the view case and is the one source of
                   truth. */
                const lit = Boolean(isEnabled && activeLink);

                return (
                  <Fragment key={`${id}${index}`}>
                    {sep ? (
                      <span
                        aria-hidden
                        className="my-1.5 mx-auto h-px w-8 shrink-0 bg-slate-200 dark:bg-muted"
                      />
                    ) : null}
                    <NavLink
                      to={isEnabled ? link || '#' : '#'}
                      {...getRoutePrefetchHandlers(isEnabled ? link : undefined)}
                      onClick={(e) => handleSidebarLinkClick(e, link, isEnabled)}
                      onKeyDown={(e) => {
                        if (!isEnabled && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                        }
                      }}
                      aria-disabled={!isEnabled}
                      tabIndex={isEnabled ? 0 : -1}
                      className={railItemClass(lit, isEnabled)}
                      aria-current={lit ? 'page' : undefined}
                    >
                      {lit ? <RailActiveMarker /> : null}
                      <div
                        className={`flex flex-col items-center justify-center gap-1.5 ${
                          !isEnabled ? 'opacity-60' : ''
                        }`}
                      >
                        <Icon
                          name={`${icon}` as IconType}
                          className="h-[1.2rem] w-[1.2rem] relative"
                        />
                        {/* Two-word labels ("External Contacts") stack rather
                            than truncate — the tile is narrow, so one line
                            would cut them off mid-word. */}
                        <small className="mcm-rail-label">{name}</small>
                      </div>
                      {isEnabled && navItem?.name === 'Chat' && totalUnreadCount > 0 && (
                        <span className="bg-primary absolute text-primary-foreground font-normal me-2  rounded-full -top-[2px] left-[20px] px-1  border-white border-2 text-xs  min-w-5 min-h-5 flex items-center justify-center ">
                          {totalUnreadCount > 9 ? '9+' : totalUnreadCount}
                        </span>
                      )}
                      {isEnabled && navItem?.name === 'Agent Chat' && pendingAiChatCount > 0 && (
                        <span className="bg-primary absolute text-primary-foreground font-normal me-2  rounded-full -top-[2px] left-[20px] px-1  border-white border-2 text-xs  min-w-5 min-h-5 flex items-center justify-center ">
                          {pendingAiChatCount > 9 ? '9+' : pendingAiChatCount}
                        </span>
                      )}
                      {!isEnabled && (
                        <span
                          className={`absolute top-1 right-1 text-xs ${!isEnabled ? 'opacity-60' : ''}`}
                        >
                          🔒
                        </span>
                      )}
                    </NavLink>
                  </Fragment>
                );
              })}
            </div>
            <div className="flex flex-col gap-1 items-stretch">
              {visibleBottomNavList?.map((navItem) => {
                const { id, link, icon, name } = navItem;
                return (
                  <NavLink
                    key={id}
                    to={link || '#'}
                    {...getRoutePrefetchHandlers(link)}
                    onClick={(e) => handleSidebarLinkClick(e, link)}
                    /* Same tile style as the section above; this half of the rail had its own
                       geometry (h-14 w-17), its own selected colour (solid bg-ucass-primary-200
                       on near-black text, 2.5:1) and white inactive tiles that stayed white in
                       dark mode. The old hover was also built as `hover:${cond ? 'a b' : 'c'}`,
                       which emits `hover:text-gray-700 bg-primary` — so `bg-primary` applied
                       unconditionally and painted every tile. */
                    className={({ isActive }) => railItemClass(Boolean(link && isActive), true)}
                  >
                    <div className="flex flex-col items-center justify-center gap-1.5">
                      <Icon
                        name={`${icon}` as IconType}
                        className="h-[1.2rem] w-[1.2rem] relative"
                      />

                      <small className="mcm-rail-label">{name}</small>
                    </div>
                  </NavLink>
                );
              })}
            </div>
          </div>
        </div>
      </section>
  );
};

export default Sidebar;
