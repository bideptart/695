import { campaignWindow } from '@/lib/campaign-window';
import { Fragment, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  Eye,
  MoreHorizontal,
  Pause,
  Play,
  SlidersHorizontal,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

import TableManager from '@/components/custom/table-manager';
import SideDrawer from '@/components/custom/side-drawer';
import AlertConfirm from '@/components/custom/alert-confirm';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { Ic, McmIconSprite } from '@/components/mcm/icons';
import { capitalizeFirstLetter, handleAlert } from '@/lib/utils';
import {
  allNumbersList,
  campaignAnalytics,
  campaignList,
  deleteCampaign,
  getCampaignActivtyLogs,
  getCampaignDetail,
  playPauseCampaign,
} from '@/services/api';
import { findDidRow, numberRoutedToCampaign, restoreNumberRouting } from './inbound-routing';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useGetGroupList, useGetSite } from '@/hooks/common';
import useDebounce from '@/hooks/use-debounce';
import { SocketEvents } from '@/context/socket-events-context';
import { HEALTH_LABEL, dialModeLabel } from '@/lib/campaign-dial-mode';
import { campaignPauseNotice } from '@/lib/campaign-pause-notice';
import { campaignWindowDays } from '@/lib/campaign-dates';
import type { IAutoDialer } from '../power-predictive/campaign-list';

import AddEditCampaign from './add-edit-campaign';
import AgentDetailsModal from './modal/agent-details-modal';
import StartPreflight from './start-preflight';
import { DIALER_TYPE } from './add-edit-campaign/consts';
import type { CampaignAnalytics } from './campaign-ui';
import {
  DIAL_METHOD_LABEL,
  OutcomeBar,
  OutcomeLegend,
  StatusPill,
  fmt,
  num,
  pct,
  readOutcomes,
} from './campaign-ui';
import '@/components/mcm/mcm-page.css';
import './campaign.css';
import './campaign-list-polish.css';

/**
 * MCM Unified Console — Campaigns.
 *
 * Ported from the design artifact's outbound module. The artifact's argument
 * is that a campaign row is an object you operate, not a record you read: the
 * four contact outcomes sit on every row rather than behind a popover, and the
 * transport controls are on the row itself.
 *
 * Every figure comes from `campaignAnalytics`, which is what the platform
 * actually measures today. The artifact also showed pacing — abandon rate
 * against a compliance cap, idle and effective-idle agents, outbound line
 * allocation, adjusted calls per agent. None of those exist in any current
 * endpoint, so they are not drawn here; the panel footer says so rather than
 * showing a plausible number nobody computed.
 */

/**
 * The outcome counts for one campaign, asked of the server rather than read
 * from the cached snapshot.
 *
 * `campaign_analytics` is a document the API rewrites only when something asks
 * it to, so a campaign nobody has refreshed carries whatever was true last
 * time — which is why rows showed a solid "no answer" bar and 0 answered while
 * their own contacts had been reached. The call-statistics endpoint counts the
 * leads themselves at the moment of asking.
 *
 * One query per campaign, shared by the outcome bar and the Answered count
 * through the same cache key.
 */
const useCampaignOutcomeStates = (campaignId: string) =>
  useQuery({
    queryKey: ['campaignOutcomeStates', campaignId],
    queryFn: () =>
      getCampaignActivtyLogs({
        page: 1,
        limit: 1,
        filters: [{ key: 'campaign_uuid', value: campaignId }],
      }),
    select: (response: any) => response?.data?.data?.result?.states || null,
    enabled: Boolean(campaignId),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });

/**
 * The server's own state names, in the shape the outcome bar reads.
 *
 * `DialedButNotAnswered` is every lead with an outcome that is not ANSWERED,
 * so no-answer, busy, failed and machine all land in the amber segment — the
 * same grouping the cached analytics used.
 */
const analyticsFromStates = (states: any): CampaignAnalytics | null => {
  if (!states) return null;
  const assigned = num(states.totalCall);
  const dialed = num(states.DialedCall);
  const answered = num(states.connected);
  const dnc = num(states.dnc);
  return {
    assignedLeads: assigned,
    dialedLeads: dialed,
    answeredLeads: answered,
    totalCallNotAnswered: num(states.DialedButNotAnswered),
    totalDnc: dnc,
    /* "Still to call" is the server's own count of leads that are scheduled,
       in progress or booked for a callback and not DNC - the same test that
       keeps a campaign running - so "N left" here agrees with the agent's card
       and the monitor. A lead reached once and due to be tried again counts as
       left; the remainder of the three outcomes would have said 0. Rows from a
       server that does not send the figure fall back to that remainder. */
    ...(states.PendingCall == null ? {} : { pendingLeads: num(states.PendingCall) }),
  };
};

/** The campaign's members, however the row spelled them, without duplicates. */
const membersOf = (raw: unknown): any[] => {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw || '[]') : raw;
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Map(parsed.map((item: any) => [item?.user_uuid, item])).values());
  } catch {
    return [];
  }
};

/**
 * How many of this campaign's leads were actually answered.
 *
 * The column used to read `campaignAnalytics.answeredLeads` and show it as a
 * percentage. Two things were wrong with that. `campaign_analytics` is a
 * SNAPSHOT the API rewrites when somebody asks it to — a campaign nobody has
 * refreshed carries whatever was true the last time, which is why rows sat at
 * 0% while their bar said 100% dialled. And a percentage answers a question
 * about rate when the question being asked is "how many people did we reach".
 *
 * So this asks the call-statistics endpoint instead, which counts the leads
 * themselves — `systemDisposition === "ANSWERED"` — at the moment of asking.
 * The cached figure is shown until that lands, so the cell is never blank.
 */
