import { campaignWindow } from '@/lib/campaign-window';
import { isSmartList, refreshSmartListsOf } from '@/lib/smart-list-rules';
import {
  inboundRouteOf,
  inboundStartBlock,
  isInboundCampaign,
  type InboundRoute,
} from '@/lib/campaign-inbound-route';
import { forgetCampaignStartedByMe, rememberCampaignStartedByMe } from '@/lib/campaign-auto-join';
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  MoreHorizontal,
  Volume2,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';

import SideDrawer from '@/components/custom/side-drawer';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { handleAlert } from '@/lib/utils';
import {
  allNumbersList,
  campaignAnalytics,
  campaignList,
  deleteCampaign,
  getCampaignActivtyLogs,
  getCampaignDetail,
  playPauseCampaign,
  refreshSmartList,
} from '@/services/api';
import {
  findDidRow,
  numberRoutedToCampaign,
  restoreNumberRouting,
  routeNumberToCampaign,
} from './inbound-routing';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useCampaignAccess } from '@/hooks/use-campaign-access';
import { useGetGroupList, useGetSite } from '@/hooks/common';
import { SocketEvents } from '@/context/socket-events-context';
import { HEALTH_LABEL, dialModeLabel } from '@/lib/campaign-dial-mode';
import { campaignPauseNotice } from '@/lib/campaign-pause-notice';
import { campaignWindowDays, type CampaignWindowDays } from '@/lib/campaign-dates';
import {
  campaignRunBlock,
  campaignState,
  dialModeOf,
  type CampaignAbility,
  type CampaignState,
} from '@/lib/campaign-role';
import {
  Btn,
  Card,
  CxPage,
  Denied,
  IconAction,
  Modal,
  ModeChip,
  PageHead,
  Prog,
  SearchBox,
  Seg,
  StatePill,
} from '../shared/cx';

import AddEditCampaign from './add-edit-campaign';
import type { CampaignStartFrom } from '@/lib/campaign-copy';
import AgentDetailsModal from './modal/agent-details-modal';
import StartPreflight from './start-preflight';
import { DIAL_METHOD_LABEL, fmt, num, readOutcomes, type CampaignAnalytics } from './campaign-ui';
import './campaigns-cx.css';

/**
 * Campaigns — the list, laid out as the owner's campaigns-role prototype
 * (`scrList`): five figures across the top, a search and a state filter, and
 * one row per campaign with the actions on the row.
 *
 * Every figure is read from what the platform measures: the campaign list
 * (with each row's stored analytics), the leads counted at the moment of
 * asking (call-statistics, one request per visible row), and the dialler's
 * live board pushed on "campaign-live-stats" for running campaigns. Where a
 * figure the prototype shows has no source, the tile says so in words.
 *
 * Who sees what is decided by lib/campaign-role.ts through useCampaignAccess:
 * agents never open this page (they work from My campaigns), and a refused
 * action stays on the row, greyed, with the reason as its tooltip.
 */

/**
 * The outcome counts for one campaign, asked of the server rather than read
 * from the cached snapshot. `campaign_analytics` is a document the API
 * rewrites only when something asks it to, so a campaign nobody has refreshed
 * carries whatever was true last time; the call-statistics endpoint counts the
 * leads themselves at the moment of asking.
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

/** The server's own state names, in the shape the outcome readers take.
    "Still to call" is the server's PendingCall - the same test that keeps a
    campaign running - so "N left" agrees with the agent's card and the board. */
