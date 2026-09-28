import { Icon } from '@/assets/icons/icon';
import type { IconType } from '@/assets/icons/type';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useUser } from '@/hooks/use-user';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, } from 'lucide-react';
import { getRoutePrefetchHandlers } from '@/router/route-prefetch';

const canShowItem = (item: any, isAdmin: boolean) => {
  if ('visible' in item && item.visible !== true) return false;

  if (isAdmin) return true;

  return true;
};

const adminSettingArr = (features: any, IS_ADMIN: boolean) =>
  [
    {
      title: 'Account & Sites',
      path: '/admin-settings/company-info',
      value: 'company-info',
      type: 'normal',
      icon: 'CompayIcon',
      visible: Boolean(features?.plan_features?.account_setting?.access?.SITE?.action?.view),
      enabled: true,
    },
    {
      title: 'Users',
      type: 'accordion',
      value: 'users',
      icon: 'UserCircleIcon',
      visible:
        IS_ADMIN ||
        Boolean(features?.plan_features?.account_setting?.access?.USER?.action?.view),
      enabled: true,
      children: [
        {
          title: 'Extension',
          icon: 'ExtensionIcon',
          path: '/admin-settings/users/extension',
        },
        {
          title: 'Role',
          icon: 'RoleIcon',
          path: '/admin-settings/users/role',
          enabled: IS_ADMIN,
          visible: IS_ADMIN,
        },
        {
          title: 'Department',
          icon: 'DepartmentIcon1',
          path: '/admin-settings/users/department',
          enabled: Boolean(features?.plan_features?.phone_system_action?.access?.DEPARTMENT),
          visible: Boolean(features?.plan_features?.phone_system_action?.action?.view),
        },
      ].filter(Boolean),
    },
    {
      title: 'Numbers',
      type: 'accordion',
      value: 'numbers',
      icon: 'HashIcon',
      enabled: true,
      visible: Boolean(features?.plan_features?.virtual_numbers?.action?.view),
      children: [
        {
          title: 'All Number',
          path: '/admin-settings/numbers/all',
          icon: 'AllNumberIcon',
        },
        {
          title: 'Identities & Address',
          path: '/admin-settings/numbers/identities',
          icon: 'AllNumberIcon',
          extraActiveTab: ['addresses', 'verifications'],
        },
        {
          title: 'Number In Use',
          path: '/admin-settings/numbers/in-use',
          icon: 'TickCircleIcon',
        },
        {
          title: 'Unused Number',
          path: '/admin-settings/numbers/inventory',
          icon: 'InventoryIcon',
        },
      ].filter(Boolean),
    },
    {
      title: 'Phone System',
      type: 'accordion',
      value: 'phone',
      icon: 'PhoneSystemIcon',
      enabled:
        Boolean(features?.plan_features?.phone_system_action?.IS_SHOW) &&
        (Boolean(features?.plan_features?.phone_system_action?.access?.IVR) ||
          Boolean(features?.plan_features?.phone_system_action?.access?.DEPARTMENT) ||
          Boolean(features?.plan_features?.phone_system_action?.access?.QUEUE)),

      visible: Boolean(features?.plan_features?.phone_system_action?.action?.view),
      children: [
        {
          title: 'Preferences',
          path: '/admin-settings/phone/preferences',
          icon: 'SettingsIcon',
          enabled: true,
          visible: true,
        },
        {
          title: 'Call Queues',
          path: '/admin-settings/phone/call-queue',
          icon: 'CallQueue',
          enabled: Boolean(features?.plan_features?.phone_system_action?.access?.QUEUE),
          visible: Boolean(features?.plan_features?.phone_system_action?.action?.view),
        },
        {
          title: 'IVR Menus',
          path: '/admin-settings/phone/ivr-menus',
          icon: 'PhoneCallingLine',
          enabled: Boolean(features?.plan_features?.phone_system_action?.access?.IVR),
          visible: Boolean(features?.plan_features?.phone_system_action?.action?.view),
        },
        {
          title: 'Shared Line',
          path: '/admin-settings/phone/shared-line',
          icon: 'Share',
          enabled: Boolean(features?.plan_features?.phone_system_action?.access?.DEPARTMENT),
          visible: Boolean(features?.plan_features?.phone_system_action?.action?.view),
        },
      ].filter(Boolean),
    },
    {
      title: 'AI Tools',
      type: 'accordion',
      value: 'knowledge',
      icon: 'AIBrainIcon',
      enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
      visible:
        Boolean(features?.plan_features?.ai?.action?.agent?.view) ||
        Boolean(features?.plan_features?.ai?.action?.knowledge_base?.view),
      children: [
        {
          title: 'AI Receptionists',
          path: '/admin-settings/knowledge/ai-receptionist',
          icon: 'RiChatVoiceLine',
          enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
          visible: Boolean(features?.plan_features?.ai?.IS_SHOW),
        },
        {
          title: 'Chat Agents',
          path: '/admin-settings/knowledge/ai-agent',
          icon: 'UsersGroupLine',
          extraActiveTab: ['create-agent', 'configure-ai-agent', 'browse-templates'],
          enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
          visible: Boolean(features?.plan_features?.ai?.action?.agent?.view),
        },
        {
          title: 'Playground',
          path: '/admin-settings/knowledge/playground',
          icon: 'Play',
          enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
          visible: Boolean(features?.plan_features?.ai?.IS_SHOW),
        },
        {
          title: 'Domain',
          path: '/admin-settings/knowledge/domain',
          icon: 'GlobeIcon',
          visible: false,
          enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
        },
        {
          title: 'Sessions',
          path: '/admin-settings/knowledge/ai-bot-session',
          icon: 'AIChatIcon',
          enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
          visible: Boolean(features?.plan_features?.ai?.IS_SHOW),
        },

        {
          title: 'Settings',
          path: '/admin-settings/knowledge/ai-settings',
          icon: 'SettingsIcon',
          enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
          visible: Boolean(features?.plan_features?.ai?.IS_SHOW),
        },
      ].filter(Boolean),
    },
    {
      key: 'admin-settings.social_media_channels',
      id: 'social_media_channels',
      title: 'Social Media Channels',
      path: '/admin-settings/social-media-channels',
      icon: 'ShareIcon',
      enabled: Boolean(features?.plan_features?.omni_channel?.IS_SHOW),
      visible: Boolean(features?.plan_features?.omni_channel?.action?.view),
    },

    {
      key: 'admin-settings.template',
      id: 'templates',
      title: 'Templates',
      icon: 'Templates',
      type: 'accordion',
      value: 'template',
      children: [
        {
          key: 'admin-settings.template.user_settings',
          id: 'user_settings',
          title: 'User Settings',
          path: '/admin-settings/templates/user-settings',
          icon: 'SettingsUserIcon2',
        },
        {
          key: 'admin-settings.template.call_handling',
          id: 'call_handling',
          title: 'Call Handling',
          path: '/admin-settings/templates/call-handling',
          icon: 'PersonSupport',
          enabled: Boolean(features?.plan_features?.phone_system_action?.access?.DEPARTMENT),
          visible: Boolean(features?.plan_features?.phone_system_action?.action?.view),
        },
      ],
    },
    {
      key: 'admin-settings.calling_rates',
      id: 'calling_rates',
      title: 'SMS/Calling Rates',
      icon: 'DollarSignCircle',
      type: 'accordion',
      value: 'call-rates',
      enabled: Boolean(features?.plan_features?.calling_rates?.IS_SHOW),
      visible: Boolean(features?.plan_features?.calling_rates?.action?.view),
      children: [
        {
          key: 'admin-settings.calling_rates.outbound_rates',
          id: 'outbound_rates',
          title: 'Rate Details',
          path: '/admin-settings/calling-rates/outbound-rates',
          icon: 'CallOutgoing',
        },
      ].filter(Boolean),
    },
    {
      title: 'Billing',
      type: 'accordion',
      value: 'billing',
      icon: 'Billing',
      enabled: Boolean(features?.plan_features?.billing?.IS_SHOW),
      visible: Boolean(features?.plan_features?.billing?.action?.view),
      children: [
        {
          title: 'Plan',
          path: '/admin-settings/billing/plan',
          icon: 'BillingPlanIcon',
        },
        {
          title: 'Purchase',
          path: '/admin-settings/billing/purchase',
          icon: 'Cart',
        },
        {
          title: 'Invoices',
          path: '/admin-settings/billing/invoices',
          icon: 'InvoiceIcon',
        },
      ].filter(Boolean),
    },
    {
      key: 'admin-settings.compliance',
      id: 'compliance',
      title: '10DLC Compliance',
      icon: 'FileCheckIcon',
      type: 'accordion',
      value: 'compliance',
      enabled: Boolean(IS_ADMIN),
      visible: Boolean(IS_ADMIN),
      children: [
        {
          key: 'admin-settings.compliance.10DLCBrands',
          id: '10DLCBrands',
          title: 'Brands',
          path: '/admin-settings/compliance/brands',
          icon: 'BoxBrandsIcon',
        },
        {
          key: 'admin-settings.compliance.10DLCCompaigns',
          id: '10DLCCompaigns',
          title: 'Campaigns',
          path: '/admin-settings/compliance/brands/campaigns',
          icon: 'DepartmentIcon',
        },
        {
          key: 'admin-settings.compliance.reseller',
          id: '10DLCReseller',
          title: 'Reseller',
          path: '/admin-settings/compliance/brands/reseller',
          icon: 'DepartmentIcon',
        },
      ].filter(Boolean),
    },
  ]
    ?.filter(Boolean)
    ?.filter((item) => {
      if ((item as any)?.visible === false) return false;
      if (IS_ADMIN) return true;
      return item?.visible !== false;
    });