const AnsweredCount = ({
  campaign,
  onOpen,
}: {
  campaign: any;
  onOpen: (campaign: any) => void;
}) => {
  const campaignId = String(campaign?._id || '');
  const cached = num(campaign?.campaignAnalytics?.answeredLeads);
  const { data: states } = useCampaignOutcomeStates(campaignId);
  const answered = states ? num(states.connected) : cached;

  if (!answered) {
    return (
      <span className="num" style={{ fontWeight: 800, fontSize: 13, color: 'var(--ink-4)' }}>
        0
      </span>
    );
  }

  return (
    <CustomTooltip text="Leads that answered — open them" side="top">
      <button
        type="button"
        className="lnk num"
        style={{ fontWeight: 800, fontSize: 13 }}
        onClick={(event) => {
          event.stopPropagation();
          onOpen(campaign);
        }}
      >
        {fmt(answered)}
      </button>
    </CustomTooltip>
  );
};

/**
 * Contacts the campaign has rung at least once.
 *
 * The same reading the Connected count uses: the leads themselves, counted by
 * the server at the moment of asking, rather than the analytics snapshot -
 * which is only as fresh as the last time somebody pressed refresh.
 */
const AttemptedCount = ({
  campaign,
  onOpen,
}: {
  campaign: any;
  onOpen: (campaign: any) => void;
}) => {
  const campaignId = String(campaign?._id || '');
  const cached = num(campaign?.campaignAnalytics?.dialedLeads);
  const { data: states } = useCampaignOutcomeStates(campaignId);
  const attempted = states ? num(states.DialedCall) : cached;

  if (!attempted) {
    return (
      <span className="num" style={{ fontWeight: 800, fontSize: 13, color: 'var(--ink-4)' }}>
        0
      </span>
    );
  }

  return (
    <CustomTooltip text="Contacts dialled at least once — open them" side="top">
      <button
        type="button"
        className="lnk num"
        style={{ fontWeight: 800, fontSize: 13 }}
        onClick={(event) => {
          event.stopPropagation();
          onOpen(campaign);
        }}
      >
        {fmt(attempted)}
      </button>
    </CustomTooltip>
  );
};

/**
 * The list this campaign is working through.
 *
 * Which lead group it was built from and how many contacts the dialer still
 * has to ring - the two things that answer "is there anything left to do?".
 * "Still to call" is the server's own PendingCall, the same test that keeps a
 * campaign running, so it agrees with the record page and the agent's screen.
 */
const LeadsCell = ({ campaign, groupNames }: { campaign: any; groupNames: string }) => {
  const { data: states } = useCampaignOutcomeStates(String(campaign?._id || ''));
  const analytics = analyticsFromStates(states) || campaign?.campaignAnalytics;
  const assigned = num(analytics?.assignedLeads);
  const pending = num(analytics?.pendingLeads);

  return (
    <div style={{ minWidth: 0 }}>
      <div className="cname" title={groupNames || 'No lead group'}>
        {groupNames || <span style={{ color: 'var(--ink-4)' }}>No lead group</span>}
      </div>
      <div className="cmeta">
        <span className="num">
          {fmt(pending)} of {fmt(assigned)} still to call
        </span>
      </div>
      <OutcomeBar analytics={analytics} showFoot={false} />
    </div>
  );
};

export interface ModalState {
  open: boolean;
  data: any[];
  type: string | null;
}

const STATUS_FILTERS: Array<[string, string]> = [
  ['ALL', 'All'],
  ['PROCESSING', 'Running'],
  ['PAUSE', 'Paused'],
  ['NEW', 'Not started'],
  ['COMPLETED', 'Completed'],
];

const MODE_FILTERS: Array<[string, string]> = [
  ['ALL', 'All modes'],
  [DIALER_TYPE.PREVIEW, 'Preview'],
  [DIALER_TYPE.NORMAL, 'Progressive'],
  [DIALER_TYPE.PREDICTIVE, 'Predictive'],
  [DIALER_TYPE.INBOUND, 'Inbound'],
];

type CampaignAction = {
  key: string;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  /* Why this one cannot run on this campaign. The row used to keep every
     action on screen as a dimmed icon that answered a click with a warning
     toast - so the reason was only ever visible after pressing something that
     did nothing. It is written under the item now, before the press. */
  lock?: string | null;
  danger?: boolean;
  separated?: boolean;
};

/* One menu per row instead of five icon buttons.
 *
 * Every row carried Start/Pause, board, reschedule, edit and delete as
 * separate buttons, which is most of the width of the Actions column spent on
 * icons that are unlabelled until hovered - and the reason an icon was dimmed
 * was not readable at all. The same actions, named, with their reasons. */