const analyticsFromStates = (states: any): CampaignAnalytics | null => {
  if (!states) return null;
  return {
    assignedLeads: num(states.totalCall),
    dialedLeads: num(states.DialedCall),
    answeredLeads: num(states.connected),
    totalCallNotAnswered: num(states.DialedButNotAnswered),
    totalDnc: num(states.dnc),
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

/* Kept: other pages (departments, call queues) import this shape for the
   members dialog. */
export interface ModalState {
  open: boolean;
  data: any[];
  type: string | null;
}

type Filter = 'all' | CampaignState;
const FILTERS: Array<[Filter, string]> = [
  ['all', 'All'],
  ['run', 'Running'],
  ['pause', 'Paused'],
  ['sched', 'Scheduled'],
  ['block', 'Not ready'],
  ['done', 'Completed'],
];

const PAGE_SIZE = 20;
const LIST_LIMIT = 500;

const ROLE_REFUSED = 'Your role does not allow this.';
/* An inbound campaign is paused and resumed like any other (owner, 19 Oct
   2026): while it is not running the switch hands its number back to the
   rule it had before (dialplan campaign_routing_in_force), so callers stop
   reaching its team; Resume gives the number back to it. */

/** The name as it was typed, first letter raised. (capitalizeFirstLetter
    lowers the rest, which turned "Renewals Q4" into "Renewals q4".) */
const nameOf = (value: unknown): string => {
  const text = String(value ?? '').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
};

const isInboundRow = (row: any) => String(row?.dialMethod || '').toUpperCase() === 'INBOUND';

/** The row's state in the prototype's six words. `leadsTotal` is null while
    nothing has counted the leads, which never reads as "Not ready". */
const stateOfRow = (row: any, leadsTotal: number | null): CampaignState =>
  campaignState(row?.campaignStatus, { leadsTotal, isInbound: isInboundRow(row) });

const snapshotLeads = (row: any): number | null =>
  row?.campaignAnalytics?.assignedLeads == null ? null : num(row.campaignAnalytics.assignedLeads);

type Health = { text: string; tone: '' | 'warn' | 'bad'; title?: string };

/** The line under the state pill: what the campaign is doing, in words. */
const healthOf = (
  row: any,
  state: CampaignState,
  board: any,
  days: CampaignWindowDays,
  route: InboundRoute | null = null,
): Health => {
  const inbound = isInboundRow(row);
  if (state === 'run') {
    /* Running is not receiving: calls reach an inbound campaign only while
       its number sends them to its team - the same check the campaign page
       makes (src/lib/campaign-inbound-route.ts). Test Inbound 2 read
       "Receiving calls" here while its page said "Number not routed here". */
    if (inbound && route?.receives === false)
      return { text: `Not receiving calls — ${route.short}`, tone: 'warn', title: route.where };
    if (inbound && route?.receives == null && route?.state === 'unknown')
      return { text: "Running — couldn't check the number", tone: '', title: route.reason };
    if (inbound)
      return {
        text: 'Receiving calls',
        tone: '',
        title: route?.number ? `Calls to ${route.number} go to this campaign's team.` : undefined,
      };
    const label = board?.health?.state ? HEALTH_LABEL[board.health.state] : null;
    if (!label) return { text: 'No live report from the dialler yet', tone: '' };
    const tone = label.tone === 'crit' ? 'bad' : label.tone === 'warn' ? 'warn' : '';
    const agents = board?.agents
      ? ` · ${num(board.agents.idle)} of ${num(board.agents.total)} agents free`
      : '';
    /* Why it is not dialling, on the row rather than in a tooltip: a campaign
       could read "Running" for half an hour while calling nobody. */
    const reason =
      label.tone !== 'good' && board?.health?.reason ? ` — ${board.health.reason}` : '';
    return {
      text: `${label.label}${agents}${reason}`,
      tone,
      title: board?.health?.reason || label.label,
    };
  }
  if (state === 'pause') {
    const pause = campaignPauseNotice(row);
    if (!pause) return { text: 'Paused — no new calls are placed', tone: '' };
    return {
      text: pause.title,
      tone: pause.tone === 'crit' ? 'bad' : pause.tone === 'warn' ? 'warn' : '',
      title: `${pause.title}. ${pause.text}`,
    };
  }
  if (state === 'block') return { text: 'No callable leads in its list', tone: 'bad' };
  if (state === 'done') return { text: 'Finished — its results stay here', tone: '' };
  if (state === 'draft') return { text: 'Being set up', tone: '' };
  if (inbound) return { text: 'Line off — not taking calls', tone: '' };
  if (days.afterEnd) return { text: 'Past its end date — reschedule to run again', tone: 'warn' };
  if (days.beforeStart)
    return { text: `Its dates begin ${days.windowText.split(' to ')[0]}`, tone: '' };
  return { text: 'Not started — nothing is dialled until it starts', tone: '' };
};

type RowGates = {
  run: string;
  edit: string;
  del: string;
  create: string;
  open: string;
};

type RowProps = {
  row: any;
  siteName: string;
  groupNames: string;
  board: any;
  gates: RowGates;
  onOpen: (row: any) => void;
  onPlayPause: (row: any) => void;
  onReschedule: (row: any) => void;
  onEdit: (row: any) => void;
  onCopy: (row: any) => void;
  /** Where the inbound campaign's number sends its calls; null for others. */
  route?: InboundRoute | null;
  /** Point the number at this team (then confirm Start, when stopped). */
  onFixRoute?: (row: any) => void;
  fixingRoute?: boolean;
  onDelete: (row: any) => void;
  onMembers: (members: any[]) => void;
  onCallLogs: (type: string, row: any) => void;
};

/** One campaign. Its lead counts are asked of the server once per visible
    row; the stored snapshot stands in until they arrive. */
const CampaignRow = ({
  row,
  siteName,
  groupNames,
  board,
  gates,
  onOpen,
  onPlayPause,
  onReschedule,
  onEdit,
  onCopy,
  route = null,
  onFixRoute,
  fixingRoute = false,
  onDelete,
  onMembers,
  onCallLogs,
}: RowProps) => {
  const id = String(row?._id || '');
  const { data: states } = useCampaignOutcomeStates(id);
  const outcomes = readOutcomes(analyticsFromStates(states) || row?.campaignAnalytics);
  const inbound = isInboundRow(row);
  const leadsTotal = states ? num(states.totalCall) : snapshotLeads(row);
  const state = stateOfRow(row, leadsTotal);
  /* The window belongs to the campaign's own zone, not the reader's. */
  const days = campaignWindowDays(row);
  const health = healthOf(row, state, board, days, route);
  const members = membersOf(row?.members);
  const modeKnown = Boolean(DIAL_METHOD_LABEL[row?.dialMethod]);
  const mode = dialModeOf(row?.dialMethod);
  const running = state === 'run';

  const isCompleted = String(row?.campaignStatus).toUpperCase() === 'COMPLETED';
  const outOfWindow = days.beforeStart || days.afterEnd;
  const canReschedule = !isCompleted && days.afterEnd;
  /* Start: the role first, then what the campaign itself refuses. A finished
     campaign's prototype sentence pointed at Copy, which is not live, so it
     says what can be done instead. */
  const runBlock =
    state === 'done'
      ? "A finished campaign can't restart. Make a new one to call again."
      : campaignRunBlock(state);
  /* An inbound campaign whose number does not send calls to it would run
     and take none (owner, 21 Oct 2026): refused, with the reason. */
  const routeBlock = route ? inboundStartBlock(route) : '';
  const startReason =
    gates.run ||
    runBlock ||
    routeBlock ||
    (outOfWindow
      ? `The campaign window is ${days.windowText}. Edit the dates to start it now.`
      : '');
  /* The one-click fix sits beside the refusal it answers. */
  const offerFix = Boolean(
    route?.canFix && onFixRoute && !gates.run && (running || (!runBlock && routeBlock)),
  );
  const pauseReason = gates.run;
  const editReason =
    gates.edit || (running && !inbound ? 'Pause the campaign to change its leads or team.' : '');
  const deleteReason =
    gates.del ||
    (running && !inbound ? "Pause it first — a running campaign can't be deleted." : '');
  const startLabel = state === 'sched' ? 'Start now' : state === 'pause' ? 'Resume' : 'Start';

  const site = siteName || 'No site';
  const remaining = num(outcomes.pending);
  const assigned = num(outcomes.assigned);
  const clickable = !gates.open;

  return (
    <tr
      className={clickable ? 'click' : undefined}
      onClick={clickable ? () => onOpen(row) : undefined}
    >
      <td className="cx-cname">
        <b title={nameOf(row?.name)}>{nameOf(row?.name) || 'Unnamed campaign'}</b>
        <div className="cx-cl-meta">
          {/* On a narrow screen the Mode column folds in here. */}
          <span className="cx-cl-inmode">
            {modeKnown ? <ModeChip mode={mode} /> : 'Mode not set'}
          </span>
          <span className="cx-cl-where" title={site}>
            {days.startDay ? days.windowText : 'No dates set'}
          </span>
        </div>
      </td>
      <td className="cx-cl-modecol">
        {modeKnown ? <ModeChip mode={mode} /> : <span className="cx-cl-muted">Not set</span>}
      </td>
      <td>
        <div className="cx-cl-team">
          <Users className="cx-i" aria-hidden="true" />
          <div>
            {row?.queue ? (
              <span className="cx-cl-queue" title={String(row.queue)}>
                Queue {String(row.queue).split('@')[0]}
              </span>
            ) : (
              <span className="cx-cl-muted">No team queue</span>
            )}
            {members.length ? (
              <button
                type="button"
                className="cx-cl-sub cx-cl-lnk"
                title="The people on this campaign"
                onClick={(event) => {
                  event.stopPropagation();
                  onMembers(members);
                }}
              >
                {members.length} agent{members.length === 1 ? '' : 's'}
              </button>
            ) : (
              <small className="cx-cl-sub">Nobody on it yet</small>
            )}
          </div>
        </div>
      </td>
      <td title={inbound ? undefined : groupNames || 'No contact list'}>
        {inbound ? (
          <span className="cx-cl-muted">Inbound — no list</span>
        ) : assigned ? (
          <Prog
            value={Math.max(0, assigned - remaining)}
            total={assigned}
            label={`${fmt(remaining)} of ${fmt(assigned)} left`}
          />
        ) : (
          <span className="cx-cl-muted">
            {groupNames ? 'No leads in its list' : 'No contact list'}
          </span>
        )}
      </td>
      <td className="cx-num">
        {outcomes.dialed ? (
          <button
            type="button"
            className="cx-cl-lnk cx-num"
            title="Contacts called at least once — open them"
            onClick={(event) => {
              event.stopPropagation();
              onCallLogs('ALL', row);
            }}
          >
            {fmt(outcomes.dialed)}
          </button>
        ) : (
          <span className="cx-cl-zero">0</span>
        )}
      </td>
      <td className="cx-num">
        {outcomes.answered ? (
          <button
            type="button"
            className="cx-cl-lnk cx-num"
            title="People reached — open them"
            onClick={(event) => {
              event.stopPropagation();
              onCallLogs('ANSWERED', row);
            }}
          >
            {fmt(outcomes.answered)}
          </button>
        ) : (
          <span className="cx-cl-zero">0</span>
        )}
      </td>
      <td>
        <span title={health.title || health.text}>
          <StatePill state={state} />
        </span>
        {/* The line under the pill only when it says more than the pill does:
            a warning, or what a running campaign is doing right now. */}
        {health.tone || state === 'run' ? (
          <span className={`cx-health ${health.tone}`} title={health.title || health.text}>
            {health.text}
          </span>
        ) : null}
        {offerFix ? (
          /* The row opens the campaign on a click; this button must not. */
          <span className="cx-cl-fixwrap" onClick={(event) => event.stopPropagation()}>
            <Btn
              small
              className="cx-cl-fixroute"
              disabled={fixingRoute}
              title={
                running
                  ? `Send calls to ${route?.number} to this campaign's team`
                  : `Send calls to ${route?.number} to this campaign's team, then start it`
              }
              onClick={() => onFixRoute?.(row)}
            >
              {fixingRoute ? 'Working…' : 'Send its calls to this team'}
            </Btn>
          </span>
        ) : null}
      </td>
      <td>
        <div className="cx-acts">
          {running ? (
            <IconAction
              icon={Pause}
              label="Pause"
              reason={pauseReason}
              onClick={() => onPlayPause(row)}
            />
          ) : (
            <IconAction
              icon={Play}
              label={startLabel}
              reason={startReason}
              onClick={() => onPlayPause(row)}
            />
          )}
          <IconAction icon={Eye} label="Open" reason={gates.open} onClick={() => onOpen(row)} />
          <IconAction icon={Pencil} label="Edit" reason={editReason} onClick={() => onEdit(row)} />
          {/* The rarer actions wait behind "More", so a row shows three icons
              instead of six. The menu sits in a portal, and React still bubbles
              its clicks to the row - which would open the campaign - so they
              stop here. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="cx-ib"
                title="More"
                aria-label="More actions"
                onClick={(event) => event.stopPropagation()}
              >
                <MoreHorizontal aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="cx-cl-more"
              onClick={(event) => event.stopPropagation()}
            >
              {/* Kept from the old row: a campaign past its end date can be
                  given a new run. Shown only where it applies. */}
              {canReschedule ? (
                <DropdownMenuItem
                  disabled={Boolean(gates.run)}
                  title={gates.run || undefined}
                  onSelect={() => onReschedule(row)}
                >
                  <CalendarClock aria-hidden="true" />
                  Reschedule
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem
                disabled={Boolean(gates.create)}
                title={gates.create || undefined}
                onSelect={() => onCopy(row)}
              >
                <Copy aria-hidden="true" />
                Copy
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                disabled={Boolean(deleteReason)}
                title={deleteReason || undefined}
                onSelect={() => onDelete(row)}
              >
                <Trash2 aria-hidden="true" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </td>
    </tr>
  );
};

/**
 * `embedded` drops the page head and the KPI strip, for a host page that has
 * its own (nothing passes it today; kept so the prop stays valid).
 */
const Campaign = ({ embedded = false }: { embedded?: boolean }) => {
  const navigate = useNavigate();
  const queryClient: any = useQueryClient();
  const { features } = useCompanyFeatures();
  const campaignAccess = features?.plan_features?.campaign?.action;
  const access = useCampaignAccess();

  /* The tier AND the permission the old page already checked: the tier can
     only narrow what the role tree allows, never widen it. */
  const gate = useCallback(
    (key: CampaignAbility, perm: string) =>
      access.why(key) || (campaignAccess?.[perm] ? '' : ROLE_REFUSED),
    [access, campaignAccess],
  );
  const gates: RowGates = useMemo(
    () => ({
      run: gate('run', 'pause'),
      edit: gate('edit', 'edit'),
      del: gate('del', 'delete'),
      create: gate('create', 'add'),
      open: campaignAccess?.summary ? '' : ROLE_REFUSED,
    }),
    [gate, campaignAccess],
  );

  const [search, setSearch] = useState<string>('');
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(1);

  /* Names for the two ids a campaign row carries. */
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
        return ids.length ? `${ids.length} list${ids.length === 1 ? '' : 's'}` : '';
      return names.length > 2 ? `${names[0]} +${names.length - 1} more` : names.join(', ');
    },
    [groupRows],
  );

  const [modalState, setModalState] = useState<ModalState>({ open: false, type: null, data: [] });
  /* copyFrom: a new campaign opened on a copy of a campaign or on a saved
     template (src/lib/campaign-copy.ts). */
  const [drawerState, setDrawerState] = useState<{
    isModalOpen: boolean;
    selectedCampaign: any;
    copyFrom?: CampaignStartFrom | null;
  }>({
    isModalOpen: false,
    selectedCampaign: null,
  });
  const [isRefreshingFigures, setRefreshingFigures] = useState(false);
  const { socketEventsManager } = useContext(SocketEvents);

  /* ── the campaigns ────────────────────────────────────────────────────
     One read of the whole set (newest first) feeds the figures, the filter
     counts and the table, so a state the filter counts is the state the row
     shows. The wizard, the board and the socket all refresh this key. */
  const {
    data: listResult,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['campaignListForKpis'],
    enabled: !access.isAgent,
    queryFn: () =>
      campaignList({
        page: 1,
        limit: LIST_LIMIT,
        filters: [],
        sort: { key: 'createdAt', desc: true },
      }),
    select: (data: any) => {
      const result = data?.data?.data?.result || {};
      return {
        rows: (Array.isArray(result?.rows) ? result.rows : []) as any[],
        total: num(result?.total ?? result?.totalItems),
      };
    },
    refetchOnWindowFocus: false,
  });
  const allCampaigns: any[] = useMemo(() => listResult?.rows ?? [], [listResult]);

  /* The dialer service pushes a board per running campaign every few seconds
     on "campaign-live-stats", kept here by campaign id. A board older than
     30 s is treated as gone. */
  const [liveBoards, setLiveBoards] = useState<Record<string, { board: any; at: number }>>({});

  const { mutate: mutateCampaignAnalytics } = useMutation({
    mutationFn: campaignAnalytics,
    onSuccess: (response: any, variables: any) => {
      const analytics = response?.data?.data?.result;
      const campaignId = variables?.campaignId;
      if (!analytics || !campaignId) return;
      queryClient.setQueriesData({ queryKey: ['campaignListForKpis'] }, (oldData: any) => {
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
  });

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
      /* The row's counts are read live, not from the snapshot that mutation
         rewrites; they need asking again too. */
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
  }, [socketEventsManager, queryClient, mutateCampaignAnalytics]);
  const liveBoardFor = (id: string) => {
    const entry = liveBoards[String(id)];
    return entry && Date.now() - entry.at < 30000 ? entry.board : null;
  };
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);

  /* ── the figures ────────────────────────────────────────────────────── */
  const stateById = useMemo(() => {
    const map: Record<string, CampaignState> = {};
    allCampaigns.forEach((row) => {
      map[String(row?._id)] = stateOfRow(row, snapshotLeads(row));
    });
    return map;
  }, [allCampaigns]);

  const stateCounts = useMemo(() => {
    const out: Partial<Record<CampaignState, number>> = {};
    allCampaigns.forEach((row) => {
      const st = stateById[String(row?._id)];
      if (st) out[st] = (out[st] || 0) + 1;
    });
    return out;
  }, [allCampaigns, stateById]);

  const kpis = useMemo(() => {
    const count = (s: CampaignState) =>
      allCampaigns.filter((r) => stateById[String(r?._id)] === s).length;
    const totals = allCampaigns.reduce(
      (acc, row) => {
        const o = readOutcomes(row?.campaignAnalytics);
        acc.answered += o.answered;
        acc.dialed += o.dialed;
        return acc;
      },
      { answered: 0, dialed: 0 },
    );
    /* Need attention: running but held back (the dialler's own health says
       waiting or limited), or not ready to run at all. */
    const attention = allCampaigns.filter((row) => {
      const s = stateById[String(row?._id)];
      if (s === 'block') return true;
      if (s !== 'run') return false;
      const entry = liveBoards[String(row?._id)];
      const board = entry && Date.now() - entry.at < 30000 ? entry.board : null;
      const tone = board?.health?.state ? HEALTH_LABEL[board.health.state]?.tone : null;
      return tone === 'crit' || tone === 'warn';
    }).length;
    /* Agents on duty: only the dialler's live boards know who is signed in,
       and only for running campaigns. Counted once per person across them. */
    const freshBoards = Object.values(liveBoards)
      .filter((entry) => Date.now() - entry.at < 30000)
      .map((entry) => entry.board);
    const onDuty = new Set<string>();
    freshBoards.forEach((board) =>
      (Array.isArray(board?.agents?.rows) ? board.agents.rows : []).forEach((agent: any) => {
        if (!agent?.duty || agent.duty === 'offline' || agent.phase === 'not_joined') return;
        onDuty.add(String(agent.userUuid || agent.extension || agent.name || ''));
      }),
    );
    const everyone = new Set<string>();
    allCampaigns.forEach((row) =>
      membersOf(row?.members).forEach((m: any) => {
        const key = String(m?.user_uuid || m?.extension || '');
        if (key) everyone.add(key);
      }),
    );
    return {
      total: allCampaigns.length,
      running: count('run'),
      paused: count('pause'),
      scheduled: count('sched'),
      attention,
      boards: freshBoards.length,
      onDuty: onDuty.size,
      people: everyone.size,
      ...totals,
    };
  }, [allCampaigns, stateById, liveBoards]);

  /* ── search, filter, page ───────────────────────────────────────────── */
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allCampaigns;
    return allCampaigns.filter((row) =>
      [row?.name, row?.queue, siteNameOf(row?.siteId), DIAL_METHOD_LABEL[row?.dialMethod]]
        .map((v) => String(v || '').toLowerCase())
        .some((v) => v.includes(q)),
    );
  }, [allCampaigns, search, siteNameOf]);
  const filtered = useMemo(
    () =>
      filter === 'all' ? matches : matches.filter((row) => stateById[String(row?._id)] === filter),
    [matches, filter, stateById],
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  useEffect(() => setPage(1), [search, filter]);

  /* ── mutations ──────────────────────────────────────────────────────── */
  const invalidateCampaigns = () => {
    queryClient.invalidateQueries(['getCampaignList']);
    queryClient.invalidateQueries({ queryKey: ['getCampaignListForPreview'] });
    queryClient.invalidateQueries({ queryKey: ['campaignListForKpis'] });
  };

  const { mutate: mutateStatus, isPending: isTogglingStatus } = useMutation({
    mutationFn: (payload: any) => playPauseCampaign(payload),
    onError: (_error: any, variables: any) => {
      if (variables?.campaignStatus === 'PROCESSING')
        forgetCampaignStartedByMe(variables?.campaignId);
    },
    onSuccess: (data: any, variables: any) => {
      if (data?.status !== 200) {
        if (variables?.campaignStatus === 'PROCESSING')
          forgetCampaignStartedByMe(variables?.campaignId);
        return;
      }
      invalidateCampaigns();
      if (variables?.campaignStatus === 'RESCHEDULED') {
        handleAlert({ text: 'Campaign has been rescheduled successfully', type: 'success' });
        return;
      }
      /* Start and pause leave you on the list; the eye opens the board. */
      if (variables?.campaignStatus === 'PROCESSING') {
        /* Started outside its calling hours: the engine pauses it again at
           once, so do not claim it started - raise the hours notice this
           browser already knows how to show. */
        const startedCampaign = allCampaigns.find(
          (row: any) => String(row?._id || '') === String(variables?.campaignId || ''),
        );
        const window = startedCampaign ? campaignWindow(startedCampaign) : null;
        if (window && !window.open) {
          globalThis.dispatchEvent?.(
            new CustomEvent('mcm:campaign-hours-closed', { detail: startedCampaign }),
          );
        } else {
          handleAlert({
            text: isInboundCampaign(startedCampaign)
              ? 'Campaign started. Its number now rings the agents on its team.'
              : 'Campaign started. Agents assigned to it can now join and start dialling.',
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
      setDeleteTarget(null);
      invalidateCampaigns();
    },
  });

  /* ── row actions ────────────────────────────────────────────────────── */
  /* Pausing is instant. Starting asks first (StartPreflight), because
     "Running" is the one state this product can show while placing no call
     at all; the panel says which of those is true before it goes green. */
  const [startConfirm, setStartConfirm] = useState<any>(null);
  /* Starting: any smart list the campaign dials is brought up to date first,
     because the campaign service reads a list's members as they stand
     (MCM_SMART_LISTS_V1). Quiet: a list that cannot be refreshed still
     starts with the members it has. */
  const refreshSmartGroupsOf = (data: any) =>
    refreshSmartListsOf(data?.groupId, refreshSmartList, (id) =>
      isSmartList((groupRows as any[]).find((group: any) => String(group?._id) === id)),
    );
  const applyStatusChange = async (data: any) => {
    const starting = data?.campaignStatus !== 'PROCESSING';
    /* Starting is a management action: it changes the campaign's state and
       nothing else. Remembered BEFORE the request so the background joiner
       (components/running-campaign-outer/campaign-auto-joiner.tsx), which
       polls the running list, never puts the person who pressed Start onto
       the campaign, sets them Available or opens the campaign dialer for
       them (owner, 21 Oct 2026). Pausing withdraws it. */
    if (starting) rememberCampaignStartedByMe(data?._id);
    else forgetCampaignStartedByMe(data?._id);
    if (starting) await refreshSmartGroupsOf(data);
    mutateStatus({
      campaignId: data?._id,
      campaignStatus: starting ? 'PROCESSING' : 'PAUSE',
    });
  };
  /* Where each inbound campaign's number sends its calls: the number's own
     rule in the inventory, read the way the campaign page reads it
     (src/lib/campaign-inbound-route.ts). */
  const INVENTORY_LIMIT = 1000;
  const {
    data: inventoryNumbers = [],
    isSuccess: inventoryRead,
    isError: inventoryFailed,
  } = useQuery({
    queryKey: ['allNumbersListInInventory'],
    queryFn: () => allNumbersList({ page: 1, limit: INVENTORY_LIMIT }),
    select: (data: any) => data?.data?.data?.result?.rows || [],
    staleTime: 60 * 1000,
  });
  /* What a fix just did, until the inventory read catches up. */
  const [routedNow, setRoutedNow] = useState<Record<string, boolean>>({});
  const routeOf = (row: any): InboundRoute | null => {
    if (!isInboundRow(row)) return null;
    const id = String(row?._id || '');
    return inboundRouteOf({
      campaign: row,
      inventory: inventoryNumbers as any[],
      inventoryKnown: inventoryRead && !inventoryFailed,
      inventoryComplete: (inventoryNumbers as any[]).length < INVENTORY_LIMIT,
      campaigns: allCampaigns as any[],
      routedOverride: id in routedNow ? routedNow[id] : null,
    });
  };
  /* "Send its calls to this team", then Start (the confirmation panel) when
     the campaign is not running. The queue id is read from the campaign's
     record when the list row does not carry it. */
  const [fixingRouteId, setFixingRouteId] = useState('');
  const fixRouteThenStart = async (row: any) => {
    const id = String(row?._id || '');
    const route = routeOf(row);
    if (!id || !route?.didRow || fixingRouteId) return;
    setFixingRouteId(id);
    try {
      let target = row;
      if (!row?.queue_uuid) {
        target = (await getCampaignDetail({ campaignId: id }))?.data?.data?.result || row;
      }
      await routeNumberToCampaign(route.didRow, target || {});
      setRoutedNow((prev) => ({ ...prev, [id]: true }));
      handleAlert({
        text: `Calls to ${route.number} now go to ${nameOf(row?.name) || 'this campaign'}'s team.`,
        type: 'success',
      });
      queryClient.invalidateQueries({ queryKey: ['allNumbersListInInventory'] });
      if (row?.campaignStatus !== 'PROCESSING') setStartConfirm(row);
    } catch (error: any) {
      handleAlert({
        text:
          error?.response?.data?.error?.message ||
          error?.message ||
          'Could not change the number routing',
        type: 'error',
      });
    } finally {
      setFixingRouteId('');
    }
  };
  useEffect(() => {
    /* Forget a fix once the inventory says the same. */
    setRoutedNow((prev) => {
      const keys = Object.keys(prev);
      if (!keys.length) return prev;
      const next = { ...prev };
      keys.forEach((id) => {
        const row = allCampaigns.find((c: any) => String(c?._id) === id);
        const didRow = row
          ? findDidRow(
              inventoryNumbers as any[],
              row?.settings?.inbound?.did_number || (row?.callerId || [])[0],
            )
          : null;
        if (didRow && row?.queue_uuid && numberRoutedToCampaign(didRow, row) === prev[id])
          delete next[id];
      });
      return Object.keys(next).length === keys.length ? prev : next;
    });
  }, [inventoryNumbers, allCampaigns]);
  const onPlayPause = (data: any) => {
    if (data?.campaignStatus === 'PROCESSING') return applyStatusChange(data);
    /* The row's button is already disabled with the reason; this is the
       guard for any other way in. */
    const block = (() => {
      const route = routeOf(data);
      return route ? inboundStartBlock(route) : '';
    })();
    if (block) return handleAlert({ text: block, type: 'warning' });
    return setStartConfirm(data);
  };
  const onReschedule = (data: any) =>
    mutateStatus({ campaignId: data?._id, campaignStatus: 'RESCHEDULED' });
  const handleNavigateToCallLogs = (type: string, data: any) =>
    navigate('/campaign/all-campaigns/compaign-call-logs', { state: { type, data } });
  /* The id also goes in the URL: router state alone does not survive a reload. */
  const openMonitor = (data: any) =>
    navigate(
      `/campaign/all-campaigns/compaign-record?campaignId=${encodeURIComponent(String(data?._id || ''))}`,
      { state: { campaignDetails: data, campaignId: data?._id } },
    );

  /* The stored figures are recomputed only when something asks. The socket
     asks after every call; this asks for the rows on screen now. */
  const refreshFigures = () => {
    if (isRefreshingFigures) return;
    setRefreshingFigures(true);
    pageRows.forEach((row) => {
      const id = String(row?._id || '');
      if (!id) return;
      mutateCampaignAnalytics({ campaignId: id });
      queryClient.invalidateQueries({ queryKey: ['campaignOutcomeStates', id] });
    });
    setTimeout(() => setRefreshingFigures(false), 1500);
  };

  /* ── agents work from My campaigns ──────────────────────────────────── */
  if (access.isAgent) {
    return (
      <CxPage>
        <Denied
          title="Campaigns are managed by supervisors and campaign managers"
          text="Your campaigns are under My campaigns. Go on duty there and their calls will come to you."
        />
      </CxPage>
    );
  }

  /* Need attention also counts a running inbound campaign whose number
     sends its calls somewhere else: it reads Running and takes none. */
  const notReceiving = allCampaigns.filter(
    (row) => stateById[String(row?._id)] === 'run' && routeOf(row)?.receives === false,
  ).length;
  const attention = kpis.attention + notReceiving;
  /* The page's figures as one quiet line under the title, not a block of
     boxes: the state counts already sit on the filter below, so the line
     carries only what the filter does not. Attention is red only when there
     is some. */
  const reachRate = kpis.dialed ? Math.round((kpis.answered / kpis.dialed) * 100) : null;
  const statLine = (
    <span className="cx-cl-stats">
      <span>
        <b>{kpis.running}</b> of {kpis.total} running
      </span>
      <span
        className={attention ? 'is-bad' : undefined}
        title={notReceiving ? 'Waiting for agents, not ready, or not receiving calls' : 'Waiting for agents or not ready'}
      >
        <b>{attention}</b> need attention
      </span>
      <span>
        <b>{fmt(kpis.dialed)}</b> contacts called
      </span>
      <span title="People reached ÷ contacts called">
        <b>{fmt(kpis.answered)}</b> reached{reachRate == null ? '' : ` (${reachRate}%)`}
      </span>
      {kpis.boards ? (
        <span title="Signed in across running campaigns">
          <b>{kpis.onDuty}</b>
          {kpis.people ? ` of ${kpis.people}` : ''} agents on duty
        </span>
      ) : null}
    </span>
  );

  const truncated = num(listResult?.total) > allCampaigns.length;

  return (
    <CxPage className="cx-cl">
      {!embedded ? (
        <PageHead
          title="Campaigns"
          info={`${access.isOwner ? 'Every campaign in the company.' : 'Campaigns run by the teams you supervise.'} Open one to watch it live.`}
          desc={statLine}
          actions={
            <>
              <Btn icon={Users} onClick={() => navigate('/campaign/leads')}>
                Contact lists
              </Btn>
              <Btn
                icon={Plus}
                tone="primary"
                reason={gates.create}
                onClick={() => setDrawerState({ selectedCampaign: null, isModalOpen: true })}
              >
                New campaign
              </Btn>
            </>
          }
        />
      ) : null}

      <Card
        foot={
          <>
            <span>
              {filtered.length} of {allCampaigns.length} campaign
              {allCampaigns.length === 1 ? '' : 's'} · updates live
              {truncated ? ` · the newest ${LIST_LIMIT} are listed` : ''}
            </span>
            <span className="grow" />
            <Btn
              small
              icon={RefreshCw}
              disabled={isRefreshingFigures || !pageRows.length}
              title="Recount the figures for the campaigns on this page"
              onClick={refreshFigures}
            >
              {isRefreshingFigures ? 'Refreshing…' : 'Refresh figures'}
            </Btn>
            {pageCount > 1 ? (
              <span className="cx-cl-pager">
                <button
                  type="button"
                  className="cx-ib"
                  aria-label="Previous page"
                  title="Previous page"
                  disabled={currentPage <= 1}
                  onClick={() => setPage(currentPage - 1)}
                >
                  <ChevronLeft aria-hidden="true" />
                </button>
                <span>
                  Page {currentPage} of {pageCount}
                </span>
                <button
                  type="button"
                  className="cx-ib"
                  aria-label="Next page"
                  title="Next page"
                  disabled={currentPage >= pageCount}
                  onClick={() => setPage(currentPage + 1)}
                >
                  <ChevronRight aria-hidden="true" />
                </button>
              </span>
            ) : null}
          </>
        }
      >
        {/* Search and the state filter head the table they act on. */}
        <div className="cx-toolbar cx-cl-bar">
          <SearchBox value={search} onChange={setSearch} placeholder="Search campaigns" />
          <Seg
            label="Campaign state"
            value={filter}
            onChange={setFilter}
            options={FILTERS.map(([value, label]) => ({
              value,
              label,
              count: value === 'all' ? allCampaigns.length : stateCounts[value] || 0,
            }))}
          />
        </div>
        <div className="cx-tblwrap">
          <table className="cx-tbl cx-cl-tbl">
            <thead>
              <tr>
                <th>Campaign</th>
                <th className="cx-cl-modecol">Mode</th>
                <th>Team</th>
                <th>Leads</th>
                <th>Calls</th>
                <th>Reached</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => (
                <CampaignRow
                  key={String(row?._id)}
                  row={row}
                  siteName={siteNameOf(row?.siteId)}
                  groupNames={groupNamesOf(row?.groupId)}
                  board={liveBoardFor(row?._id)}
                  route={routeOf(row)}
                  onFixRoute={fixRouteThenStart}
                  fixingRoute={fixingRouteId === String(row?._id || '')}
                  gates={gates}
                  onOpen={openMonitor}
                  onPlayPause={onPlayPause}
                  onReschedule={onReschedule}
                  onEdit={(data) => setDrawerState({ selectedCampaign: data, isModalOpen: true })}
                  onCopy={(data) =>
                    setDrawerState({
                      selectedCampaign: null,
                      isModalOpen: true,
                      copyFrom: {
                        kind: 'campaign',
                        id: String(data?._id || ''),
                        name: String(data?.name || ''),
                      },
                    })
                  }
                  onDelete={setDeleteTarget}
                  onMembers={(members) =>
                    setModalState({ open: true, type: 'People on this campaign', data: members })
                  }
                  onCallLogs={handleNavigateToCallLogs}
                />
              ))}
              {!pageRows.length ? (
                <tr>
                  <td colSpan={8} className="empty">
                    {isLoading ? (
                      'Loading campaigns…'
                    ) : isError ? (
                      'The campaigns could not be loaded. Try again in a moment.'
                    ) : allCampaigns.length ? (
                      'No campaigns in this view.'
                    ) : (
                      <span className="cx-cl-first">
                        <Volume2 className="cx-i" aria-hidden="true" />
                        No campaigns yet. Create one to start dialling.
                      </span>
                    )}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Card>

      {drawerState?.isModalOpen && (
        <SideDrawer
          isOpen={drawerState?.isModalOpen}
          title={
            drawerState?.selectedCampaign
              ? `Edit ${drawerState?.selectedCampaign?.name || 'campaign'}${
                  dialModeLabel(drawerState?.selectedCampaign?.dialMethod)
                    ? ` · ${dialModeLabel(drawerState?.selectedCampaign?.dialMethod)}`
                    : ''
                }`
              : drawerState?.copyFrom
                ? `New campaign from ${drawerState.copyFrom.kind === 'template' ? 'template ' : ''}${drawerState.copyFrom.name || 'a copy'}`
                : 'New campaign'
          }
          isTab={false}
          enableResponsive
          headerClassName="min-h-8 px-4 sm:px-5"
          handleClose={() => setDrawerState({ selectedCampaign: null, isModalOpen: false })}
          content={
            <div className="h-full">
              <div className="h-full sm:min-w-[640px] md:min-w-0">
                <AddEditCampaign
                  key={
                    drawerState?.selectedCampaign?._id ||
                    `new-${drawerState?.copyFrom?.kind || ''}-${drawerState?.copyFrom?.id || 'blank'}`
                  }
                  copyFrom={drawerState?.selectedCampaign ? null : drawerState?.copyFrom || null}
                  onStartFrom={(source: CampaignStartFrom | null) =>
                    setDrawerState({ selectedCampaign: null, isModalOpen: true, copyFrom: source })
                  }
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

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => (isPendingDeleteCampaign ? undefined : setDeleteTarget(null))}
        title={`Delete ${deleteTarget?.name || 'this campaign'}?`}
        icon={Trash2}
        width={480}
        foot={
          <>
            <Btn disabled={isPendingDeleteCampaign} onClick={() => setDeleteTarget(null)}>
              Keep it
            </Btn>
            <Btn
              tone="danger"
              icon={Trash2}
              disabled={isPendingDeleteCampaign}
              onClick={() => deleteTarget && mutateDeleteCampaign(deleteTarget._id)}
            >
              {isPendingDeleteCampaign ? 'Deleting…' : 'Delete campaign'}
            </Btn>
          </>
        }
      >
        <p className="cx-cl-p">
          The campaign and its settings are removed. This can&rsquo;t be undone.
        </p>
        <p className="cx-cl-p">
          If one of its numbers sends calls to this campaign, that number&rsquo;s own rule is put
          back first.
        </p>
      </Modal>

      {startConfirm ? (
        <StartPreflight
          campaign={startConfirm}
          /* The engine's own board when it has one, so the panel counts what
             the dialler counts. */
          board={liveBoardFor(startConfirm?._id)}
          open
          loading={isTogglingStatus}
          onCancel={() => setStartConfirm(null)}
          onConfirm={() => {
            const route = routeOf(startConfirm);
            const block = route ? inboundStartBlock(route) : '';
            setStartConfirm(null);
            if (block) {
              handleAlert({ text: block, type: 'warning' });
              return;
            }
            applyStatusChange(startConfirm);
          }}
        />
      ) : null}
    </CxPage>
  );
};

export default Campaign;
