import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  CalendarClock,
  CalendarDays,
  ChartColumnIncreasing,
  History,
  MessageSquareText,
  PhoneCall,
  PhoneIncoming,
  PhoneOutgoing,
  Target,
  TreePalm,
  UserRoundCheck,
  UsersRound,
  Voicemail,
  type LucideIcon,
} from 'lucide-react';
import { Icon } from '@/assets/icons/icon';
import type { IconType } from '@/assets/icons/type';
import { Accordion, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useUser } from '@/hooks/use-user';
import { getRoutePrefetchHandlers } from '@/router/route-prefetch';
import './sidebar-polish.css';
interface GreetingSidebarItem {
  title: string;
  path: string;
  value: string;
  type: 'normal' | 'accordion';
  /* Each report has its own picture. Several used to share one (Call History
     and Local Call List both a phone, the five workforce reports the same bar
     chart), so the list read as a column of identical marks. */
  icon: string | LucideIcon;
  visible?: boolean;
  enabled?: boolean;
  access?: boolean;
}
const greetingSidebarArr = (features: any): GreetingSidebarItem[] => {
  const reportsAccess = features?.plan_features?.reports?.action || {};
  const items: (GreetingSidebarItem | false | undefined)[] = [
    {
      title: 'Call History',
      path: '/reports/call-history',
      value: 'call-history',
      type: 'normal',
      icon: History,
    },
    {
      title: 'Local Call List',
      path: '/reports/local-call-list',
      value: 'local-call-list',
      type: 'normal',
      icon: PhoneCall,
    },
    {
      title: 'Outbound',
      path: '/reports/outbound',
      value: 'outbound',
      type: 'normal',
      icon: PhoneOutgoing,
    },
    {
      title: 'Inbound',
      path: '/reports/inbound',
      value: 'inbound',
      type: 'normal',
      icon: PhoneIncoming,
    },
    {
      title: 'Voicemail',
      path: '/reports/voicemail',
      value: 'voicemail',
      type: 'normal',
      icon: Voicemail,
    },
    // {
    //   title: 'Call Recording',
    //   path: '/reports/call-recording',
    //   value: 'call-recording',
    //   type: 'normal',
    //   icon: 'Disc',
    //   enabled:
    //     Boolean(features?.plan_features?.advance_call_management?.access?.RECORDING) &&
    //     Boolean(reportsAccess?.call_recording_listen),
    // },
    {
      title: 'Call Volume',
      path: '/reports/call-volume',
      value: 'call-volume',
      type: 'normal',
      icon: ChartColumnIncreasing,
    },
    {
      title: 'Activity',
      path: '/reports/activity',
      value: 'activity',
      type: 'normal',
      icon: Activity,
    },
    {
      title: 'Agent Reports',
      path: '/reports/agent-reports',
      value: 'agent-reports',
      type: 'normal',
      icon: UserRoundCheck,
    },
    {
      title: 'Schedules',
      path: '/reports/workforce/schedules',
      value: 'workforce-schedules',
      type: 'normal',
      icon: CalendarDays,
    },
    {
      title: 'Adherence',
      path: '/reports/workforce/adherence',
      value: 'workforce-adherence',
      type: 'normal',
      icon: Target,
    },
    {
      title: 'Time off',
      path: '/reports/workforce/time-off',
      value: 'workforce-time-off',
      type: 'normal',
      icon: TreePalm,
    },
    {
      title: 'Coverage',
      path: '/reports/workforce/coverage',
      value: 'workforce-coverage',
      type: 'normal',
      icon: UsersRound,
    },
    {
      title: 'Scheduled',
      path: '/reports/scheduled',
      value: 'scheduled',
      type: 'normal',
      icon: CalendarClock,
    },
    {
      title: 'SMS-Log',
      path: '/reports/sms-log',
      value: 'sms-log',
      type: 'normal',
      icon: MessageSquareText,
      enabled: Boolean(reportsAccess?.sms),
    },
  ];

  return items.filter(Boolean) as GreetingSidebarItem[];
};

const Sidebar = () => {
  const { features } = useCompanyFeatures();
  const { user = {} } = useUser();
  const IS_ADMIN = user?.user_info?.role === 'ADMIN';

  const [activeItem, setActiveItem] = useState('');
  const sideBarItems = greetingSidebarArr(features).filter((item) => {
    if (IS_ADMIN) return true;
    return item?.visible !== false;
  });
  return (
    <div className="mcm-cmpnav flex w-full overflow-x-auto overflow-y-hidden md:h-[calc(100vh_-_8.5rem)] md:flex-col md:overflow-y-auto md:overflow-x-hidden">
      <div className="mcm-cmpnav-list flex h-full min-w-max flex-row gap-1 p-2 md:min-w-0 md:flex-col md:gap-0 md:p-0">
        {sideBarItems?.map(({ type, icon = '', path, title, value, enabled }, index: number) => {
          if (type === 'accordion') {
            return (
              <Accordion
                key={index}
                type="single"
                collapsible
                value={activeItem}
                onValueChange={(v) => {
                  setActiveItem((p) => (p === v ? '' : v));
                }}
              >
                <AccordionItem value={value} className="">
                  <AccordionTrigger className="p-0 items-center">
                    <Tile
                      {...{ title, path, icon, enabled }}
                      isAccordionTrigger={true}
                      className="w-full"
                    />
                  </AccordionTrigger>
                </AccordionItem>
              </Accordion>
            );
          } else {
            return <Tile key={index} {...{ title, path, icon, enabled }} />;
          }
        })}
      </div>
    </div>
  );
};

export default Sidebar;

const Tile = ({ title, path, icon, isAccordionTrigger = false, enabled }: any) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isActive = pathname === path || (path === '/reports' && pathname.includes('/call-logs'));
  const isEnabled = enabled !== false;
  const Glyph: LucideIcon | null = typeof icon === 'string' ? null : icon;

  const handleClick = () => {
    if (isAccordionTrigger || !isEnabled || !path) return;
    navigate(path);
  };

  return (
    <div
      /* mcm-cmpnav-* : the Campaign sidebar's row look (sidebar-polish.css). */
      className={`mcm-cmpnav-item${isActive ? ' is-active' : ''}${!isEnabled ? ' is-locked' : ''} flex h-10 min-w-max items-center gap-2 rounded-lg border border-transparent px-3 cursor-pointer md:h-14 md:w-full md:min-w-0 md:rounded-none md:border-0 ${isActive ? 'text-primary bg-ucass-primary-200/50 border-primary md:border-r-2 md:border-r-primary' : 'text-gray-900/80 hover:bg-gray-50'} ${!isEnabled ? 'text-gray-400 opacity-60' : ''}`}
      {...getRoutePrefetchHandlers(path)}
      onClick={handleClick}
    >
      {Glyph ? (
        <Glyph className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden />
      ) : (
        <Icon name={icon as IconType} className="h-5 w-5 shrink-0" />
      )}
      <p className="truncate text-sm font-medium">{title}</p>
      {!isEnabled && <span className="text-xs">🔒</span>}
    </div>
  );
};
