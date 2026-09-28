import { Icon } from '@/assets/icons/icon';
import type { IconType } from '@/assets/icons/type';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import LogoIcon from '@/assets/images/LogoIcon.svg';
// import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useUser } from '@/hooks/use-user';
import { useOrganization } from '@/hooks/use-organisation';
import { getEnv } from '@/lib/utils';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useEffect, useState, type MouseEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getRoutePrefetchHandlers, prefetchRoute } from '@/router/route-prefetch';

interface NavItem {
  id: number;
  name: string;
  link: string;
  isActive?: boolean;
  icon?: string;
  enabled?: boolean;
  visible?: boolean;
}

const navList = (features: any, IS_ADMIN: boolean): NavItem[] =>
  [
    {
      id: 1,
      name: 'Home',
      link: '/dashboard',
      icon: 'HomeIcon',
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
      enabled: Boolean(features?.plan_features?.chat?.IS_SHOW),
      visible: Boolean(features?.plan_features?.chat?.action?.view),
    },
    {
      id: 12,
      name: 'Agent Chat',
      link: '/agent-chat',
      icon: 'MessageIcon',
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
      name: 'Department',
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
    {
      id: 11,
      name: 'Integration',
      link: '/integration',
      icon: 'IntegrationIcon',
      enabled: Boolean(features?.plan_features?.integration?.IS_SHOW),
      visible: Boolean(features?.plan_features?.integration?.action?.view),
    },
  ]
    ?.filter(Boolean)
    ?.filter((item) => {
      if (IS_ADMIN) return true;
      return item?.visible !== false && item?.enabled !== false;
    });
const navListBottom = (features: any, IS_ADMIN: boolean): NavItem[] => {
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
  const { mainSiteInfo } = useOrganization();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { features } = useCompanyFeatures();
  const { user = {} } = useUser();
  const IS_ADMIN = user?.user_info?.role === 'ADMIN';
  const { groupChatUnreadCount, directMessageUnreadCount, aiChatRequests, unreadOmniCount } =
    useSocketEvents();

  const omniData = unreadOmniCount as any;
  const omniCount =
    typeof omniData === 'object' ? (omniData?.unreadOmniCount ?? 0) : Number(omniData) || 0;

  const totalUnreadCount =
    (groupChatUnreadCount || 0) + (directMessageUnreadCount || 0) + (omniCount || 0);
  const pendingAiChatCount = Array.isArray(aiChatRequests)
    ? aiChatRequests.filter((r: any) => r?.status === 'pending').length
    : 0;
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  useEffect(() => {
    setIsMobileSidebarOpen(false);
  }, [pathname]);

  const handleSidebarLinkClick = (
    event: MouseEvent<HTMLAnchorElement>,
    link: string,
    isEnabled = true,
  ) => {
    if (!isEnabled) {
      event.preventDefault();
      return;
    }

    setIsMobileSidebarOpen(false);

    if (event.button !== 0 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) {
      return;
    }

    event.preventDefault();
    prefetchRoute(link);
    navigate(link, { flushSync: true });
  };

  return (
    <>
      <button
        type="button"
        className={`fixed top-4 z-40 inline-flex h-7 w-7 items-center justify-center rounded-lg border border-ucass-active bg-ucass-active text-white shadow-sm transition-all duration-200 hover:bg-ucass-primary-200 hover:text-primary md:hidden ${
          isMobileSidebarOpen ? 'left-[5.25rem]' : 'left-3'
        }`}
        onClick={() => setIsMobileSidebarOpen((prev) => !prev)}
        aria-label={isMobileSidebarOpen ? 'Close sidebar menu' : 'Open sidebar menu'}
        aria-expanded={isMobileSidebarOpen}
        aria-controls="mobile-sidebar-nav"
      >
        {isMobileSidebarOpen ? (
          <ChevronLeft className="w-4.5 h-4.5" />
        ) : (
          <ChevronRight className="w-4.5 h-4.5" />
        )}
      </button>

      {isMobileSidebarOpen && (
        <button
          type="button"
          className="fixed inset-0 z-[25] bg-black/20 md:hidden"
          onClick={() => setIsMobileSidebarOpen(false)}
          aria-label="Close sidebar menu"
        />
      )}

      <section
        id="mobile-sidebar-nav"
        className={`fixed left-0 top-0 z-30 h-screen w-20 border-r border-gray-200 bg-white transition-transform duration-200 ${
          isMobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        } md:translate-x-0`}
      >
        <div className="flex flex-col items-center">
          <div className="h-16 p-2 w-full flex items-center justify-center border-b border-gray-200">
            <img
              src={
                mainSiteInfo?.small_logo
                  ? `${getEnv().VITE_API_BASE_URL}/${mainSiteInfo?.small_logo}`
                  : LogoIcon
              }
              alt="Logo"
              className="h-8 object-contain"
              loading="lazy"
            />
          </div>
          <div className="flex flex-col justify-between gap-1 h-[calc(100vh_-_4rem)] overflow-y-auto px-2 w-full py-2">
            <div className="flex flex-col gap-1 items-center">
              {navList(features, IS_ADMIN)?.map((navItem, index) => {
                const { id, link, icon, name, enabled } = navItem;
                const activeLink = pathname?.startsWith(link);
                const isEnabled = enabled !== false;

                return (
                  // <Tooltip key={`${id}${index}`}>
                  // {/* <TooltipTrigger> */}
                  <NavLink
                    key={`${id}${index}`}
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
                    className={({ isActive }) =>
                      `h-14 w-17 flex items-center justify-center rounded-lg relative ${
                        activeLink || isActive ? 'bg-ucass-active-bg text-ucass-active' : 'bg-white'
                      } hover:bg-ucass-active-bg  hover:text-ucass-active ${
                        !isEnabled ? 'text-gray-400' : 'text-gray-700'
                      } ${!isEnabled ? 'cursor-not-allowed' : ''}`
                    }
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
                      <small className="text-[11px] leading-none">{name}</small>
                    </div>
                    {isEnabled && navItem?.name === 'Chat' && totalUnreadCount > 0 && (
                      <span className="bg-primary absolute text-white font-normal me-2  rounded-full -top-[2px] left-[20px] px-1  border-white border-2 text-xs  min-w-5 min-h-5 flex items-center justify-center ">
                        {totalUnreadCount > 9 ? '9+' : totalUnreadCount}
                      </span>
                    )}
                    {/* {isEnabled && navItem?.name === 'Agent Chat' && aiChatUnreadCount > 0 && (
                          <span className="bg-primary absolute text-white font-normal me-2  rounded-full -top-[2px] left-[20px] px-1  border-white border-2 text-xs  min-w-5 min-h-5 flex items-center justify-center ">
                            {aiChatUnreadCount > 9 ? '9+' : aiChatUnreadCount} */}
                    {isEnabled && navItem?.name === 'Agent Chat' && pendingAiChatCount > 0 && (
                      <span className="bg-primary absolute text-white font-normal me-2  rounded-full -top-[2px] left-[20px] px-1  border-white border-2 text-xs  min-w-5 min-h-5 flex items-center justify-center ">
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
                  // {/* </TooltipTrigger> */}
                  //   {/* <TooltipContent side="right">
                  //     {!isEnabled ? 'Upgrade to unlock' : name}
                  //   </TooltipContent>
                  // </Tooltip> */}
                );
              })}
            </div>
            <div className="flex flex-col gap-1 items-center">
              {navListBottom(features, IS_ADMIN)?.map((navItem) => {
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
                      `h-14 w-17 flex items-center justify-center rounded-lg hover:bg-ucass-primary-200  ${
                        link && isActive
                          ? 'bg-ucass-primary-200 text-primary hover:text-primary'
                          : 'bg-white text-gray-700'
                      } hover:${link && isActive ? 'text-gray-700 bg-primary' : 'text-primary'}`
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
