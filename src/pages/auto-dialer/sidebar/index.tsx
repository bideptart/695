import { FC, ReactElement, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Ban,
  BarChart3,
  BookOpenText,
  CalendarClock,
  Headphones,
  ShieldCheck,
  Tag,
  Users,
  Volume2,
} from 'lucide-react';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useCampaignAccess } from '@/hooks/use-campaign-access';
import { calendarMeetingList, campaignList, getGroupList, getWorkableCampaigns } from '@/services/api';
import { mergeCallbacks } from '../callbacks/callback-model';
import { isMissingRoute, listCampaignCallbacks } from '../callbacks/callbacks-api';
import { getRoutePrefetchHandlers } from '@/router/route-prefetch';
import CustomTooltip from '@/components/custom/custom-tooltip';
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
  /** One line on what the page is for, shown on hover. */
  tip?: string;
}

const LEAD_LISTS: any = { type: 'LEAD', generatedBy: null };

const CampaignSidebar: FC = () => {
  const { pathname } = useLocation();
  const { features } = useCompanyFeatures();
  const access = useCampaignAccess();
  const planOn = Boolean(features?.plan_features?.campaign?.IS_SHOW);

  /* Same query, key and timer as the workspace, so the count is the list
     the agent sees there and no second request is made while it is open. */
  const { data: running } = useQuery({
    queryKey: ['getRunningCampaignsList'],
    queryFn: () => getWorkableCampaigns(String(access.me.uuid || '')),
    select: (data: any) => data?.data?.data?.result?.rows || [],
    refetchInterval: 20 * 1000,
    staleTime: 15 * 1000,
    enabled: planOn,
  });

  /* The other three counts read what the pages already ask for, under the
     same query keys (the Campaigns list, the callbacks list and the contact
     lists), so opening the page after the rail costs no second request and the
     rail never asks for anything the page would not. A number is shown only
     once its list has arrived: no "0" before then. */
  const { data: campaignTotal } = useQuery({
    queryKey: ['campaignListForKpis'],
    queryFn: () =>
      campaignList({ page: 1, limit: 500, filters: [], sort: { key: 'createdAt', desc: true } }),
    select: (data: any) => {
      const result = data?.data?.data?.result || {};
      return Array.isArray(result?.rows) ? (result.rows as any[]).length : null;
    },
    enabled: planOn && access.can('list'),
    refetchOnWindowFocus: false,
    staleTime: 30 * 1000,
  });
  const { data: callbackTasks } = useQuery({
    queryKey: ['calendarMeetingList', 'campaign-callbacks'],
    queryFn: () =>
      calendarMeetingList({ page: 1, limit: 500, filters: [{ key: 'category', value: 'TASK' }] }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
    refetchInterval: 30 * 1000,
    staleTime: 15 * 1000,
    enabled: planOn,
  });
  /* Same key and request as useGetGroupList({ type: 'LEAD', generatedBy: null }). */
  const { data: leadLists, isFetched: leadListsFetched } = useQuery({
    queryKey: ['getGroupListQuery', LEAD_LISTS],
    queryFn: () => getGroupList({ page: 1, limit: 200, ...(LEAD_LISTS as object) }),
    select: (data: any) => (data?.data?.data?.result?.rows || []) as any[],
    enabled: planOn && access.can('leadsView'),
    staleTime: 30 * 1000,
  });
  /* The dialler's own campaign callbacks, the same request and key as My
     callbacks; a server without the callbacks update answers 404 and the
     count is the reminders alone, as the page shows them. */
  const callbackLeads = useQuery({
    queryKey: ['campaignCallbacks', 'mine'],
    queryFn: () => listCampaignCallbacks('mine'),
    retry: (count, error) => !isMissingRoute(error) && count < 1,
    refetchInterval: (q) => (q.state.error && isMissingRoute(q.state.error) ? false : 30 * 1000),
    staleTime: 15 * 1000,
    enabled: planOn,
  });
  const leadList = callbackLeads.data || null;
  const leadsSettled = callbackLeads.isSuccess || callbackLeads.isError;
  const openCallbacks = useMemo(() => {
    if (!Array.isArray(callbackTasks) || !leadsSettled) return null;
    const me = { uuid: leadList?.me.user_uuid || access.me.uuid, extension: leadList?.me.extension || access.me.extension };
    return mergeCallbacks(callbackTasks, leadList, me, new Date()).filter((r) => r.state !== 'done').length;
  }, [callbackTasks, leadList, leadsSettled, access.me.uuid, access.me.extension]);

  const { main, setup } = useMemo(() => {
    const ic = (C: typeof Volume2) => <C className="w-5 h-5" aria-hidden="true" />;
    const main: MenuItem[] = [];
    if (access.can('list'))
      main.push({
        label: 'Campaigns',
        icon: ic(Volume2),
        path: '/campaign/all-campaigns',
        count: campaignTotal ?? null,
        tip: 'Every campaign: start, pause, edit and watch them',
      });
    main.push({
      label: access.isAgent ? 'My campaigns' : 'Campaign workspace',
      icon: ic(Headphones),
      path: '/campaign/my-campaigns',
      count: Array.isArray(running) ? running.length : null,
      tip: access.isAgent
        ? "The campaigns you're on and what each needs from you"
        : 'The campaigns you take calls on yourself',
    });
    main.push({
      label: 'My callbacks',
      icon: ic(CalendarClock),
      path: '/campaign/callbacks',
      count: openCallbacks,
      tip: 'People who asked to be called back, and when',
    });
    if (access.can('leadsView'))
      main.push({
        label: 'Leads',
        icon: ic(Users),
        path: '/campaign/leads',
        tip: 'The lists of people your campaigns call',
        count: leadListsFetched && Array.isArray(leadLists) ? leadLists.length : null,
      });

    const setup: MenuItem[] = [];
    if (access.can('scriptsView'))
      setup.push({
        label: 'Call scripts',
        icon: ic(BookOpenText),
        path: '/campaign/call-scripts',
        tip: 'What agents say and ask on a call',
      });
    if (access.can('outView'))
      setup.push({
        label: 'Outcomes',
        icon: ic(Tag),
        path: '/campaign/dispositions',
        extraPaths: ['/campaign/disposition-logs'],
        tip: 'The results an agent picks when a call ends',
      });
    if (access.can('dncView'))
      setup.push({
        label: 'Do-not-call',
        icon: ic(Ban),
        path: '/campaign/dnc',
        tip: 'Numbers that are never dialled',
      });
    if (access.can('compView'))
      setup.push({
        label: 'Compliance',
        icon: ic(ShieldCheck),
        path: '/campaign/compliance',
        tip: 'Calling hours and rules every campaign follows',
      });
    setup.push({
      label: access.isAgent ? 'My results' : 'Reports',
      icon: ic(BarChart3),
      path: '/campaign/reports',
      extraPaths: ['/campaign/logs'],
      tip: access.isAgent ? 'Your own campaign results' : 'Campaign results and call logs',
    });
    return { main, setup };
  }, [access, running, campaignTotal, openCallbacks, leadLists, leadListsFetched]);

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
  tip,
  pathname,
}: MenuItem & { enabled: boolean; pathname: string }) => {
  const navigate = useNavigate();
  const isActive =
    pathname === path ||
    pathname.startsWith(path + '/') ||
    extraPaths.some((p) => pathname === p || pathname.startsWith(p + '/'));

  const row = (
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
      {count != null ? <span className="mcm-cmpnav-n">{count}</span> : null}
      {!enabled && <span className="text-xs" title="Not in your plan">🔒</span>}
    </div>
  );
  /* A locked row keeps its "Not in your plan" title instead. */
  return tip && enabled ? <CustomTooltip text={tip}>{row}</CustomTooltip> : row;
};