const CampaignRowActions = ({
  items,
  name,
}: {
  items: Array<CampaignAction | false | '' | null | undefined>;
  name: string;
}) => {
  const list = items.filter((item): item is CampaignAction => Boolean(item));
  if (!list.length) return null;
  return (
    <div className="rowacts" onClick={(event) => event.stopPropagation()}>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          className="mcm-rowact mcm-rowact-more"
          aria-label={`Actions for ${name}`}
          title="Actions"
        >
          <MoreHorizontal className="h-5 w-5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={6}
          collisionPadding={16}
          className="w-60 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1.5 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.25)]"
        >
          <DropdownMenuLabel className="truncate px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
            {name}
          </DropdownMenuLabel>
          {list.map((item, index) => {
            const ItemIcon = item.icon;
            return (
              <Fragment key={item.key}>
                {item.separated && index > 0 && !list[index - 1]?.separated ? (
                  <DropdownMenuSeparator className="my-1 bg-gray-100" />
                ) : null}
                <DropdownMenuItem
                  disabled={Boolean(item.lock)}
                  onSelect={item.onSelect}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 text-[13px] ${
                    item.danger
                      ? 'text-red-600 focus:bg-red-50 focus:text-red-700'
                      : 'text-gray-700 focus:bg-gray-100 focus:text-gray-900'
                  }`}
                >
                  <ItemIcon
                    className={`mt-0.5 h-4 w-4 shrink-0 ${item.danger ? 'text-red-500' : 'text-gray-400'}`}
                    strokeWidth={1.75}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block">{item.label}</span>
                    {item.lock ? (
                      <span className="block text-[11.5px] leading-snug text-gray-400">
                        {item.lock}
                      </span>
                    ) : null}
                  </span>
                </DropdownMenuItem>
              </Fragment>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};

/**
 * `embedded` is set when Performance -> Campaigns renders this list beneath its
 * own stat cards. In that case the page title and the KPI strip would be a
 * second header and a second set of totals on the same screen, so both are
 * dropped and the frame stops claiming full height.
 */
const Campaign = ({ embedded = false }: { embedded?: boolean }) => {
  const navigate = useNavigate();
  const queryClient: any = useQueryClient();
  const { features } = useCompanyFeatures();
  const campaignAccess = features?.plan_features?.campaign?.action;

  const [search, setSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [modeFilter, setModeFilter] = useState<string>('ALL');
  const debouncedSearch = useDebounce(search, 1000);

  /* Names for the two ids a campaign row carries. Both lists are small and
     cached by their own hooks, so this costs one request each for the whole
     page rather than one per row. */
  const { data: siteRows = [] } = useGetSite();
  const { data: groupRows = [] } = useGetGroupList({ type: 'LEAD', generatedBy: null });
  const siteNameOf = useCallback(
    (siteId: unknown) => (siteRows as any[]).find((site: any) => site?.uuid === siteId)?.name || '',
    [siteRows],
  );
  const groupNamesOf = useCallback(
    (groupIds: unknown) => {
      const ids = (Array.isArray(groupIds) ? groupIds : []).map((group: any) =>
        String(group?.value ?? group ?? ''),
      );
      const names = ids
        .map(
          (id) =>
            (groupRows as any[]).find((group: any) => String(group?._id) === id)?.groupName || '',
        )
        .filter(Boolean);
      if (!names.length)
        return ids.length ? `${ids.length} group${ids.length === 1 ? '' : 's'}` : '';
      return names.length > 2 ? `${names[0]} +${names.length - 1} more` : names.join(', ');
    },
    [groupRows],
  );

  const [modalState, setModalState] = useState<ModalState>({ open: false, type: null, data: [] });
  const [drawerState, setDrawerState] = useState<{ isModalOpen: boolean; selectedCampaign: any }>({
    isModalOpen: false,
    selectedCampaign: null,
  });
  const [refreshingCampaignIds, setRefreshingCampaignIds] = useState<Record<string, boolean>>({});
  const { socketEventsManager } = useContext(SocketEvents);
  /* The dialer service pushes a board per running campaign every few seconds
     on "campaign-live-stats". Kept here by campaign id so each row can show
     what it is doing right now; a board older than 30 s is treated as gone. */
  const [liveBoards, setLiveBoards] = useState<Record<string, { board: any; at: number }>>({});
  useEffect(() => {
    if (!socketEventsManager) return;
    const onLive = (payload: any) => {
      const id = String(payload?.campaignId || '');
      if (!id) return;
      setLiveBoards((prev) => ({ ...prev, [id]: { board: payload, at: Date.now() } }));
    };
    const onState = () => {
      queryClient.invalidateQueries({ queryKey: ['getCampaignListForPreview'] });
      queryClient.invalidateQueries({ queryKey: ['campaignListForKpis'] });
    };
    const onAnalytics = (payload: any) => {
      const id = String(payload?.campaignId || '');
      if (!id) return;
      mutateCampaignAnalytics({ campaignId: id });
      /* The row's bar and Answered count are counted live, not read from the
         snapshot that mutation rewrites; they need asking again too. */
      queryClient.invalidateQueries({ queryKey: ['campaignOutcomeStates', id] });
    };
    socketEventsManager.on('campaign-live-stats', onLive);
    socketEventsManager.on('campaign-state-update', onState);
    socketEventsManager.on('campaign-analytics-updated', onAnalytics);
    return () => {
      socketEventsManager.off('campaign-live-stats', onLive);
      socketEventsManager.off('campaign-state-update', onState);
      socketEventsManager.off('campaign-analytics-updated', onAnalytics);
    };
  }, [socketEventsManager]);
  const liveBoardFor = (id: string) => {
    const entry = liveBoards[String(id)];
    return entry && Date.now() - entry.at < 30000 ? entry.board : null;
  };
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState<IAutoDialer | null>(null);

  /* ── aggregates for the KPI strip ────────────────────────────────────
     The table is paginated, so totals cannot come from the visible page.
     This pulls the campaign set once and counts it, the same way the
     inventory pages pull their full list for a summary. */
  const { data: allCampaigns = [], isLoading: isLoadingKpis } = useQuery({
    queryKey: ['campaignListForKpis'],
    enabled: !embedded,
    queryFn: () =>
      campaignList({ page: 1, limit: 500, filters: [], sort: { key: 'createdAt', desc: true } }),
    select: (data: any) => data?.data?.data?.result?.rows || [],
    refetchOnWindowFocus: false,
  });

  const kpis = useMemo(() => {
    const rows: any[] = Array.isArray(allCampaigns) ? allCampaigns : [];
    const byStatus = (status: string) =>
      rows.filter((r) => String(r?.campaignStatus).toUpperCase() === status).length;

    const totals = rows.reduce(
      (acc, row) => {
        const o = readOutcomes(row?.campaignAnalytics);
        acc.assigned += o.assigned;
        acc.answered += o.answered;
        acc.noAnswer += o.noAnswer;
        acc.dnc += o.dnc;
        acc.pending += o.pending;
        acc.dialed += o.dialed;
        return acc;
      },
      { assigned: 0, answered: 0, noAnswer: 0, dnc: 0, pending: 0, dialed: 0 },
    );

    return {
      total: rows.length,
      running: byStatus('PROCESSING'),
      paused: byStatus('PAUSE'),
      scheduled: byStatus('NEW'),
      completed: byStatus('COMPLETED'),
      ...totals,
    };
  }, [allCampaigns]);

  /* ── mutations ────────────────────────────────────────────────────── */
  const invalidateCampaigns = () => {
    queryClient.invalidateQueries(['getCampaignList']);
    queryClient.invalidateQueries({ queryKey: ['getCampaignListForPreview'] });
    queryClient.invalidateQueries({ queryKey: ['campaignListForKpis'] });
  };

  const { mutate: mutateStatus, isPending: isTogglingStatus } = useMutation({
    mutationFn: (payload: any) => playPauseCampaign(payload),
    onSuccess: (data: any, variables: any) => {
      if (data?.status !== 200) return;
      invalidateCampaigns();
      if (variables?.campaignStatus === 'RESCHEDULED') {
        handleAlert({ text: 'Campaign has been rescheduled successfully', type: 'success' });
        return;
      }
      /* Start and pause leave you on the list.
         Starting used to navigate to the live board, which is a different job:
         this button decides whether the campaign is running - whether its
         agents can pick it up and it begins dialling - and being thrown onto
         another page every time made pausing and restarting a few campaigns in
         a row unusable. The eye button is how you open the board.
         Said out loud instead, because a row changing its own status chip is
         easy to miss. */
      if (variables?.campaignStatus === 'PROCESSING') {
        /* Starting a campaign outside its calling hours used to say "Campaign
           started. Agents can now join and start dialling" and then, a beat
           later, pop up "has stopped: calling hours ended". Both were on screen
           at once and the first one was simply untrue - the engine pauses it
           again immediately, so no agent can dial anything.
           The window is decided from the campaign's own hours and timezone, the
           same judgement the engine makes, so the two agree. Closed: raise the
           hours notice this browser already knows how to show, and say nothing
           about starting. */
        const startedCampaign = (Array.isArray(allCampaigns) ? allCampaigns : []).find(
          (row: any) => String(row?._id || '') === String(variables?.campaignId || ''),
        );
        const window = startedCampaign ? campaignWindow(startedCampaign) : null;
        if (window && !window.open) {
          globalThis.dispatchEvent?.(
            new CustomEvent('mcm:campaign-hours-closed', { detail: startedCampaign }),
          );
        } else {
          handleAlert({
            text: 'Campaign started. Agents assigned to it can now join and start dialling.',
            type: 'success',
          });
        }
      } else if (variables?.campaignStatus === 'PAUSE') {
        handleAlert({ text: 'Campaign paused. No new calls will be placed.', type: 'success' });
      }
    },
  });

  const { mutate: mutateDeleteCampaign, isPending: isPendingDeleteCampaign } = useMutation({
    /* A deleted campaign must not keep a company number pointed at a queue
       that no longer exists: put the number's old rule back first. */
    mutationFn: async (id: string) => {
      try {
        const detail = (await getCampaignDetail({ campaignId: id }))?.data?.data?.result;
        const number = detail?.settings?.inbound?.did_number || (detail?.callerId || [])[0];
        if (number && detail?.queue_uuid) {
          const rows =
            (await allNumbersList({ page: 1, limit: 1000 }))?.data?.data?.result?.rows || [];
          const didRow = findDidRow(rows, number);
          if (didRow && numberRoutedToCampaign(didRow, detail)) {
            await restoreNumberRouting(
              didRow,
              detail?.settings?.inbound?.previous_business_hours || null,
            );
          }
        }
      } catch (error: any) {
        handleAlert({
          text: `The number's routing could not be put back: ${error?.message || 'unknown error'}`,
          type: 'warning',
        });
      }
      return deleteCampaign(id);
    },
    onSuccess: (data: any) => {
      if (!data?.data?.success) return;
      handleAlert({
        text: data?.data?.message || 'Campaign Deleted Successfully!',
        type: 'success',
      });
      setShowDeleteConfirmation(null);
      invalidateCampaigns();
    },
  });

  const { mutate: mutateCampaignAnalytics } = useMutation({
    mutationFn: campaignAnalytics,
    onSuccess: (response: any, variables: any) => {
      const analytics = response?.data?.data?.result;
      const campaignId = variables?.campaignId;
      if (!analytics || !campaignId) return;

      queryClient.setQueriesData({ queryKey: ['getCampaignListForPreview'] }, (oldData: any) => {
        const existing = oldData?.data?.data?.result;
        if (!existing) return oldData;
        const rows = Array.isArray(existing?.rows) ? existing.rows : [];
        return {
          ...oldData,
          data: {
            ...oldData.data,
            data: {
              ...oldData.data.data,
              result: {
                ...existing,
                rows: rows.map((c: any) =>
                  c?._id === campaignId ? { ...c, campaignAnalytics: analytics } : c,
                ),
              },
            },
          },
        };
      });
    },
    onSettled: (_data, _error, variables: any) => {
      const campaignId = variables?.campaignId;
      if (campaignId) setRefreshingCampaignIds((prev) => ({ ...prev, [campaignId]: false }));
    },
  });

  /* ── row actions ──────────────────────────────────────────────────── */
  /* Pausing is instant - it stops something that is already happening and the
     row says so. STARTING asks first, because "Running" is the one state this
     product has been able to show while placing no call at all: a preview
     campaign nobody has joined, a shut calling window, an empty contact list.
     The panel says which of those is true before the campaign goes green. */
  const [startConfirm, setStartConfirm] = useState<any>(null);
  const applyStatusChange = (data: any) =>
    mutateStatus({
      campaignId: data?._id,
      campaignStatus: data?.campaignStatus === 'PROCESSING' ? 'PAUSE' : 'PROCESSING',
    });
  const onPlayPause = (data: any) => {
    if (data?.campaignStatus === 'PROCESSING') return applyStatusChange(data);
    return setStartConfirm(data);
  };

  const onReSchedule = (data: any) =>
    mutateStatus({ campaignId: data?._id, campaignStatus: 'RESCHEDULED' });

  const handleNavigateToCallLogs = (type: string, data: any) =>
    navigate('/campaign/all-campaigns/compaign-call-logs', { state: { type, data } });

  /* The id also goes in the URL. Router state alone does not survive a reload
     or a pasted link, and the board would then have no campaign to show. */
  const openMonitor = (data: any) =>
    navigate(
      `/campaign/all-campaigns/compaign-record?campaignId=${encodeURIComponent(String(data?._id || ''))}`,
      { state: { campaignDetails: data, campaignId: data?._id } },
    );

  /* ── columns ──────────────────────────────────────────────────────── */
  const columns: any = [
    {
      /* The name, the site it belongs to and the days it runs — the three
         things that tell one campaign from another at a glance. The agent
         count sits here too, as a chip, rather than taking a column of its
         own. */
      header: 'Campaign',
      accessorKey: 'name',
      cell: ({ row }: any) => {
        const data = row?.original || {};
        const days = campaignWindowDays(data);
        const members = membersOf(data?.members);
        return (
          <div style={{ minWidth: 0 }}>
            <div className="cname" title={capitalizeFirstLetter(data?.name)}>
              {capitalizeFirstLetter(data?.name)}
            </div>
            <div className="cmeta">
              <span title="Site">{siteNameOf(data?.siteId) || 'No site'}</span>
              {days.windowText ? (
                <>
                  <span className="sl">•</span>
                  <span className="num">{days.windowText}</span>
                </>
              ) : null}
              {members.length ? (
                <>
                  <span className="sl">•</span>
                  <button
                    type="button"
                    className="lnk num"
                    title="The agents assigned to this campaign"
                    onClick={(event) => {
                      event.stopPropagation();
                      setModalState({ open: true, type: 'members', data: members });
                    }}
                  >
                    {members.length} agent{members.length === 1 ? '' : 's'}
                  </button>
                </>
              ) : (
                <>
                  <span className="sl">•</span>
                  <span style={{ color: 'var(--ink-4)' }}>Unassigned</span>
                </>
              )}
            </div>
          </div>
        );
      },
    },
    {
      /* Which dialler this campaign is. It used to be a chip under the name,
         where a reader scanning a column of campaigns could not compare it. */
      header: 'Mode',
      accessorKey: 'dialMethod',
      cell: ({ row }: any) => {
        const mode = DIAL_METHOD_LABEL[row?.original?.dialMethod];
        return mode ? (
          <span className="tag neu">{mode}</span>
        ) : (
          <span style={{ color: 'var(--ink-4)' }}>Not set</span>
        );
      },
    },
    {
      /* Where an answered call lands. A campaign with no queue cannot hand a
         call to anybody, which is worth seeing from the list. */
      header: 'Queue',
      accessorKey: 'queue',
      cell: ({ row }: any) => {
        const data = row?.original || {};
        if (!data?.queue) return <span className="tag warn">No queue</span>;
        return (
          <div style={{ minWidth: 0 }}>
            <div className="cname" title={String(data.queue)}>
              {data.queue}
            </div>
            {data?.queue_extension ? <div className="cmeta num">{data.queue_extension}</div> : null}
          </div>
        );
      },
    },
    {
      /* The list this campaign is working through: which group it came from,
         how many of them the dialer still has to ring, and the outcome bar. */
      header: 'Leads',
      accessorKey: 'totalCount',
      enableSorting: false,
      cell: ({ row }: any) => {
        const data = row?.original || {};
        const campaignId = data?._id;
        const isRefreshing = !!refreshingCampaignIds[campaignId];
        return (
          <div className="outcomecell">
            <div style={{ flex: 1, minWidth: 130 }}>
              <LeadsCell campaign={data} groupNames={groupNamesOf(data?.groupId)} />
            </div>
            <CustomTooltip text="Refresh these figures" side="top">
              <button
                type="button"
                className="mini ic refreshbtn"
                disabled={isRefreshing || !campaignId}
                onClick={(event) => {
                  event.stopPropagation();
                  if (!campaignId || isRefreshing) return;
                  setRefreshingCampaignIds((prev) => ({ ...prev, [campaignId]: true }));
                  mutateCampaignAnalytics({ campaignId });
                  /* The bar and the counts read the live figures, not the
                     snapshot this mutation rewrites, so they have to be asked
                     again as well. */
                  queryClient.invalidateQueries({
                    queryKey: ['campaignOutcomeStates', campaignId],
                  });
                }}
              >
                <Ic n="refresh" size={12} className={isRefreshing ? 'pulsing' : ''} />
              </button>
            </CustomTooltip>
          </div>
        );
      },
    },
    {
      /* Contacts the campaign has rung at least once. */
      header: 'Attempted',
      accessorKey: 'dialedLeads',
      enableSorting: false,
      cell: ({ row }: any) => (
        <AttemptedCount
          campaign={row?.original}
          onOpen={(campaign: any) => handleNavigateToCallLogs('ALL', campaign)}
        />
      ),
    },
    {
      header: 'Connected',
      accessorKey: 'answeredLeads',
      enableSorting: false,
      cell: ({ row }: any) => (
        <AnsweredCount
          campaign={row?.original}
          onOpen={(campaign) => handleNavigateToCallLogs('ANSWERED', campaign)}
        />
      ),
    },
    {
      header: 'Status',
      accessorKey: 'campaignStatus',
      cell: ({ row }: any) => {
        const board = liveBoardFor(row?.original?._id);
        const health = board?.health?.state ? HEALTH_LABEL[board.health.state] : null;
        /* Who stopped it and why, in the row itself. Before this a wallet
           with no credit and an administrator's pause were the same grey
           "Paused" chip. */
        const pause = campaignPauseNotice(row?.original);
        if (!board || !health)
          return (
            <div
              style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}
            >
              <StatusPill
                status={row?.original?.campaignStatus}
                dialMethod={row?.original?.dialMethod}
                pauseTitle={pause ? `${pause.title}. ${pause.text}` : ''}
              />
              {pause ? (
                <span
                  className="src"
                  style={{
                    maxWidth: 260,
                    color:
                      pause.tone === 'crit'
                        ? '#b42318'
                        : pause.tone === 'warn'
                          ? '#b54708'
                          : undefined,
                  }}
                  title={`${pause.title}. ${pause.text}`}
                >
                  {pause.title}
                </span>
              ) : null}
            </div>
          );
        const tone =
          health.tone === 'good'
            ? 'pos'
            : health.tone === 'crit'
              ? 'neg'
              : health.tone === 'warn'
                ? 'warn'
                : 'neu';
        return (
          <div
            style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}
          >
            <span
              className={`tag ${tone}`}
              /* The server's own sentence when it has one; otherwise the long
                 form of the label, which the chip itself no longer has room
                 for. Never an empty tooltip. */
              title={
                (pause ? `${pause.title}. ${pause.text}` : '') ||
                board?.health?.reason ||
                (board?.health?.state === 'agent_driven'
                  ? 'Agents dial from their own records; the system does not dial for them.'
                  : health.label)
              }
            >
              {health.tone === 'good' ? <span className="dot green" /> : null}
              {health.label}
            </span>
            {pause ? (
              <span
                className="src"
                style={{
                  maxWidth: 260,
                  color:
                    pause.tone === 'crit'
                      ? '#b42318'
                      : pause.tone === 'warn'
                        ? '#b54708'
                        : undefined,
                }}
                title={`${pause.title}. ${pause.text}`}
              >
                {pause.title}
              </span>
            ) : null}
            {/* Why it is not dialling, ON the row rather than inside a tooltip.
                The engine has always sent this sentence - "No agent has joined
                the campaign yet." - and the chip has always hidden it behind a
                hover, which is why a campaign could read "Running" at a glance
                for half an hour while calling nobody. A campaign that IS
                dialling says nothing extra; there is nothing to explain. */}
            {!pause && health.tone !== 'good' && board?.health?.reason ? (
              <span
                className="src"
                style={{
                  maxWidth: 260,
                  color: health.tone === 'crit' ? '#b42318' : '#b54708',
                }}
                title={board.health.reason}
              >
                {board.health.reason}
              </span>
            ) : null}
            <span className="src num">
              {num(board?.calls?.linesInUse)} call{num(board?.calls?.linesInUse) === 1 ? '' : 's'}{' '}
              up
              {/* Lines used against lines allowed. Shown only once the dialler
                  reports a ceiling; an older engine sends none and the old
                  wording stands rather than a made-up "of 0". */}
              {num(board?.calls?.maxLines) > 0 ? ` of ${num(board?.calls?.maxLines)} lines` : ''} ·{' '}
              {num(board?.agents?.idle)} idle of {num(board?.agents?.total)}
            </span>
          </div>
        );
      },
    },
    {
      /* An unlabelled column of icons gives a reader nothing to go on, and the
         header row looked like it simply ran out. Right-aligned to sit over the
         buttons below it. */
      header: () => <span style={{ display: 'block', textAlign: 'right' }}>Actions</span>,
      accessorKey: 'action',
      enableSorting: false,
      cell: ({ row }: any) => {
        const data = row?.original || {};
        /* The window belongs to the campaign's own zone, not the reader's.
           Comparing browser days refused a Start on the campaign's own first
           day to anybody west of it, and printed the day before in the
           sentence that said why (src/lib/campaign-dates campaignWindowDays). */
        const days = campaignWindowDays(data);
        const outOfWindow =
          data?.campaignStatus === 'COMPLETED' || days.beforeStart || days.afterEnd;
        const isExpired = days.afterEnd;
        const canReschedule = data?.campaignStatus !== 'COMPLETED' && isExpired;
        const isRunning = data?.campaignStatus === 'PROCESSING';

        const windowText = days.windowText;
        const isCompleted = data?.campaignStatus === 'COMPLETED';
        /* Each reason below is carried into the menu and written under the item
           it belongs to. It used to be delivered as a warning toast, but only
           after pressing a dimmed icon - so the one moment the reason was
           readable was after doing something that did nothing. */
        const startBlocked = isCompleted
          ? 'This campaign is completed. Edit it to change the dates, or reschedule it.'
          : outOfWindow
            ? `The campaign window is ${windowText}. Edit the dates to start it now.`
            : null;
        const rescheduleBlocked = canReschedule
          ? null
          : isCompleted
            ? 'A completed campaign cannot be rescheduled; make a new one.'
            : 'Only a campaign past its end date can be rescheduled.';
        /* An inbound line is always "running"; it can be edited or deleted as it is. */
        const isInboundLine = String(data?.dialMethod).toUpperCase() === 'INBOUND';
        const editBlocked =
          isRunning && !isInboundLine ? 'Pause the campaign first, then edit it.' : null;
        const deleteBlocked =
          isRunning && !isInboundLine ? 'Pause the campaign first, then delete it.' : null;
        const campaignName = data?.campaignName || data?.name || 'this campaign';

        return (
          <CampaignRowActions
            name={campaignName}
            items={[
              /* No Join here on purpose. This list is where a campaign is set
                 up and operated - started, paused, rescheduled, edited. Taking
                 a campaign as an agent belongs to the Campaign Workspace,
                 which is where the join actually happens. */
              campaignAccess?.pause &&
                !isInboundLine && {
                  key: 'playpause',
                  label: isRunning ? 'Pause campaign' : 'Start campaign',
                  icon: isRunning ? Pause : Play,
                  lock: isRunning ? null : startBlocked,
                  onSelect: () => onPlayPause(data),
                },
              campaignAccess?.summary && {
                key: 'board',
                label: 'Open live board',
                icon: Eye,
                onSelect: () => openMonitor(data),
              },
              campaignAccess?.pause && {
                key: 'reschedule',
                label: 'Reschedule campaign',
                icon: CalendarClock,
                lock: rescheduleBlocked,
                onSelect: () => onReSchedule(data),
              },
              campaignAccess?.edit && {
                key: 'edit',
                label: 'Edit campaign',
                icon: SlidersHorizontal,
                lock: editBlocked,
                onSelect: () => setDrawerState({ selectedCampaign: data, isModalOpen: true }),
              },
              campaignAccess?.delete && {
                key: 'delete',
                label: 'Delete campaign',
                icon: Trash2,
                lock: deleteBlocked,
                danger: true,
                separated: true,
                onSelect: () => setShowDeleteConfirmation(data),
              },
            ]}
          />
        );
      },
    },
  ];
  const KPI_CARDS = [
    {
      key: 'live',
      label: 'Live campaigns',
      value: (
        <>
          {kpis.running}
          <small> / {kpis.total}</small>
        </>
      ),
      sub: `${kpis.paused} paused · ${kpis.scheduled} scheduled`,
    },
    {
      key: 'leads',
      label: 'Leads assigned',
      value: fmt(kpis.assigned),
      sub: `${fmt(kpis.pending)} still callable`,
    },
    {
      key: 'dialed',
      label: 'Dialled',
      value: fmt(kpis.dialed),
      sub: `${pct(kpis.dialed, kpis.assigned)}% of assigned`,
    },
    {
      key: 'answered',
      label: 'Answered',
      value: `${pct(kpis.answered, kpis.dialed)}%`,
      sub: `${fmt(kpis.answered)} connects`,
      tone: 'good' as const,
    },
    {
      key: 'noanswer',
      label: 'No answer',
      value: `${pct(kpis.noAnswer, kpis.dialed)}%`,
      sub: fmt(kpis.noAnswer),
    },
    {
      key: 'dnc',
      label: 'DNC / blocked',
      value: `${pct(kpis.dnc, kpis.dialed)}%`,
      sub: fmt(kpis.dnc),
      tone: kpis.dnc > 0 ? ('warnv' as const) : undefined,
    },
  ];

  return (
    <div className={`mcm-page cmp cmp-list${embedded ? ' embedded' : ''}`}>
      <McmIconSprite />
      <div className="page">
        {!embedded && (
          <div className="page-head">
            <div>
              <div className="eyebrow">Campaign · Outbound and inbound</div>
              <h1>Campaigns</h1>
              {/* Kept to one line. The sentence this replaced also listed the
                  contact outcomes and the agent load, which are the stat tiles
                  and the columns immediately below it - so it spent three lines
                  describing what the page was already showing. */}
              <p>Every outbound and inbound campaign. Open one to watch it live.</p>
            </div>
            <button className="btn ghost" type="button" onClick={() => navigate('/campaign/leads')}>
              <Ic n="users" />
              Lead groups
            </button>
            {campaignAccess?.add && (
              <button
                className="btn primary"
                type="button"
                onClick={() => setDrawerState({ selectedCampaign: null, isModalOpen: true })}
              >
                <Ic n="plus" />
                New campaign
              </button>
            )}
          </div>
        )}

        {!embedded && (
          <div className="kpis">
            {KPI_CARDS.map((kpi) => (
              <div className={`kpi cmp-kpi is-${kpi.key}`} key={kpi.key}>
                <div className="k">{kpi.label}</div>
                <div className={`v num${kpi.tone ? ` ${kpi.tone}` : ''}`}>
                  {isLoadingKpis ? (
                    <span className="skel" style={{ display: 'block', width: 62, height: 24 }} />
                  ) : (
                    kpi.value
                  )}
                </div>
                <div className="d">{kpi.sub}</div>
              </div>
            ))}
          </div>
        )}

        <div className="tbar">
          <div className="cmp-search">
            <Ic n="search" />
            <input
              placeholder="Search campaigns"
              aria-label="Search campaigns"
              value={search}
              maxLength={50}
              onChange={(event) => {
                const value = event.target.value;
                if (value.startsWith(' ')) return;
                setSearch(value);
              }}
            />
          </div>

          <div className="cmp-segset" role="group" aria-label="Campaign status">
            {STATUS_FILTERS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`fchip cmp-seg cmp-seg-status${statusFilter === value ? ' on' : ''}`}
                onClick={() => setStatusFilter(value)}
              >
                {/* The green dot is a live signal, not a decoration: it shows only
                  while at least one campaign is actually running. A dot on an
                  empty "Running" list read as an error (owner, 14 Sep). */}
                {value === 'PROCESSING' && kpis.running > 0 ? <span className="dot green" /> : null}
                {label}
              </button>
            ))}
          </div>

          <div className="cmp-segset" role="group" aria-label="Dialler mode">
            {MODE_FILTERS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`fchip cmp-seg cmp-seg-mode${modeFilter === value ? ' on' : ''}`}
                onClick={() => setModeFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="panel-card">
          <div className="pc-head">
            <h3>All campaigns</h3>
            {Object.keys(liveBoards).length ? (
              <span className="src live pc-right">
                <Ic n="spark" size={10} />
                live
              </span>
            ) : (
              <span className="src pc-right">refreshes on change</span>
            )}
          </div>

          <TableManager
            {...{
              columns,
              fetcherKey: 'getCampaignListForPreview',
              fetcherFn: campaignList,
              emptyTablePlaceholder: 'No campaigns found',
              descriptionEmptyTable: 'Create a campaign to start dialling',
              getRowClassName: () => 'rowlink',
              /* Clicking the row opens that campaign's board. Every
                 interactive cell already stops propagation, so this only fires
                 on the row itself. Gated by the same permission as the eye. */
              ...(campaignAccess?.summary ? { onRowClick: openMonitor } : {}),
              extraParams: {
                ...(debouncedSearch ? { search: debouncedSearch } : {}),
                filters: [
                  ...(modeFilter !== 'ALL' ? [{ key: 'dialMethod', value: modeFilter }] : []),
                  ...(statusFilter !== 'ALL'
                    ? [{ key: 'campaignStatus', value: statusFilter }]
                    : []),
                ],
                sort: { key: 'createdAt', desc: true },
              },
              customClass: 'w-full',
            }}
          />

          <div className="pc-foot">
            <OutcomeLegend />
            <span className="pc-right">
              Running campaigns show what is holding them back and how many calls are up. Open one
              for the live board.
            </span>
          </div>
        </div>
      </div>

      {drawerState?.isModalOpen && (
        <SideDrawer
          isOpen={drawerState?.isModalOpen}
          title={
            drawerState?.selectedCampaign
              ? /* The mode belongs in the title: the owner opened campaign
                   after campaign without being told which dialler each one
                   used. Only added when the row actually carries it - the
                   drawer says it again, from the campaign's own record. */
                `Update (${drawerState?.selectedCampaign?.name}${
                  dialModeLabel(drawerState?.selectedCampaign?.dialMethod)
                    ? ` · ${dialModeLabel(drawerState?.selectedCampaign?.dialMethod)}`
                    : ''
                })`
              : 'Add Campaign'
          }
          isTab={false}
          enableResponsive
          headerClassName="min-h-8 px-4 sm:px-5"
          handleClose={() => setDrawerState({ selectedCampaign: null, isModalOpen: false })}
          content={
            <div className="h-full">
              <div className="h-full sm:min-w-[640px] md:min-w-0">
                <AddEditCampaign
                  drawerState={drawerState?.isModalOpen}
                  setDrawerState={() =>
                    setDrawerState({ selectedCampaign: null, isModalOpen: false })
                  }
                  selectedCampaign={drawerState?.selectedCampaign}
                />
              </div>
            </div>
          }
        />
      )}

      {modalState?.open && (
        <AgentDetailsModal modalState={modalState} setModalState={setModalState} />
      )}

      {!!showDeleteConfirmation && (
        <AlertConfirm
          {...{
            apiLoading: isPendingDeleteCampaign,
            onConfirm: () => mutateDeleteCampaign(showDeleteConfirmation?._id),
            open: !!showDeleteConfirmation,
            setOpen: () => setShowDeleteConfirmation(null),
          }}
        />
      )}
      {startConfirm ? (
        <StartPreflight
          campaign={startConfirm}
          /* The engine's own board when it has one, so the panel counts the
             contacts and the people the dialer counts, not a second opinion. */
          board={liveBoardFor(startConfirm?._id)}
          open
          loading={isTogglingStatus}
          onCancel={() => setStartConfirm(null)}
          onConfirm={() => {
            applyStatusChange(startConfirm);
            setStartConfirm(null);
          }}
        />
      ) : null}
    </div>
  );
};

export default Campaign;
