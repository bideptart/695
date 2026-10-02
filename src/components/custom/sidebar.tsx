import { Icon } from '@/assets/icons/icon';
import { useAreaNav } from './use-area-nav';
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
  /**
   * Set only when `link` carries a `?view=` query of its own (Tasks and
   * Calendar both point at `/calendar`, distinguished only by this). It
   * tells the rail's active-item check to compare the query instead of
   * just the path, the same way an area's own AREA_VIEWS items do.
   */
  viewKey?: string;
}

export const navList = (features: any, IS_ADMIN: boolean, hasFaxLine = false): NavItem[] =>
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
      /* The company's park lot. Ungated, like Phone: whoever can take a call
         can take a parked one, agent or admin. */
      id: 17,
      name: 'Call Park',
      link: '/call-park',
      icon: 'ParkIcon',
    },
    {
      id: 8,
      name: 'Chat',
      link: '/messenger',
      icon: 'MessageIcon',
      enabled: Boolean(features?.plan_features?.chat?.IS_SHOW),
      visible: Boolean(features?.plan_features?.chat?.action?.view),
    },
    {
      id: 12,
      name: 'Agent Chat',
      link: '/agent-chat',
      /* Customers' web chats handled by agents, not the team's own Chat -
         it had Chat's speech bubble, so the two rail items looked identical. */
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
      /* Somebody who has been given a fax line needs Inbox to use it, whatever
         their plan's messaging switches say (hooks/use-my-fax-lines.ts). */
      enabled: Boolean(features?.plan_features?.messages?.IS_SHOW) || hasFaxLine,
      visible:
        hasFaxLine ||
        Boolean(features?.plan_features?.messages?.action?.send_fax) ||
        Boolean(features?.plan_features?.messages?.action?.send_message) ||
        Boolean(features?.plan_features?.messages?.action?.send_mms),
    },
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
    /* Tasks and Calendar used to live behind the header's "+" quick menu.
       Both belong to the agent's own work the same way Phone/Chat/Campaign
       do, so they move here rather than getting an area of their own. */
    {
      id: 15,
      name: 'Tasks',
      link: '/calendar?view=task-list',
      icon: 'TaskIcon',
      viewKey: 'task-list',
    },
    {
      id: 16,
      name: 'Calendar',
      link: '/calendar?view=calendar',
      icon: 'CalendarIcon',
      viewKey: 'calendar',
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
  const { groupChatUnreadCount, directMessageUnreadCount, aiChatRequests, unreadTaskCount = 0 } =
    useSocketEvents();
  const totalUnreadCount = (groupChatUnreadCount || 0) + (directMessageUnreadCount || 0);
  const pendingAiChatCount = Array.isArray(aiChatRequests)
    ? aiChatRequests.filter((r: any) => r?.status === 'pending').length
    : 0;
  // The rail shows one area at a time, matching whichever area the top nav has
  // lit, and disappears entirely when that area holds a single item.
  const { railTop: visibleNavList, railBottom: visibleBottomNavList, hasRail } = useAreaNav();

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

    if (event.button !== 0 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) {
      return;
    }

    event.preventDefault();
    prefetchRoute(link);
    navigate(link, { flushSync: true });
  };

  const renderRailItem = (navItem: any, index: number) => {
                const { id, link, icon, name, enabled, viewKey, sep } = navItem;
                // A view item shares its path with every sibling, so the `?view=`
                // value decides which is lit — path alone would light them all.
                // A `hrefKind` item (Monitoring, Agent Activity) carries a
                // `viewKey` too, for the URL query it can't read - one look at
                // `link` tells them apart, and it goes back to a plain path
                // match, since nothing else shares that path with it.
                const section = (value: string) =>
                  `/${(value || '').split('?')[0].split('/').filter(Boolean)[0] || ''}`;
                const activeLink = viewKey && link.includes('?')
                  ? pathname?.startsWith(link.split('?')[0]) && currentView === viewKey
                  : pathname?.startsWith(link) ||
                    (!!pathname && section(pathname) === section(link));
                const isEnabled = enabled !== false;

                return (
                  <Fragment key={`${id}${index}`}>
                    {sep ? (
                      <span aria-hidden className="my-1 h-px w-8 shrink-0 bg-gray-200" />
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
                      className={({ isActive }) => {
                        /* `isActive` compares pathnames only, so every
                           `/directory?view=…` sibling reads as active and the
                           whole rail lights up. A view item is lit by
                           `activeLink`, which checks the view, and nothing else. */
                        const lit = viewKey ? activeLink : activeLink || isActive;
                        /* Hover is the same quiet grey as the header's area
                           buttons (.mcm-areanav-btn:hover, #f1f5f9 / #0f172a),
                           so both bars answer a pointer the same way. Blue is
                           kept for the page you are on only. */
                        return `min-h-13 w-16 flex items-center justify-center rounded-lg relative py-1.5 transition-colors ${
                          lit
                            ? 'bg-ucass-active-bg text-ucass-active'
                            : !isEnabled
                              ? 'bg-transparent text-gray-400 cursor-not-allowed'
                              : 'bg-transparent text-gray-700 hover:bg-[#f3f4f6] hover:text-[#374151]'
                        }`;
                      }}
                      // className={({ isActive }) =>
                      //   `h-14 w-17 flex items-center justify-center rounded-lg hover:bg-ucass-primary-200 relative ${
                      //     activeLink || isActive
                      //       ? 'bg-ucass-primary-200 text-primary hover:text-primary'
                      //       : 'bg-white text-gray-700'
                      //   } hover:${activeLink || isActive ? 'text-gray-700 bg-primary' : 'text-primary'}`
                      // }
                    >
                      <div
                        className={`flex flex-col items-center justify-center gap-1 ${
                          !isEnabled ? 'opacity-60' : ''
                        }`}
                      >
                        <Icon
                          name={`${icon}` as IconType}
                          className="h-[1.15rem] w-[1.15rem] relative"
                        />
                        {/* Two-word labels ("External Contacts") stack rather
                            than truncate — the tile is 64px wide, so one line
                            would cut them off mid-word. */}
                        <small className="mcm-rail-label">{name}</small>
                      </div>
                      {isEnabled && navItem?.name === 'Chat' && totalUnreadCount > 0 && (
                        <span className="bg-primary absolute text-white font-normal rounded-full top-[2px] right-[2px] px-1 border-white border-2 text-xs min-w-5 min-h-5 flex items-center justify-center ">
                          {totalUnreadCount > 9 ? '9+' : totalUnreadCount}
                        </span>
                      )}
                      {/* {isEnabled && navItem?.name === 'Agent Chat' && aiChatUnreadCount > 0 && (
                          <span className="bg-primary absolute text-white font-normal rounded-full top-[2px] right-[2px] px-1 border-white border-2 text-xs min-w-5 min-h-5 flex items-center justify-center ">
                            {aiChatUnreadCount > 9 ? '9+' : aiChatUnreadCount} */}
                      {isEnabled && navItem?.name === 'Agent Chat' && pendingAiChatCount > 0 && (
                        <span className="bg-primary absolute text-white font-normal rounded-full top-[2px] right-[2px] px-1 border-white border-2 text-xs min-w-5 min-h-5 flex items-center justify-center ">
                          {pendingAiChatCount > 9 ? '9+' : pendingAiChatCount}
                        </span>
                      )}
                      {isEnabled && navItem?.name === 'Tasks' && unreadTaskCount > 0 && (
                        <span className="bg-primary absolute text-white font-normal rounded-full top-[2px] right-[2px] px-1 border-white border-2 text-xs min-w-5 min-h-5 flex items-center justify-center ">
                          {unreadTaskCount > 9 ? '9+' : unreadTaskCount}
                        </span>
                      )}
                      {/* A meeting is the one place the rail can be reached from
                          a page that is not a rail page at all (/video-meet),
                          so Video carries a live dot as well as the blue tile -
                          the tile alone reads as "this section", the dot reads
                          as "you are in it right now". */}
                      {isEnabled &&
                        navItem?.name === 'Video' &&
                        pathname?.startsWith('/video') && (
                          <span
                            aria-hidden="true"
                            className="bg-emerald-500 absolute rounded-full top-[6px] right-[6px] h-2.5 w-2.5 border-2 border-white"
                          />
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
  };

  // Home has no rail in the console, and neither does any area that narrows to
  // a single item — a one-item column only restates the page you are on.
  if (!hasRail) return null;

  return (
    <>
      <section
        aria-label="Section navigation"
        className="mcm-desktop-rail fixed left-0 z-20 hidden w-20 border-r border-gray-200 bg-white md:block"
      >
        {/* This wrapper had no height, so the scroller's `h-full` below
            resolved against auto and never constrained anything — the views
            past the fold simply overflowed the rail with no way to reach
            them. */}
        <div className="flex h-full min-h-0 flex-col items-center">
          {/* The brand moved into the top bar, so the rail is nav only. */}
          <div className="rail-scroll flex h-full min-h-0 flex-col justify-between gap-1 overflow-y-auto px-2 w-full pt-4 pb-3">
            <div className="flex flex-col gap-1.5 items-center">
              {visibleNavList?.map((navItem: any, index: number) => renderRailItem(navItem, index))}
            </div>
            <div className="flex flex-col gap-1 items-center">
              {visibleBottomNavList?.map((navItem) => {
                const { id, link, icon, name } = navItem;
                return (
                  // <Tooltip key={id}>
                  //   <TooltipTrigger>
                  <NavLink
                    key={id}
                    to={link || '#'}
                    {...getRoutePrefetchHandlers(link)}
                    onClick={(e) => handleSidebarLinkClick(e, link)}
                    className={({ isActive }) =>
                      `h-14 w-17 flex items-center justify-center rounded-lg transition-colors ${
                        link && isActive
                          ? 'bg-ucass-primary-200 text-primary'
                          : 'bg-white text-gray-700 hover:bg-[#f1f5f9] hover:text-[#0f172a]'
                      }`
                    }
                  >
                    <div className="flex flex-col items-center justify-center gap-1">
                      <Icon
                        name={`${icon}` as IconType}
                        className="h-[1.15rem] w-[1.15rem] relative"
                      />

                      <small className="text-[11px] leading-none">{name}</small>
                    </div>
                  </NavLink>
                  //   </TooltipTrigger>
                  //   <TooltipContent side="right">{name}</TooltipContent>
                  // </Tooltip>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </>
  );
};

export default Sidebar;