const Sidebar = () => {
  const [manualActiveItem, setManualActiveItem] = useState<{ pathname: string; value: string } | null>(null);
  const [mobileExpandedItem, setMobileExpandedItem] = useState<{ pathname: string; value: string } | null>(null);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user = {} } = useUser();
  const { features } = useCompanyFeatures();
  const IS_ADMIN = user?.user_info?.role === 'ADMIN';
  const settingsItems = useMemo(() => adminSettingArr(features, IS_ADMIN), [features, IS_ADMIN]);
  const matchesChildItem = (child: any) =>
    (child?.path ? pathname?.startsWith(child.path) : false) ||
    child?.extraActiveTab?.some((segment: string) => pathname?.includes(segment));
  const matchesTopLevelItem = (item: any) =>
    (item?.path ? pathname?.startsWith(item.path) : false) ||
    item?.children?.some((child: any) => matchesChildItem(child));

  const activeItem = useMemo(() => {
    if (!pathname) return '';
    const matchedParent = settingsItems?.find((item: any) => matchesTopLevelItem(item));
    return matchedParent?.value || '';
  }, [pathname, settingsItems]);

  const hasManualActiveItem = manualActiveItem?.pathname === pathname;
  const hasMobileExpandedItem = mobileExpandedItem?.pathname === pathname;
  const openAccordionItem = hasManualActiveItem ? manualActiveItem.value : activeItem;
  const responsiveExpandedItem = hasMobileExpandedItem ? mobileExpandedItem.value : activeItem;

  useEffect(() => {
    const runResize = () => window.dispatchEvent(new Event('resize'));
    const frameId = window.requestAnimationFrame(runResize);
    const timeoutId = window.setTimeout(runResize, 180);

    return () => {
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(timeoutId);
    };
  }, [responsiveExpandedItem, pathname]);

  const activeResponsiveItem = settingsItems?.find(
    (item: any) => item?.value === responsiveExpandedItem,
  );
  const activeResponsiveChildren =
    activeResponsiveItem?.type === 'accordion'
      ? (activeResponsiveItem?.children || []).filter((child: any) => canShowItem(child, IS_ADMIN))
      : [];

  const handleResponsiveTabClick = (item: any) => {
    if (item?.type === 'accordion') {
      const visibleChildren = (item?.children || []).filter((child: any) =>
        canShowItem(child, IS_ADMIN),
      );
      const isSameExpanded = responsiveExpandedItem === item?.value;

      setMobileExpandedItem({
        pathname,
        value: isSameExpanded ? '' : item?.value || '',
      });

      const hasActiveChild = visibleChildren.some((child: any) =>
        pathname?.startsWith(child?.path),
      );
      const hasChildTabMatch = visibleChildren.some((child: any) => matchesChildItem(child));
      const firstEnabledChild = visibleChildren.find((child: any) => child?.enabled !== false);
      if (!isSameExpanded && !hasActiveChild && !hasChildTabMatch && firstEnabledChild?.path) {
        navigate(firstEnabledChild.path);
      }
      return;
    }

    setMobileExpandedItem({ pathname, value: '' });
    if (item?.path) navigate(item.path);
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      <div className="flex flex-col gap-3 overflow-x-hidden overflow-y-auto px-3 py-3 lg:hidden">
        <div className="-mx-3 overflow-x-auto px-3">
          <div className="flex min-w-max gap-2 pb-1">
            {settingsItems?.map((item: any, index: number) => {
              const isCurrent = matchesTopLevelItem(item);
              const visibleChildren = (item?.children || []).filter((child: any) =>
                canShowItem(child, IS_ADMIN),
              );
              const prefetchPath =
                item?.path ||
                visibleChildren.find((child: any) => child?.enabled !== false)?.path;

              return (
                <button
                  key={`${item?.value || item?.path || item?.title}-${index}`}
                  type="button"
                  onClick={() => handleResponsiveTabClick(item)}
                  {...getRoutePrefetchHandlers(prefetchPath)}
                  className={`flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium whitespace-nowrap transition-colors ${isCurrent
                    ? 'border-primary bg-ucass-primary-200/60 text-primary'
                    : 'border-gray-200 bg-white text-gray-700'
                    } ${item?.enabled === false ? 'cursor-not-allowed opacity-60' : ''}`}
                  disabled={item?.enabled === false}
                >
                  <Icon name={item?.icon as IconType} className="h-4.5 w-4.5 p-0.5" />
                  <span>{item?.title}</span>
                  {item?.type === 'accordion' && (
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 transition-transform ${mobileExpandedItem === item?.value ? 'rotate-180' : ''
                        }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {!!activeResponsiveChildren.length && (
          <div className="min-h-[9rem] overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
            <div className="border-b border-gray-200 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                {activeResponsiveItem?.title}
              </p>
            </div>
            <div className="flex flex-col">
              {activeResponsiveChildren.map(
                ({ title, path, icon, extraActiveTab, enabled }: any, index: number) => {
                  const isChildActive =
                    pathname === path ||
                    extraActiveTab?.some((segment: string) => pathname?.includes(segment));

                  return (
                    <button
                      key={`${path || title}-${index}`}
                      type="button"
                      onClick={() => path && navigate(path)}
                      {...getRoutePrefetchHandlers(path)}
                      disabled={enabled === false}
                      className={`flex min-h-11 w-full items-center gap-3 border-b border-gray-100 px-4 py-3 text-left text-sm font-medium last:border-b-0 ${isChildActive
                        ? 'bg-ucass-primary-200/50 text-primary'
                        : 'bg-white text-gray-700'
                        } ${enabled === false ? 'cursor-not-allowed opacity-60' : ''}`}
                    >
                      <Icon name={icon as IconType} className="h-4.5 w-4.5 shrink-0 p-0.5" />
                      <span className="truncate">{title}</span>
                    </button>
                  );
                },
              )}
            </div>
          </div>
        )}
      </div>

      <div className="hidden h-full min-h-0 overflow-y-auto overflow-x-hidden lg:flex lg:flex-col">
        <div className="h-full min-h-0 divide-y divide-gray-200">
          {settingsItems?.map(
            ({ type, icon = '', path, title, children, value, enabled }, index: number) => {
              const isActive = value === activeItem;
              if (type === 'accordion') {
                const visibleChildren = (children || [])?.filter((child) =>
                  canShowItem(child, IS_ADMIN),
                );

                if (visibleChildren?.length === 0) return null;
                return (
                  <Accordion
                    key={index}
                    type="single"
                    value={openAccordionItem}
                    onValueChange={(v) => setManualActiveItem({ pathname, value: v })}
                    collapsible
                  >
                    <AccordionItem value={value} className="">
                      <AccordionTrigger className="p-0 items-center" isActive={isActive}>
                        <div className="flex items-center w-full px-3 h-14 gap-2 cursor-pointer font-medium whitespace-nowrap">
                          <Icon name={icon as IconType} className="w-6 h-6 p-0.5" />
                          {title}
                        </div>
                      </AccordionTrigger>
                      <AccordionContent className="border md:border-0  md:bg-ucass-primary-200/20 bg-white z-10 relative">
                        {visibleChildren?.map(
                          ({ title, path, icon, extraActiveTab, enabled }: any, index: number) => {
                            return (
                              <Tile
                                key={index}
                                {...{ title, path, icon, extraActiveTab, children, enabled }}
                              />
                            );
                          },
                        )}
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>
                );
              } else {
                return <Tile key={index} {...{ title, path, icon, children, enabled }} />;
              }
            },
          )}
        </div>
      </div>
    </div>
  );
};

export default Sidebar;

const Tile = ({ title, path, icon, extraActiveTab, children, enabled }: any) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isEnabled = enabled !== false;

  const isActive =
    pathname === path || extraActiveTab?.some((segment: string) => pathname?.includes(segment));
  const isChildrenExist = Boolean(children && children?.length);
  return (
    <div
      className={`flex items-center w-full px-3 min-h-14 h-14 gap-2 cursor-pointer ${isActive ? (isChildrenExist ? 'text-primary' : 'text-primary bg-ucass-primary-200/50 border-r-primary border-r-2') : 'text-gray-900/80'} ${isChildrenExist ? 'pl-10' : ''} ${!isEnabled ? 'text-gray-400 opacity-60' : ''}`}
      {...getRoutePrefetchHandlers(path)}
      onClick={() => {
        if (!isEnabled || !path) return;
        navigate(path);
      }}
    >
      <Icon name={icon as IconType} className="w-5 h-5 p-0.5" />
      <p title={title} className="font-medium truncate text-sm">
        {title}
      </p>
      {!isEnabled && <span className="text-xs">🔒</span>}
    </div>
  );
};
