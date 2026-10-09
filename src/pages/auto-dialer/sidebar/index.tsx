import { FC, ReactElement, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Ban,
  BarChart3,
  BookOpenText,
  CalendarClock,
  Headphones,
  Megaphone,
  ShieldCheck,
  Tag,
  Users,
} from 'lucide-react';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useCampaignAccess } from '@/hooks/use-campaign-access';
import { getRunningCampaigns } from '@/services/api';
import { getRoutePrefetchHandlers } from '@/router/route-prefetch';
import './sidebar-polish.css';

/* The Campaign rail, laid out as in the owner's campaigns-role prototype:
   the work first (Campaigns, the workspace, callbacks, leads), then a Setup
   group - "My work" for an agent, who only has their own results there.

   Who sees what follows the role layer (lib/campaign-role.ts): an agent never
   opens the Campaigns list, Leads or the setup screens, so those rows are not
   offered to them. The plan still gates the whole area: a company without
   campaigns sees every row locked. */

interface MenuItem {
  label: string;
  icon: ReactElement;
  path: string;
  /** Other paths that light this row (old addresses, child pages). */
  extraPaths?: string[];
  count?: number | null;
}

const CampaignSidebar: FC = () => {
  const { pathname } = useLocation();
  const { features } = useCompanyFeatures();
  const access = useCampaignAccess();
  const planOn = Boolean(features?.plan_features?.campaign?.IS_SHOW);

  /* Same query, key and timer as the workspace, so the count is the list
     the agent sees there and no second request is made while it is open. */
  const { data: running } = useQuery({
    queryKey: ['getRunningCampaignsList'],
    queryFn: () => getRunningCampaigns(),
    select: (data: any) => data?.data?.data?.result?.rows || [],
    refetchInterval: 20 * 1000,
    staleTime: 15 * 1000,
    enabled: planOn,
  });

  const { main, setup } = useMemo(() => {
    const ic = (C: typeof Megaphone) => <C className="w-5 h-5" aria-hidden="true" />;
    const main: MenuItem[] = [];
    if (access.can('list'))
      main.push({ label: 'Campaigns', icon: ic(Megaphone), path: '/campaign/all-campaigns' });
    main.push({
      label: access.isAgent ? 'My campaigns' : 'Campaign workspace',
      icon: ic(Headphones),
      path: '/campaign/my-campaigns',
      count: Array.isArray(running) ? running.length : null,
    });
    main.push({ label: 'My callbacks', icon: ic(CalendarClock), path: '/campaign/callbacks' });
    if (access.can('leadsView'))
      main.push({ label: 'Leads', icon: ic(Users), path: '/campaign/leads' });

    const setup: MenuItem[] = [];
    if (access.can('scriptsView'))
      setup.push({ label: 'Call scripts', icon: ic(BookOpenText), path: '/campaign/call-scripts' });
    if (access.can('outView'))
      setup.push({
        label: 'Outcomes',
        icon: ic(Tag),
        path: '/campaign/dispositions',
        extraPaths: ['/campaign/disposition-logs'],
      });
    if (access.can('dncView'))
      setup.push({ label: 'Do-not-call', icon: ic(Ban), path: '/campaign/dnc' });
    if (access.can('compView'))
      setup.push({ label: 'Compliance', icon: ic(ShieldCheck), path: '/campaign/compliance' });
    setup.push({
      label: access.isAgent ? 'My results' : 'Reports',
      icon: ic(BarChart3),
      path: '/campaign/reports',
      extraPaths: ['/campaign/logs'],
    });
    return { main, setup };
  }, [access, running]);

  const setupTitle = access.isAgent ? 'My work' : access.can('compEdit') ? 'Setup' : 'Setup · view';

  return (
    <div className="mcm-cmpnav flex w-full overflow-auto lg:h-[calc(100vh_-_8.5rem)] lg:flex-col">
      <div className="mcm-cmpnav-list flex h-full min-w-max flex-row lg:min-w-0 lg:flex-col">
        {main.map((item) => (
          <Tile key={item.path} {...item} enabled={planOn} pathname={pathname} />
        ))}
        {setup.length ? <div className="mcm-cmpnav-grp">{setupTitle}</div> : null}
        {setup.map((item) => (
          <Tile key={item.path} {...item} enabled={planOn} pathname={pathname} />
        ))}
      </div>
    </div>
  );
};

export default CampaignSidebar;

const Tile = ({
  label,
  path,
  icon,
  extraPaths = [],
  enabled,
  count,
  pathname,
}: MenuItem & { enabled: boolean; pathname: string }) => {
  const navigate = useNavigate();
  const isActive =
    pathname === path ||
    pathname.startsWith(path + '/') ||
    extraPaths.some((p) => pathname === p || pathname.startsWith(p + '/'));

  return (
    <div
      role="link"
      tabIndex={enabled ? 0 : -1}
      aria-current={isActive ? 'page' : undefined}
      aria-disabled={!enabled || undefined}
      className={`mcm-cmpnav-item${isActive ? ' is-active' : ''}${!enabled ? ' is-locked' : ''} flex h-12 min-w-max items-center gap-2 px-3 cursor-pointer lg:h-14 lg:w-full lg:min-w-0`}
      {...getRoutePrefetchHandlers(path)}
      onClick={() => {
        if (!enabled) return;
        navigate(path);
      }}
      onKeyDown={(e) => {
        if (!enabled) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          navigate(path);
        }
      }}
    >
      {icon}
      <p className="font-medium truncate text-sm">{label}</p>
      {count != null && count > 0 ? <span className="mcm-cmpnav-n">{count}</span> : null}
      {!enabled && <span className="text-xs" title="Not in your plan">🔒</span>}
    </div>
  );
};
