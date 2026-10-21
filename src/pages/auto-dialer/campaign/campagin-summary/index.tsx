import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { refreshSmartListsOf } from '@/lib/smart-list-rules';
import { inboundRouteOf, inboundStartBlock } from '@/lib/campaign-inbound-route';
import { forgetCampaignStartedByMe, rememberCampaignStartedByMe } from '@/lib/campaign-auto-join';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  Move,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  Ear,
  Eye,
  MessageCircle,
  Pause,
  Pencil,
  Phone,
  Play,
  RefreshCw,
  RotateCcw,
  Settings,
  Square,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { allNumbersList, campaignList } from '@/services/api';
import {
  findDidRow,
  numberRoutedToCampaign,
  restoreNumberRouting,
  routeNumberToCampaign,
} from '../inbound-routing';

import { Ic, McmIconSprite } from '@/components/mcm/icons';
import { SocketEvents } from '@/context/socket-events-context';
import {
  campaignAnalytics,
  forceWrapCampaignAgent,
  getCampaignDetail,
  playPauseCampaign,
  refreshSmartList,
  resetCampaignResults,
} from '@/services/api';
import { capitalizeFirstLetter, handleAlert } from '@/lib/utils';
import { normalizeCallNumber } from '@/lib/call-number';
import { mergeDialLogRows, quietDialLogRows, type DialLogRow } from '@/lib/campaign-dial-log';
import {
  NEVER_GOT_THROUGH_LABEL,
  NEVER_GOT_THROUGH_ONE_LINER,
  REACH_WORDS,
  neverGotThrough,
  reachOf,
  reachRates,
  storedAnswerRate,
} from '@/lib/campaign-reach';
import { campaignPauseNotice } from '@/lib/campaign-pause-notice';
import { campaignWindowDays, dayWords, storedDay } from '@/lib/campaign-dates';
import {
  agentWaitNote,
  CALL_STATUS_LABEL,
  HEALTH_LABEL,
  OUTCOME_LABEL,
  agentDutyLabel,
  dialModeLabel,
  hasPacingControls,
} from '@/lib/campaign-dial-mode';
import { requestMonitorSession } from '@/lib/monitoring-actions';
import {
  campaignRunBlock,
  campaignState,
  dialModeOf,
  type CampaignAbility,
} from '@/lib/campaign-role';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useCampaignAccess } from '@/hooks/use-campaign-access';
import { useUser } from '@/hooks/use-user';
import { usePlatformClock } from '@/hooks/use-platform-clock';
import { useGetGroupList, useGetSite } from '@/hooks/common';
import { asOfText, clockText } from '@/lib/platform-clock';
import {
  BackLink,
  Btn,
  Card,
  Denied,
  Empty,
  IconAction,
  KV,
  Kpis,
  StatePill,
  initials,
  type KpiItem,
} from '../../shared/cx';
import {
  BreakdownRow,
  DIAL_METHOD_LABEL,
  OutcomeDonut,
  OutcomeLegend,
  fmt,
  num,
  pct,
  readOutcomes,
} from '../campaign-ui';
import {
  reportWindow,
  useCampaignHistory,
  useCampaignLeads,
  useCampaignStates,
  useLiveSnapshot,
} from '../campaign-report-data';
import {
  CampaignAgentPerformance,
  CampaignContactBreakdown,
  CampaignDispositionMix,
  CampaignNumberTable,
  CampaignWindowSummary,
} from '../campaign-report-panels';
import CampaignPreviewTab from './campaign-preview-tab';
import SideDrawer from '@/components/custom/side-drawer';
import AlertConfirm from '@/components/custom/alert-confirm';
import AddEditCampaign from '../add-edit-campaign';
import { RETRY_PERIOD_TYPE, isCampaignLocked } from '../add-edit-campaign/consts';
import StartPreflight from '../start-preflight';
import MoveAgentModal, { type MovePerson } from '../move-agent-modal';
import ContactsTab from './tab-contacts';
import AttemptsTab from './tab-attempts';
import SettingsTab from './tab-settings';
import HistoryTab from './tab-history';
import '@/components/mcm/mcm-page.css';
import '../campaign.css';
import './summary-polish.css';
import '../campaigns-cx.css';

/**
 * MCM Unified Console — campaign monitor.
 *
 * Three questions, in the order a supervisor asks them:
 *
 *   1. Is it running, and if not, what is holding it back?  The health line
 *      at the top: dialling normally, waiting for agents, waiting for
 *      contacts, outside hours, paused.
 *   2. What is happening right now?  Calls in flight (dialling, ringing,
 *      waiting for an agent, talking), which agent is free or busy, and a
 *      feed of the last events. All of it pushed by the dialer engine every
 *      few seconds on the "campaign-live-stats" socket event.
 *   3. How far through the list are we, and how did the calls go?  Lead
 *      progress and outcome counts from the stored analytics (refreshed when
 *      the engine writes a call back), plus this run's connect and abandon
 *      rates against the campaign's own cap.
 *
 * When the engine has not reported (campaign not running, or the server side
 * is not deployed yet) the live panels say so instead of showing zeros.
 */

type TabId = 'activity' | 'contacts' | 'attempts' | 'settings' | 'history' | 'preview';

/* What each dial-log row is called, and how loudly, now lives with the row
   builder in src/lib/campaign-dial-log.ts - because a row is a CALL, not an
   event, and its wording depends on the whole call (its outcome, its cause,
   how long it rang, how long they talked) rather than on one line of the
   engine's feed. The two lookup maps that used to sit here were only ever
   read by this log. */

const secondsSince = (ts?: number | null) =>
  ts ? Math.max(0, Math.floor((Date.now() - ts) / 1000)) : 0;
const mmss = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
/* Times of day on this page go through lib/platform-clock in the zone the
   header clock shows (clockText, below), never the browser's own. */

const ROLE_REFUSED = 'Your role does not allow this.';
/* An inbound campaign is paused and resumed like any other (owner, 19 Oct
   2026): while it is not running the switch hands its number back to the
   rule it had before (dialplan campaign_routing_in_force), so callers stop
   reaching its team; Resume gives the number back to it. */
/* The dialler's board names the customer's leg of a call, not the agent's.
   Whisper and join speak on the leg they are given, so on this board they
   would speak to the customer. Off until the board reports the agent's leg. */

const RETRY_UNIT_WORDS: Record<string, string> = {
  [RETRY_PERIOD_TYPE.MIN]: 'min',
  [RETRY_PERIOD_TYPE.HOUR]: 'h',
  [RETRY_PERIOD_TYPE.DAY]: 'days',
};

const WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const dayShort = (day: string) => day.charAt(0).toUpperCase() + day.slice(1, 3);

/** The campaign's calling hours as one line: "Mon–Fri 09:00–18:00 · Sat 10:00–14:00 (Asia/Kolkata)".
    Read the way lib/campaign-window reads them: no hours set means open all day. */
const hoursWords = (campaign: any): string => {
  const value = campaign?.settings?.operational_hours?.value;
  const zone = campaign?.timezone ? ` (${campaign.timezone})` : '';
  if (!value || typeof value !== 'object') return `Any time — no calling hours set${zone}`;
  const groups: Array<{ days: string[]; hours: string }> = [];
  WEEK.forEach((day, index) => {
    const config = value[day];
    if (!config || config.open === false) return;
    const hours = config.start && config.end ? `${config.start}–${config.end}` : 'all day';
    const last = groups[groups.length - 1];
    if (last && last.hours === hours && WEEK.indexOf(last.days[last.days.length - 1]) === index - 1) {
      last.days.push(day);
    } else {
      groups.push({ days: [day], hours });
    }
  });
  if (!groups.length) return 'No open days set';
  return (
    groups
      .map(
        (g) =>
          `${g.days.length > 1 ? `${dayShort(g.days[0])}–${dayShort(g.days[g.days.length - 1])}` : dayShort(g.days[0])} ${g.hours}`,
      )
      .join(' · ') + zone
  );
};


const CampaignRecord = () => {
  const { state } = useLocation();
  const queryClient: any = useQueryClient();
  const { features } = useCompanyFeatures();
  const { user } = useUser();
  const { socketEventsManager } = useContext(SocketEvents);
  const campaignAccess = features?.plan_features?.campaign?.action;
  /* The Campaign area's role layer (lib/campaign-role.ts). */
  const access = useCampaignAccess();
  /* Rescue of a stuck call from the board: the same permission as taking over a call. */
  const mayRescue = Boolean(features?.plan_features?.monitoring_features?.action?.intercept);

  const [searchParams] = useSearchParams();
  const { campaignDetails, campaignId } = (state || {}) as any;
  /* Router state is lost on a reload or a pasted link; the id in the query
     string is not, and the board needs one to ask for anything at all. */
  const resolvedCampaignId =
    campaignId || campaignDetails?._id || searchParams.get('campaignId') || '';

  const [tab, setTab] = useState<TabId>('activity');
  /* The campaign wizard, opened from the header's Settings button and from
     the Edit button on the Settings tab. Same drawer the campaign list uses. */
  const [isEditOpen, setEditOpen] = useState(false);
  /* Stopping is not pausing: it ends the campaign for good, so it asks. */
  const [isStopOpen, setStopOpen] = useState(false);
  const [analytics, setAnalytics] = useState<any>(campaignDetails?.campaignAnalytics || {});
  const [live, setLive] = useState<any>(null);
  const [liveReceivedAt, setLiveReceivedAt] = useState<number>(0);
  /* The platform clock: `now` ticks once a second and drives the elapsed
     times on the live rows; `clockZone` is the zone every time on this page
     is written in, the same one the header clock shows. */
  const { now, timeZone: clockZone, short: clockShort, label: clockLabel } = usePlatformClock();

  const { data: detail, isLoading: isLoadingDetail } = useQuery({
    queryKey: ['campaignDetail', resolvedCampaignId],
    queryFn: () => getCampaignDetail({ campaignId: resolvedCampaignId }),
    select: (data: any) => data?.data?.data?.result,
    enabled: Boolean(resolvedCampaignId),
    refetchOnWindowFocus: false,
  });
  const campaign = detail || campaignDetails || {};

  /* Inbound routing of the outgoing number: read the number's rule from the
     inventory so the page can say where calls go today and offer the switch. */
  const {
    data: inventoryRows = [],
    refetch: refetchInventory,
    isSuccess: inventoryRead,
    isError: inventoryFailed,
  } = useQuery({
    queryKey: ['allNumbersListInInventory'],
    queryFn: () => allNumbersList({ page: 1, limit: 1000 }),
    select: (data: any) => data?.data?.data?.result?.rows || [],
  });
  const [isRouting, setIsRouting] = useState(false);
  /* The number list can lag a moment behind a change just made here, so the
     page remembers what it just did until the list catches up. */
  const [routedOverride, setRoutedOverride] = useState<boolean | null>(null);
  const inboundNumber =
    campaign?.settings?.inbound?.did_number || (campaign?.callerId || [])[0] || '';
  const inboundDidRow = findDidRow(inventoryRows, inboundNumber);
  const routedFromList = Boolean(
    inboundDidRow && numberRoutedToCampaign(inboundDidRow, campaign || {}),
  );
  const routedHere = routedOverride ?? routedFromList;
  useEffect(() => {
    if (routedOverride !== null && routedFromList === routedOverride) setRoutedOverride(null);
  }, [routedFromList, routedOverride]);
  const toggleInboundRouting = async () => {
    if (!inboundDidRow) return;
    setIsRouting(true);
    try {
      if (routedHere) {
        await restoreNumberRouting(
          inboundDidRow,
          campaign?.settings?.inbound?.previous_business_hours || null,
        );
        setRoutedOverride(false);
        handleAlert({
          text: `+${String(inboundDidRow.did_number).replace(/^\+/, '')} follows its own rule again.`,
          type: 'success',
        });
      } else {
        await routeNumberToCampaign(inboundDidRow, campaign || {});
        setRoutedOverride(true);
        handleAlert({
          text: `Calls to +${String(inboundDidRow.did_number).replace(/^\+/, '')} now go to this team.`,
          type: 'success',
        });
        /* The fix next to a refused Start: the number is put right, then
           the Start confirmation opens - one click from the notice. */
        if (String(campaign?.campaignStatus).toUpperCase() !== 'PROCESSING' && String(campaign?.campaignStatus).toUpperCase() !== 'COMPLETED') {
          setStartOpen(true);
        }
      }
      await refetchInventory();
    } catch (error: any) {
      handleAlert({
        text:
          error?.response?.data?.error?.message ||
          error?.message ||
          'Could not change the number routing',
        type: 'error',
      });
    } finally {
      setIsRouting(false);
    }
  };

  const { mutate: refreshAnalytics, isPending: isRefreshing } = useMutation({
    mutationFn: campaignAnalytics,
    onSuccess: (response: any) => {
      const next = response?.data?.data?.result;
      if (next) setAnalytics(next);
    },
  });

  const { mutate: mutateStatus, isPending: isTogglingStatus } = useMutation({
    /* Starting: the campaign's smart lists are brought up to date first
       (src/lib/smart-list-rules.ts). */
    mutationFn: async (payload: any) => {
      /* Starting is a management action (owner, 21 Oct 2026): it changes the
         campaign's state and nothing else. Remembered before the request so
         the background joiner never puts the person who pressed it onto the
         campaign or opens its dialer for them (lib/campaign-auto-join.ts,
         startedByMe). Pausing withdraws it. */
      if (payload?.campaignStatus === 'PROCESSING') rememberCampaignStartedByMe(payload?.campaignId);
      else if (payload?.campaignStatus === 'PAUSE') forgetCampaignStartedByMe(payload?.campaignId);
      if (payload?.campaignStatus === 'PROCESSING') {
        await refreshSmartListsOf(campaign?.groupId, refreshSmartList);
      }
      return playPauseCampaign(payload);
    },
    /* The request's own error toast says what went wrong. */
    onError: (_error: any, payload: any) => {
      if (payload?.campaignStatus === 'PROCESSING') forgetCampaignStartedByMe(payload?.campaignId);
    },
    onSuccess: (_data: any, payload: any) => {
      if (payload?.campaignStatus === 'PROCESSING') {
        handleAlert({
          text:
            String(campaign?.dialMethod).toUpperCase() === 'INBOUND'
              ? 'Campaign started. Its number now rings the agents on its team.'
              : 'Campaign started. Agents assigned to it can now join and start dialling.',
          type: 'success',
        });
      } else if (payload?.campaignStatus === 'PAUSE') {
        handleAlert({ text: 'Campaign paused. No new calls will be placed.', type: 'success' });
      }
      queryClient.invalidateQueries({ queryKey: ['campaignDetail', resolvedCampaignId] });
      queryClient.invalidateQueries({ queryKey: ['getCampaignListForPreview'] });
      queryClient.invalidateQueries({ queryKey: ['campaignListForKpis'] });
    },
  });

  /* Supervisor actions. Both are refused by the server unless the person's role
     allows them; the buttons only show with the take-over permission. */
  const serverMessage = (error: any, fallback: string) =>
    error?.response?.status === 404
      ? 'This action is not installed on the server yet.'
      : error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || fallback;
  const { mutate: mutateReset, isPending: isResetting } = useMutation({
    mutationFn: resetCampaignResults,
    onSuccess: (response: any) => {
      const r = response?.data?.data?.result;
      handleAlert({
        text: r ? `Results reset: ${r.leadsReset} lead(s) re-armed. Call logs are kept.` : 'Results reset.',
        type: 'info',
      });
      queryClient.invalidateQueries({ queryKey: ['campaignDetail', resolvedCampaignId] });
      queryClient.invalidateQueries({ queryKey: ['campaignOutcomeStates', resolvedCampaignId] });
      if (resolvedCampaignId) refreshAnalytics({ campaignId: resolvedCampaignId });
    },
    onError: (error: any) =>
      handleAlert({ text: serverMessage(error, 'Could not reset the results.'), type: 'warning' }),
  });
  const { mutate: mutateForceWrap, isPending: isForcingWrap } = useMutation({
    mutationFn: forceWrapCampaignAgent,
    onSuccess: (_response: any, vars: any) =>
      handleAlert({ text: `Wrap-up ended for extension ${vars?.extension}.`, type: 'info' }),
    onError: (error: any) =>
      handleAlert({ text: serverMessage(error, 'Could not end the wrap-up.'), type: 'warning' }),
  });

  /* ── live feed from the dialer engine ─────────────────────────────── */
  useEffect(() => {
    if (!socketEventsManager || !resolvedCampaignId) return;
    const onLive = (payload: any) => {
      if (String(payload?.campaignId) !== String(resolvedCampaignId)) return;
      setLive(payload);
      setLiveReceivedAt(Date.now());
    };
    const onAnalytics = (payload: any) => {
      if (String(payload?.campaignId) !== String(resolvedCampaignId)) return;
      refreshAnalytics({ campaignId: resolvedCampaignId });
      /* The engine recomputed the snapshot because a call ended: the leads
         and the call log have moved too. */
      queryClient.invalidateQueries({ queryKey: ['campaignOutcomeStates', resolvedCampaignId] });
      queryClient.invalidateQueries({ queryKey: ['campaignCallHistory', resolvedCampaignId] });
    };
    const onState = (payload: any) => {
      if (String(payload?._id) !== String(resolvedCampaignId)) return;
      queryClient.invalidateQueries({ queryKey: ['campaignDetail', resolvedCampaignId] });
    };
    socketEventsManager.on('campaign-live-stats', onLive);
    socketEventsManager.on('campaign-analytics-updated', onAnalytics);
    socketEventsManager.on('campaign-state-update', onState);
    /* Ask once for the current board rather than waiting for the next push.
       The campaign document is not always loaded when this runs, and asking
       with no domain is what filled campaign-api's error log with 422
       "Missing or invalid domain" - so fall back to the viewer's own domain,
       and if even that is unknown, wait for the push instead. */
    const domain = campaign?.domain || user?.sip_credentials?.domain || user?.user_info?.domain;
    if (domain) {
      socketEventsManager.emit('campaign-live-calls', {
        domain,
        company_uuid: campaign?.company_uuid || user?.company_info?.uuid,
      });
    }
    return () => {
      socketEventsManager.off('campaign-live-stats', onLive);
      socketEventsManager.off('campaign-analytics-updated', onAnalytics);
      socketEventsManager.off('campaign-state-update', onState);
    };
  }, [
    socketEventsManager,
    resolvedCampaignId,
    campaign?.domain,
    campaign?.company_uuid,
    queryClient,
    refreshAnalytics,
  ]);

  useEffect(() => {
    if (resolvedCampaignId) refreshAnalytics({ campaignId: resolvedCampaignId });
  }, [resolvedCampaignId, refreshAnalytics]);

  /* The engine's board asked for directly, not waited for.
     The socket push is the fast path, but it only arrives every few seconds
     and only while this browser is in the tenant's room - a page opened in
     between, or with the room never joined, showed an empty Overview tab for a
     running campaign. A 404 means the engine is not holding this campaign,
     which is an answer: the board simply stops refreshing and the page falls
     back to what was stored. */
  const { data: restBoard, isError: noLiveBoard } = useLiveSnapshot(
    resolvedCampaignId,
    String(campaign?.campaignStatus).toUpperCase() === 'PROCESSING',
  );
  useEffect(() => {
    if (noLiveBoard || !restBoard) return;
    setLive((current: any) =>
      current && num(current.updatedAt) > num(restBoard.updatedAt) ? current : restBoard,
    );
    setLiveReceivedAt(Date.now());
  }, [restBoard, noLiveBoard]);

  const outcomes = useMemo(() => readOutcomes(analytics), [analytics]);
  const { assigned, answered, noAnswer, dnc, dialed } = outcomes;

  const members: any[] = useMemo(() => {
    const raw = campaign?.members;
    try {
      const parsed = typeof raw === 'string' ? JSON.parse(raw || '[]') : raw;
      if (!Array.isArray(parsed)) return [];
      return Array.from(new Map(parsed.map((m: any) => [m?.user_uuid || m?.uuid, m])).values());
    } catch {
      return [];
    }
  }, [campaign?.members]);

  const dispositions: any[] = Array.isArray(campaign?.agentDisposition)
    ? campaign.agentDisposition
    : [];
  /* The leads store the disposition by NAME, which is what the lead query
     filters on, so the mix is counted by name. */
  const dispositionNames: string[] = useMemo(
    () =>
      Array.from(
        new Set(
          dispositions
            .map((item: any) => String(item?.disposition?.name || item?.name || '').trim())
            .filter(Boolean),
        ),
      ),
    [dispositions],
  );
  const dialer = campaign?.dialerSetting || {};
  const isRunning = String(campaign?.campaignStatus).toUpperCase() === 'PROCESSING';
  const mode = DIAL_METHOD_LABEL[campaign?.dialMethod];
  const paced = hasPacingControls(campaign?.dialMethod);

  const liveIsFresh = Boolean(live) && Date.now() - liveReceivedAt < 30000;
  /* An inbound line that is healthy is receiving calls, not "dialling normally". */
  const health = live?.health?.state
    ? String(campaign?.dialMethod).toUpperCase() === 'INBOUND' && live.health.state === 'running'
      ? { label: 'Receiving calls', tone: 'good' as const }
      : HEALTH_LABEL[live.health.state]
    : null;
  const liveCalls: any[] = Array.isArray(live?.calls?.rows) ? live.calls.rows : [];
  const activeCalls = liveCalls.filter((c) => c?.status !== 'ended');
  const recentEnded = liveCalls.filter((c) => c?.status === 'ended');
  const liveAgents: any[] = Array.isArray(live?.agents?.rows) ? live.agents.rows : [];
  const events: any[] = Array.isArray(live?.events) ? live.events : [];
  /* ONE ROW PER CALL ATTEMPT, updated in place through its lifecycle.

     It used to be an append-only event feed: "Dialling X", then "Ringing X",
     then "Offering X to an agent", then "X - Abandoned" as four separate
     rows, newest first. So a row still said "Ringing" three minutes after
     that call was over, and there was no way to see what became of any one
     contact without reading the feed backwards.

     The grouping is done on `live.calls.rows` - the engine's own call
     objects, each keyed and each carrying the whole story. The event feed
     carries no call id at all, so it cannot be grouped; it is used only for
     skipped leads and for calls that finished before this page was looking.
     The merge keeps finished rows, because the engine drops an ended call
     from its board about twenty seconds after it ends. See
     src/lib/campaign-dial-log.ts. */
  const dialLogRef = useRef<DialLogRow[]>([]);
  const dialLog: DialLogRow[] = useMemo(() => {
    const rows = mergeDialLogRows({
      calls: liveCalls,
      events,
      previous: dialLogRef.current,
      liveFresh: liveIsFresh,
    });
    dialLogRef.current = rows;
    return rows;
    /* The 1s clock ticks the elapsed times on rows still in progress; it
       adds no request of any kind. */
  }, [events, liveCalls, liveIsFresh, now]);
  const run = live?.run || {};
  const leads = live?.leads || null;

  /* Why the log is quiet. An empty log said "Nothing dialled yet" whether
     the next call was seconds away, every lead was parked until the calling
     window opened, or nobody was free - the 14 Sep complaint. While the log
     is empty, one page of contacts is read (the same request the Contacts
     tab makes) so each held or refused one gets its own row with the reason
     and the time it comes free, then one closing row says what the campaign
     as a whole is waiting for. Nothing is fetched once a call has been
     placed. */
  const quietContacts = useCampaignLeads({
    campaignId: resolvedCampaignId,
    limit: 60,
    enabled: dialLog.length === 0,
  });
  /* The lead lists by name, for the closing row's Contact cell - the same
     query the campaign list page runs, shared by key. */
  const { data: leadGroupRows = [] } = useGetGroupList({ type: 'LEAD', generatedBy: null });
  const leadListNames = useMemo(() => {
    const ids = (Array.isArray(campaign?.groupId) ? campaign.groupId : []).map((g: any) => String(g?._id ?? g?.value ?? g ?? '').trim());
    return ids
      .map((id: string) => (leadGroupRows as any[]).find((g: any) => String(g?._id) === id)?.groupName || '')
      .filter(Boolean);
  }, [campaign?.groupId, leadGroupRows]);
  const quietRows: DialLogRow[] = useMemo(() => {
    if (dialLog.length) return [];
    return quietDialLogRows({
      mode: campaign?.dialMethod,
      running: isRunning,
      leads,
      agents: live?.agents ? { total: live.agents.total, idle: live.agents.idle, onCall: live.agents.onCall } : null,
      contacts: quietContacts.data?.rows || [],
      contactsTotal: quietContacts.data?.total,
      listNames: leadListNames,
      now,
      clock: (ms) => clockText(ms, clockZone),
    });
  }, [dialLog.length, campaign?.dialMethod, isRunning, leads, live?.agents, quietContacts.data, leadListNames, now, clockZone]);
  const logRows = dialLog.length ? dialLog : quietRows;
  const targetAbandon = Number(dialer?.target_abandon_rate ?? 3);
  const abandonPct = Number(run?.abandonRate || 0) * 100;
  const abandonOver = abandonPct > targetAbandon;

  /* ── the three sources that do not need the engine ────────────────────
     The live board exists only while the dialer holds the campaign in
     memory, which is a small part of a campaign's life. Everything below is
     read from what the platform stored: the leads themselves and the call
     log. The page uses the board when it is there and these when it is not,
     so no panel is ever empty just because nothing is dialling. */
  /* The window is the campaign's run in the campaign's own zone: from its
     start to today, or to the day it finished once it has (row #12, 9 Sep:
     the card read "to today · Asia/Calcutta" for a New York campaign).
     Not called `window`: that shadows the global inside this component. */
  const reportRange = useMemo(
    () =>
      reportWindow({
        startDate: campaign?.startDate,
        endDate: campaign?.endDate,
        campaignStatus: campaign?.campaignStatus,
        updatedAt: campaign?.updatedAt,
        timezone: campaign?.timezone,
      }),
    [
      campaign?.startDate,
      campaign?.endDate,
      campaign?.campaignStatus,
      campaign?.updatedAt,
      campaign?.timezone,
    ],
  );
  const timezone = reportRange.timezone;
  /* Re-read every half minute while the campaign runs. Both used to be read
     once, when the page opened, and never again: the contact list still said
     "Dialled, no answer 1" for a lead the leads themselves had counted as
     answered for two minutes, and the call-log card was one call behind the
     header. Stopped campaigns are read once. */
  const storedRefreshSeconds = isRunning ? 30 : 0;
  const { states } = useCampaignStates(resolvedCampaignId, storedRefreshSeconds);
  const {
    data: history,
    isLoading: isHistoryLoading,
    dataUpdatedAt: historyReadAt,
  } = useCampaignHistory({
    campaignId: resolvedCampaignId,
    from: reportRange.from,
    to: reportRange.to,
    timezone,
    abandonCapPercent: targetAbandon,
    refreshEverySeconds: storedRefreshSeconds,
  });
  /* And the moment the campaign changes state (paused, completed, started
     again) both are re-read, so a completed page shows the finished run at
     once rather than the last reading of the running one. */
  const campaignStatusForRefresh = String(campaign?.campaignStatus || '').toUpperCase();
  useEffect(() => {
    if (!resolvedCampaignId || !campaignStatusForRefresh) return;
    queryClient.invalidateQueries({ queryKey: ['campaignOutcomeStates', resolvedCampaignId] });
    queryClient.invalidateQueries({ queryKey: ['campaignCallHistory', resolvedCampaignId] });
  }, [campaignStatusForRefresh, queryClient, resolvedCampaignId]);

  /* Lead counts from the leads, call counts from the call log. Neither comes
     from the stored analytics snapshot, which is only as fresh as the last
     time something asked it to recompute. */
  const leadTotal = num(states?.totalCall) || assigned;
  const leadDialed = num(states?.DialedCall) || dialed;
  const leadDnc = num(states?.dnc) || dnc;
  /* "Still callable" is the server's own count of leads that are scheduled,
     in progress or booked for a callback and not DNC - the same test that
     keeps a campaign running. It used to be total minus dialled minus DNC,
     which read 0 for a lead that had been reached once and is due to be
     tried again, while the agent's card said the opposite. */
  const leadRemaining = states
    ? num(states.PendingCall)
    : Math.max(0, leadTotal - leadDialed - leadDnc);
  const leadWorked = Math.max(0, leadTotal - leadRemaining);
  const historyCalls = num(history?.totals?.calls);
  const historyAnswered = num(history?.totals?.answered);
  /* Calls that never got through to a phone, and the answer rate with those
     out of the bottom of the fraction. Both from src/lib/campaign-reach.ts,
     which also carries the caveat about what this count can and cannot be
     said to be. */
  const neverThrough = neverGotThrough(history?.totals);
  const storedRate = storedAnswerRate(history?.totals);
  /* The same fraction for the engine's own 30-day counters, which carry their
     own leftover bucket in `failed`. */
  const liveConnect = reachRates({
    placed: num(run?.dialed),
    reached: num(run?.answeredLive),
    network_refused: num(run?.failed),
  });
  const leadAnswered = states ? num(states.connected) : answered;
  const leadNoAnswer = states ? num(states.DialedButNotAnswered) : noAnswer;
  /* The donut takes the same shape the stored snapshot has, filled with the
     counts just read from the leads. One drawing, one source. */
  const outcomeAnalytics = states
    ? {
        assignedLeads: leadTotal,
        dialedLeads: leadDialed,
        answeredLeads: leadAnswered,
        totalCallNotAnswered: leadNoAnswer,
        totalDnc: leadDnc,
        pendingLeads: leadRemaining,
      }
    : analytics;

  const KPI_CARDS = liveIsFresh
    ? [
        {
          key: 'remaining',
          label: 'Remaining',
          value: fmt(leads?.pending),
          sub: `contacts still to call · ${num(leads?.progressPct)}% done`,
        },
        /* The engine's run counters are a ROLLING 30-DAY window, not this
           run: it seeds them from the call log every fifteen minutes so a
           restart cannot reset the abandon rate and let the dialer over-dial.
           Every card that reads them says so, because "Attempted 1" under a
           dial log that says "nothing dialled yet" is otherwise a puzzle. */
        {
          key: 'attempted',
          label: 'Attempted',
          value: fmt(run?.dialed),
          /* "In flight" counts every call the board has up, an agent's own
             preview dial included; linesInUse counts only the engine's lines
             and read 0 while an agent was talking. */
          sub: `${fmt(activeCalls.length)} in flight now · 30 days`,
        },
        {
          key: 'connected',
          label: 'Connected',
          value: fmt(run?.bridged),
          /* The engine's own connectRate is answeredLive / dialed, and
             `dialed` counts every leg the phone network refused. Same
             subtraction as everywhere else on this page: the rate is over
             calls that got through, and the sub-line says which. */
          sub: `${liveConnect.pct === null ? 'no rate yet' : `${liveConnect.pct}%`} answered ${liveConnect.note} · 30 days`,
          tone: 'good' as const,
        },
        {
          key: 'noanswer',
          label: 'No answer',
          value: fmt(run?.noAnswer),
          sub: `${fmt(run?.busy)} busy · rang and nobody picked up`,
        },
        /* The tile the strip was missing. The engine's `failed` counter used
           to ride along in the sub-line above as "N failed", which reads as N
           leads that went wrong. It is the leftover bucket, and on this
           platform it is overwhelmingly the phone network refusing to carry
           the call - so it gets its own tile, its own words, and no claim
           beyond what the counter can support. */
        {
          key: 'notthrough',
          label: NEVER_GOT_THROUGH_LABEL,
          value: fmt(run?.failed),
          sub: NEVER_GOT_THROUGH_ONE_LINER,
          tone: num(run?.failed) > 0 ? ('warnv' as const) : undefined,
        },
        {
          key: 'machine',
          label: 'Machine',
          value: fmt(run?.machine),
          sub: 'answering machines · 30 days',
        },
        {
          key: 'skips',
          label: 'Skipped',
          value: fmt(run?.skipped),
          sub: `${fmt(leads?.dnc)} on the do-not-call list`,
          tone: num(run?.skipped) > 0 ? ('warnv' as const) : undefined,
        },
        {
          key: 'abandon',
          label: 'Abandon rate',
          value: paced ? `${abandonPct.toFixed(1)}%` : '—',
          sub: paced
            ? `cap ${targetAbandon}% · ${fmt(run?.abandoned)} abandoned`
            : String(campaign?.dialMethod).toUpperCase() === 'INBOUND'
              ? `${fmt(run?.abandoned)} hung up before an agent answered`
              : 'preview calls cannot abandon',
          tone: paced ? (abandonOver ? ('warnv' as const) : ('good' as const)) : undefined,
        },
        ...(String(campaign?.dialMethod).toUpperCase() === 'PREDICTIVE'
          ? [
              {
                key: 'ahead',
                label: 'Dialling ahead',
                value: run?.belowPredictiveFloor
                  ? 'paused'
                  : `${Number(run?.callsPerAgent || 1).toFixed(1)}×`,
                sub: run?.belowPredictiveFloor
                  ? 'too few agents active; one call per free agent'
                  : `${fmt(run?.soonFreeAgents)} about to be free · answers in ~${fmt(run?.avgAnswerSec)}s · ~${fmt(run?.avgHandleSec)}s per call`,
                tone: run?.belowPredictiveFloor ? ('warnv' as const) : undefined,
              },
            ]
          : []),
        {
          key: 'agents',
          label: 'Agents',
          value: `${fmt(live?.agents?.idle)}/${fmt(live?.agents?.total)}`,
          sub: `available · ${fmt(live?.agents?.onCall)} on call · ${fmt(live?.agents?.wrapUp)} wrapping up`,
          tone: num(live?.agents?.idle) === 0 && isRunning ? ('warnv' as const) : undefined,
        },
      ]
    : /* Not dialling this second. The same eight questions, answered from the
         leads and the call log instead of the engine, so the strip keeps its
         shape and nobody has to learn a second layout. */
      [
        {
          key: 'remaining',
          label: 'Remaining',
          value: fmt(leadRemaining),
          sub: `contacts still to call · ${pct(leadWorked, leadTotal)}% done`,
        },
        /* One reading: the tiles count LEADS, the same counts the contact
           list and the outcome bar draw, and the call-log figures sit in
           the sub-line as calls. Connected used to be a call count next to an
           Attempted lead count, so a completed campaign said "Attempted 3 /
           Connected 2" over a contact list of one lead (row #12, 9 Sep). */
        {
          key: 'attempted',
          label: 'Attempted',
          value: fmt(leadDialed),
          sub: `leads dialled · ${fmt(historyCalls)} calls placed in the run`,
        },
        {
          key: 'connected',
          label: 'Connected',
          /* The sub-line used to read "N calls, X% of placed". "Of placed"
             counted calls the phone network refused, which halved the figure
             for a reason that has nothing to do with the leads. It is now the
             share of calls that got through, and the sub-line says so. */
          value: fmt(leadAnswered),
          sub: `leads answered · ${fmt(historyAnswered)} calls, ${storedRate.pct === null ? 'no rate yet' : `${storedRate.pct}%`} ${storedRate.note}`,
          tone: 'good' as const,
        },
        {
          key: 'noanswer',
          label: 'No answer',
          value: fmt(leadNoAnswer),
          sub: `leads not reached · ${fmt(history?.totals?.noAnswer)} no-answer, ${fmt(history?.totals?.busy)} busy calls`,
        },
        {
          key: 'notthrough',
          label: NEVER_GOT_THROUGH_LABEL,
          value: fmt(neverThrough.count),
          sub: NEVER_GOT_THROUGH_ONE_LINER,
          tone: neverThrough.count > 0 ? ('warnv' as const) : undefined,
        },
        {
          key: 'machine',
          label: 'Machine',
          value: fmt(history?.totals?.machine),
          sub: 'answering machines',
        },
        {
          key: 'dnc',
          label: 'Do not call',
          value: fmt(states?.dnc ?? dnc),
          sub: 'leads the dialer will not ring',
          tone: num(states?.dnc ?? dnc) > 0 ? ('warnv' as const) : undefined,
        },
        {
          key: 'abandon',
          label: 'Abandon rate',
          value: paced ? `${num(history?.totals?.abandonRatePercent).toFixed(1)}%` : '—',
          sub: paced
            ? `cap ${targetAbandon}% · ${fmt(history?.totals?.abandoned)} abandoned`
            : 'preview calls cannot abandon',
          tone: paced
            ? num(history?.totals?.abandonRatePercent) > targetAbandon
              ? ('warnv' as const)
              : ('good' as const)
            : undefined,
        },
        {
          key: 'agents',
          label: 'Agents',
          value: String(members.length),
          sub: members.length ? 'assigned to this campaign' : 'unassigned',
        },
      ];


  /* Who stopped this campaign and why. HOURS was the only case with words on
     this page, so a wallet that ran dry and an administrator's pause both read
     as a bare grey "Paused" once the live board retired. The sentence,
     including what to do about it, comes from the server; see
     src/lib/campaign-pause-notice.ts. */
  const pauseNotice = useMemo(() => campaignPauseNotice(campaign), [campaign]);

  /* The window is the campaign's own days. Formatting the stored instants in
     the browser's zone printed "11 Sep - 11 Oct" for a 12 Sep - 12 Oct
     Asia/Kolkata campaign to anybody west of it. */
  const windowText = useMemo(() => {
    const start = storedDay(campaign?.startDate, campaign?.timezone);
    const end = storedDay(campaign?.endDate, campaign?.timezone);
    if (!start) return '';
    return `${dayWords(start)} – ${dayWords(end) || '—'}${campaign?.timezone ? ` (${campaign.timezone})` : ''}`;
  }, [campaign?.startDate, campaign?.endDate, campaign?.timezone]);

  /* "Progressive · Sales team · CLI +12135103420" - the dialler, where the
     answered call lands and what the person sees ringing. Each part is only
     printed when the campaign actually has it, so a half-built campaign says
     less rather than saying something untrue. */
  const headerSubLine = useMemo(() => {
    const parts: string[] = [];
    if (mode) parts.push(mode);
    if (campaign?.queue) parts.push(String(campaign.queue));
    const first = (Array.isArray(campaign?.callerId) ? campaign.callerId : [])[0];
    if (first) {
      const shown = String(first).startsWith('+') ? String(first) : `+${first}`;
      const more = (campaign?.callerId || []).length - 1;
      parts.push(`CLI ${shown}${more > 0 ? ` +${more} more` : ''}`);
    }
    return parts.join(' · ');
  }, [mode, campaign?.queue, campaign?.callerId]);

  /* A running campaign must be paused before it is edited, because the
     server rebuilds its lead assignments on save; a finished one keeps what
     it called. An inbound line is exempt - it is created already running and
     has no lead list. The sentence for each case is boardEditReason, below. */
  const editLocked = isCampaignLocked(campaign?.campaignStatus, campaign?.dialMethod);


  /* ── the prototype's board (scrBoard) ───────────────────────────────────
     Everything below is read from what this page already loads: the
     campaign record, the leads counted now, the call log for the run, and
     the dialler's live board while it holds the campaign. */
  const isInbound = String(campaign?.dialMethod).toUpperCase() === 'INBOUND';
  const isCompleted = String(campaign?.campaignStatus).toUpperCase() === 'COMPLETED';
  const cxState = campaignState(campaign?.campaignStatus, {
    leadsTotal: states ? num(states.totalCall) : null,
    isInbound,
  });
  const dialMode = dialModeOf(campaign?.dialMethod);
  const modeKnown = Boolean(DIAL_METHOD_LABEL[campaign?.dialMethod]);
  const { data: siteRows = [] } = useGetSite();
  const siteName = useMemo(
    () => (siteRows as any[]).find((site: any) => site?.uuid === campaign?.siteId)?.name || '',
    [siteRows, campaign?.siteId],
  );
  const days = campaignWindowDays(campaign);

  /* The tier AND the permission the page already checked. */
  const gate = (key: CampaignAbility, perm: string) =>
    access.why(key) || (campaignAccess?.[perm] ? '' : ROLE_REFUSED);
  const runGate = gate('run', 'pause');
  const runBlock =
    cxState === 'done'
      ? "A finished campaign can't restart. Make a new one to call again."
      : campaignRunBlock(cxState);
  const startReason = runGate || runBlock;
  const pauseReason = runGate;
  const startLabel = cxState === 'sched' ? 'Start now' : cxState === 'pause' ? 'Resume' : 'Start';
  /* Edit: the role, then the same lock the wizard has always obeyed (a
     running campaign is paused first; a finished one keeps what it ran with;
     an inbound line is exempt), in the prototype's words for the running case. */
  const boardEditReason =
    access.why('edit') ||
    (!campaignAccess?.edit
      ? ROLE_REFUSED
      : editLocked
        ? isCompleted
          ? 'This campaign has finished, so it keeps the settings it ran with. Create a new one to change them.'
          : 'Pause the campaign to change its leads or team.'
        : '');
  const openEdit = () =>
    boardEditReason ? handleAlert({ text: boardEditReason, type: 'warning' }) : setEditOpen(true);

  const [isStartOpen, setStartOpen] = useState(false);
  const [moveWho, setMoveWho] = useState<MovePerson | null>(null);
  /* The other campaigns, for the move dialog only - the same read the list
     page makes, shared by its key. */
  const { data: otherCampaigns = [] } = useQuery({
    queryKey: ['campaignListForKpis'],
    /* Also read for an inbound campaign: it names the campaign that holds
       this one's number (lib/campaign-inbound-route.ts). */
    enabled: Boolean(moveWho) || isInbound,
    queryFn: () =>
      campaignList({ page: 1, limit: 500, filters: [], sort: { key: 'createdAt', desc: true } }),
    select: (data: any) => (data?.data?.data?.result?.rows || []) as any[],
    refetchOnWindowFocus: false,
  });

  /* Does this inbound campaign's number send its calls here? The one rule
     the list and the start guard share (src/lib/campaign-inbound-route.ts),
     read from the same inventory and the same just-made change. */
  const inboundRoute = inboundRouteOf({
    campaign,
    inventory: inventoryRows as any[],
    inventoryKnown: inventoryRead && !inventoryFailed,
    inventoryComplete: (inventoryRows as any[]).length < 1000,
    campaigns: otherCampaigns as any[],
    routedOverride,
  });
  /* Start / Resume refused while its calls would not come here (owner,
     21 Oct 2026); the notice under the header says why, with the fix. */
  const routeStartBlock = isInbound && cxState !== 'run' ? inboundStartBlock(inboundRoute) : '';
  const startRefusal = startReason || routeStartBlock;

  /* ── watching a call ────────────────────────────────────────────────────
     Listen goes through the call manager (lib/monitoring-actions), the same
     request the Monitoring pages make: the supervisor's own phone rings and
     hears the call. Whisper and Join act on the AGENT's leg: the board names
     the agent's extension, and the call manager finds their side from it
     (MCM_MONITOR_RESTORE_V1, 19 Oct 2026) - so a whisper reaches the agent
     only, never the customer. */
  const canMonitor = access.can('monitor');
  /* The monitoring actions are read as one group (the switch the back
     office lists, `monitoring_features.action`) and Listen picked from it by
     name, as the monitoring pages do. */
  const monitoringActions: Record<string, unknown> = features?.plan_features?.monitoring_features?.action || {};
  const listenAllowed = Boolean(monitoringActions.listen);
  const listenReason = (call: any) =>
    !canMonitor
      ? access.why('monitor')
      : !listenAllowed
        ? 'Your role does not allow listening to calls.'
        : !call?.callUuid
          ? 'This call has no id to listen to yet.'
          : call?.status !== 'talking'
            ? 'You can listen once the agent is talking.'
            : '';
  const whisperAllowed = Boolean(monitoringActions.wishper ?? monitoringActions.whisper);
  const joinAllowed = Boolean(monitoringActions.barge);
  const speakReason = (call: any, allowed: boolean, what: string) =>
    listenReason(call) ||
    (!allowed
      ? `Your role does not allow you to ${what} on calls.`
      : !call?.agentExtension
        ? 'The live report does not say which agent is on this call yet.'
        : '');
  const startSpeaking = (call: any, code: '*86' | '*88') =>
    requestMonitorSession(
      socketEventsManager,
      code,
      call?.callUuid,
      (ok, error) =>
        handleAlert(
          ok
            ? {
                text:
                  code === '*86'
                    ? 'Your phone will ring — answer it to whisper. Only the agent hears you.'
                    : 'Your phone will ring — answer it to join. Everyone on the call hears you.',
                type: 'info',
              }
            : { text: error || 'Could not connect you to the call.', type: 'error' },
        ),
      { agentExtension: call?.agentExtension },
    );
  const startListen = (call: any) =>
    requestMonitorSession(socketEventsManager, '*87', call?.callUuid, (ok, error) =>
      handleAlert(
        ok
          ? { text: 'Your phone will ring — answer it to listen. Neither person can hear you.', type: 'info' }
          : { text: error || 'Could not start listening.', type: 'error' },
      ),
    );

  /* ── the team, with what each person is doing now ──────────────────── */
  const callForAgent = (agent: any) =>
    activeCalls.find(
      (call) =>
        (agent?.extension && String(call?.agentExtension || '') === String(agent.extension)) ||
        (agent?.name && call?.agentName && call.agentName === agent.name),
    ) || null;
  const presenceOf = (agent: any): { cls: string; text: string } | null => {
    if (!agent) return null;
    if (agent?.phase === 'not_joined') return { cls: 'p-off', text: 'Not joined — the dialler will not ring them' };
    const since = agent?.since ? ` · ${mmss(secondsSince(agent.since))}` : '';
    const withWhom =
      agent?.callContact || agent?.callPhone
        ? ` · with ${agent.callContact || normalizeCallNumber(agent.callPhone)}`
        : '';
    switch (agent?.duty) {
      case 'idle':
        return { cls: 'p-ok', text: 'Ready' };
      case 'on_call':
        return { cls: 'p-busy', text: `On a call${since}${withWhom}` };
      case 'wrap_up':
        return { cls: 'p-wrap', text: `Wrap-up${since}` };
      case 'break':
        return { cls: 'p-brk', text: `On break${since}` };
      case 'offline':
        return { cls: 'p-off', text: 'Off duty' };
      default:
        return { cls: 'p-off', text: agentDutyLabel(agent) };
    }
  };
  const teamRows = useMemo(() => {
    const used = new Set<any>();
    const rows = members.map((member: any) => {
      const key = String(member?.user_uuid || member?.uuid || member?.extension || '');
      const ext = String(member?.extension || '');
      const agent = liveIsFresh
        ? liveAgents.find(
            (a: any) =>
              (a?.userUuid && key && String(a.userUuid) === key) ||
              (ext && String(a?.extension || '') === ext),
          )
        : null;
      if (agent) used.add(agent);
      const name =
        member?.label ||
        `${member?.first_name || ''} ${member?.last_name || ''}`.trim() ||
        agent?.name ||
        (ext ? `Extension ${ext}` : 'Unknown');
      return { key, ext, name, role: member?.role || '', agent };
    });
    /* Somebody the dialler counts who is not on the saved team (a change
       not yet re-read) is still shown, from the board. */
    if (liveIsFresh) {
      liveAgents.forEach((a: any, index: number) => {
        if (used.has(a)) return;
        rows.push({
          key: String(a?.userUuid || a?.extension || `live-${index}`),
          ext: String(a?.extension || ''),
          name: a?.name || (a?.extension ? `Extension ${a.extension}` : 'Unknown'),
          role: '',
          agent: a,
        });
      });
    }
    return rows;
  }, [members, liveAgents, liveIsFresh]);

  /* ── the state, in a sentence ──────────────────────────────────────────── */
  const healthCard: { tone: string; icon: LucideIcon; title: string; text: string } = (() => {
    if (isInbound) {
      if (inboundRoute.receives === true)
        return {
          tone: 'ok',
          icon: CheckCircle2,
          title: cxState === 'run' ? 'Receiving calls' : 'Number routed here',
          text:
            cxState === 'run'
              ? `Calls to ${inboundNumber} go to this campaign's team.`
              : `Calls to ${inboundNumber} will go to this campaign's team once it is started.`,
        };
      if (inboundRoute.state === 'unknown')
        return {
          tone: 'muted',
          icon: Clock,
          title: "Couldn't check the number",
          text: `${inboundRoute.where} Start is not held back for this.`,
        };
      return {
        tone: 'warn',
        icon: AlertTriangle,
        title: cxState === 'run' ? 'Running · not receiving calls' : 'Number not routed here',
        text:
          cxState === 'run'
            ? `${inboundRoute.where} Nobody on its team is getting calls.`
            : !routeStartBlock
              ? inboundRoute.where
              : inboundRoute.canFix
                ? `${inboundRoute.where} It can't be started until its calls come here: send them to this team, then start.`
                : `${inboundRoute.reason} Until then it can't be started.`,
      };
    }
    if (cxState === 'run') {
      if (liveIsFresh && health) {
        const tone =
          health.tone === 'good' ? 'ok' : health.tone === 'crit' ? 'bad' : health.tone === 'warn' ? 'warn' : 'muted';
        const text = [
          live?.health?.reason,
          live?.window && !live.window.open ? live.window.reason : '',
          Array.isArray(live?.notes) ? live.notes.join(' ') : '',
        ]
          .filter(Boolean)
          .join(' ');
        return {
          tone,
          icon: health.tone === 'good' ? CheckCircle2 : AlertTriangle,
          title: health.label,
          text: text || (health.tone === 'good' ? 'Calls are being placed for the agents who are free.' : ''),
        };
      }
      return {
        tone: 'muted',
        icon: Activity,
        title: 'Running',
        text: 'No live report from the dialler yet. It shows here as soon as the dialler reports.',
      };
    }
    if (cxState === 'pause') {
      if (pauseNotice)
        return {
          tone: pauseNotice.tone === 'crit' ? 'bad' : pauseNotice.tone === 'warn' ? 'warn' : 'muted',
          icon: Clock,
          title: pauseNotice.title,
          text: pauseNotice.text,
        };
      return { tone: 'muted', icon: Pause, title: 'Paused', text: 'No new calls are placed until someone resumes it.' };
    }
    if (cxState === 'block')
      return { tone: 'bad', icon: AlertTriangle, title: 'Not ready', text: runBlock };
    if (cxState === 'done')
      return {
        tone: 'muted',
        icon: CheckCircle2,
        title: 'Completed',
        text: "A finished campaign can't restart. Everything it called stays on the tabs below.",
      };
    if (cxState === 'draft')
      return { tone: 'muted', icon: Clock, title: 'Draft', text: runBlock };
    if (days.afterEnd)
      return {
        tone: 'warn',
        icon: CalendarClock,
        title: 'Past its end date',
        text: 'Reschedule it from the Campaigns list, or edit its dates, to run it again.',
      };
    return {
      tone: 'info',
      icon: CalendarClock,
      title: days.beforeStart ? 'Scheduled' : 'Ready to start',
      text: days.beforeStart
        ? `Its run begins ${dayWords(days.startDay)}. Nothing is dialled until it starts.`
        : 'Nothing is dialled until someone presses Start.',
    };
  })();
  const HealthIcon = healthCard.icon;

  /* ── the four figures ──────────────────────────────────────────────────── */
  const leftNow = liveIsFresh && leads?.pending != null ? num(leads.pending) : leadRemaining;
  const storedAbandonPct = num(history?.totals?.abandonRatePercent);
  const BOARD_KPIS: KpiItem[] = [
    isInbound
      ? { label: 'Leads left', value: 'No list', compact: true, sub: 'inbound — customers call in' }
      : { label: 'Leads left', value: fmt(leftNow), sub: `${fmt(leadTotal)} in the list` },
    {
      label: 'Calls',
      value: isHistoryLoading && !history ? 'Counting…' : fmt(historyCalls),
      compact: isHistoryLoading && !history,
      sub: 'placed in this run',
    },
    {
      label: 'Reached',
      value: fmt(historyAnswered),
      sub: historyCalls ? `${Math.round((historyAnswered / historyCalls) * 100)}% of calls` : 'no calls yet',
    },
    paced
      ? {
          label: 'Abandoned',
          value: `${storedAbandonPct.toFixed(1)}%`,
          tone: storedAbandonPct > targetAbandon ? 'warn' : undefined,
          sub: `limit ${targetAbandon}% · of answered calls`,
        }
      : isInbound
        ? {
            label: 'Abandoned',
            value: fmt(history?.totals?.abandoned),
            sub: 'hung up before an agent answered',
          }
        : { label: 'Abandoned', value: 'None', compact: true, sub: "preview calls can't abandon" },
  ];

  /* ── how it runs, in words ─────────────────────────────────────────────── */
  const dialerAmd =
    dialer?.answering_detection_machine?.enabled || dialer?.answering_detection_machine?.enable;
  const retryWords = dialer?.default_retry_period
    ? ` · retry after ${dialer.default_retry_period} ${
        RETRY_UNIT_WORDS[
          String(dialer?.default_retry_period_type?.value || dialer?.default_retry_period_type || '').toLowerCase()
        ] || ''
      }`.trimEnd()
    : '';
  const endWords = dayWords(storedDay(campaign?.endDate, campaign?.timezone));
  const HOW_IT_RUNS: Array<[string, string]> = [
    [
      'Contact list',
      isInbound
        ? 'Inbound — no list'
        : leadListNames.length
          ? leadListNames.join(', ')
          : Array.isArray(campaign?.groupId) && campaign.groupId.length
            ? `${campaign.groupId.length} list${campaign.groupId.length === 1 ? '' : 's'}`
            : 'No contact list',
    ],
    ['Calling hours', hoursWords(campaign)],
    ['Runs', windowText || 'No dates set'],
    [
      'Attempts',
      num(dialer?.max_attempt_per_record)
        ? `Up to ${num(dialer.max_attempt_per_record)} per person${retryWords}`
        : 'Not set',
    ],
    [
      'Do-not-call',
      isInbound
        ? 'Not used — nothing is dialled out'
        : leadDnc
          ? `${fmt(leadDnc)} of its leads are on it and are never dialled`
          : 'None of its leads are on it',
    ],
    [
      'Answering machines',
      isInbound
        ? 'Not used — nothing is dialled out'
        : !paced
          ? 'The agent hears it and decides'
          : dialerAmd
            ? 'Screened out before an agent hears them'
            : 'Agents hear them and hang up',
    ],
    [
      'Finishes',
      isInbound
        ? 'While its number sends calls to it'
        : endWords
          ? `When no leads are left to call, or after ${endWords}`
          : 'When no leads are left to call',
    ],
    ['Built by', String(campaign?.createdByName || '').trim() || 'Not recorded'],
  ];

  const isPreviewCampaign =
    String(campaign?.campaignType || campaign?.dialMethod || '').toUpperCase() === 'PREVIEW';
  /* The tabs the record page has always had, under the overview. Preview
     campaigns keep their preview-time panel as a tab of its own. */
  const TABS: Array<[TabId, string, LucideIcon, number | null]> = [
    ['activity', 'Activity', Activity, activeCalls.length || null],
    ['contacts', 'Contacts', Users, states ? num(states.totalCall) : null],
    ['attempts', 'Attempts', Phone, null],
    ['settings', 'Settings', Settings, null],
    ['history', 'History', BookOpen, null],
    ...(isPreviewCampaign ? ([['preview', 'Preview', Eye, null]] as Array<[TabId, string, LucideIcon, number | null]>) : []),
  ];

  /* Agents work a campaign from My campaigns; they never open its board. */
  if (access.isAgent) {
    return (
      <div className="cx cx-page">
        <Denied
          title="This page is for supervisors and campaign managers"
          text="You don't need to open a campaign to work it. Stay on duty in My campaigns and its calls come to you."
        />
      </div>
    );
  }

  return (
    <div className="mcm-page cmp mcm-campaign-record">
      <McmIconSprite />
      <div className="page">
        <div className="cx cx-cb">
          <BackLink to="/campaign/all-campaigns" label="All campaigns" />
          <div className="cx-cb-head">
            <div className="cx-cb-title">
              <p className="cx-eyebrow">
                {[modeKnown ? dialMode : 'Mode not set', campaign?.queue || 'No team queue', siteName || 'No site'].join(' · ')}
              </p>
              <h1>{(campaign?.name ? String(campaign.name).charAt(0).toUpperCase() + String(campaign.name).slice(1) : '') || (isLoadingDetail ? 'Loading…' : 'Campaign')}</h1>
            </div>
            <StatePill state={cxState} />
            <div className="cx-cb-acts">
              {cxState === 'run' ? (
                <Btn
                  icon={Pause}
                  reason={pauseReason}
                  disabled={isTogglingStatus}
                  onClick={() =>
                    mutateStatus({ campaignId: resolvedCampaignId, campaignStatus: 'PAUSE' })
                  }
                >
                  {isTogglingStatus ? 'Working…' : 'Pause'}
                </Btn>
              ) : (
                <Btn
                  icon={Play}
                  tone="good"
                  reason={startRefusal}
                  disabled={isTogglingStatus}
                  onClick={() => setStartOpen(true)}
                >
                  {isTogglingStatus ? 'Working…' : startLabel}
                </Btn>
              )}
              <Btn icon={Pencil} reason={boardEditReason} onClick={openEdit}>
                Edit
              </Btn>
              {/* Stop ends the campaign for good (the server's COMPLETED) and
                  always asks first. Not offered once it has finished. */}
              {!isInbound && !isCompleted ? (
                <Btn
                  icon={Square}
                  reason={runGate}
                  disabled={isTogglingStatus}
                  title="End this campaign. It keeps what it has called and cannot be started again."
                  onClick={() => setStopOpen(true)}
                >
                  Stop
                </Btn>
              ) : null}
              {/* Reset results: every lead back to the start, figures from zero;
                  call logs and recordings stay. Only while it is not running. */}
              {mayRescue && !isRunning && !isInbound ? (
                <Btn
                  icon={RotateCcw}
                  reason={access.why('leadReset')}
                  disabled={isResetting || !resolvedCampaignId}
                  title="Re-arm every lead and clear the figures. Call logs are kept."
                  onClick={() => {
                    if (!resolvedCampaignId) return;
                    if (
                      !window.confirm(
                        'Reset this campaign\'s results?\n\nEvery lead goes back to "not called yet" and the figures start from zero. Call logs and recordings are kept.',
                      )
                    )
                      return;
                    mutateReset({ campaignId: resolvedCampaignId });
                  }}
                >
                  {isResetting ? 'Resetting…' : 'Reset results'}
                </Btn>
              ) : null}
              <button
                type="button"
                className="cx-ib"
                title="Recount the figures"
                aria-label="Refresh"
                disabled={isRefreshing || !resolvedCampaignId}
                onClick={() =>
                  resolvedCampaignId && refreshAnalytics({ campaignId: resolvedCampaignId })
                }
              >
                <RefreshCw aria-hidden="true" className={isRefreshing ? 'cx-cb-spin' : undefined} />
              </button>
            </div>
          </div>
          {/* What time it is and how fresh the figures are, in the one zone
              every time on this page is written in. */}
          <p className="cx-cb-asof" title={clockLabel}>
            Now <b className="cx-num">{clockText(now, clockZone)}</b> {clockShort} ·{' '}
            {liveIsFresh
              ? asOfText(liveReceivedAt, now, clockZone, 'live board')
              : asOfText(historyReadAt, now, clockZone, 'call log read')}
            {headerSubLine ? ` · ${headerSubLine}` : ''}
          </p>

          <div className={`cx-health-card ${healthCard.tone}`}>
            <HealthIcon className="cx-i" aria-hidden="true" />
            <div style={{ minWidth: 0 }}>
              <b>{healthCard.title}</b>
              {healthCard.text ? <span>{healthCard.text}</span> : null}
            </div>
            {isInbound && inboundDidRow && campaign?.queue_uuid && (routedHere || inboundRoute.canFix) ? (
              <Btn small className="cx-cb-hact" disabled={isRouting} onClick={toggleInboundRouting}>
                {isRouting ? 'Working…' : routedHere ? 'Put the number back' : 'Send its calls to this team'}
              </Btn>
            ) : null}
          </div>

          <Kpis items={BOARD_KPIS} cols={4} />

          <div className="cx-grid2">
            <Card
              title="Team on this campaign"
              icon={Users}
              right={
                liveIsFresh
                  ? `${teamRows.length} ${teamRows.length === 1 ? 'person' : 'people'} · ${fmt(live?.agents?.idle)} ready · ${fmt(live?.agents?.onCall)} on a call`
                  : `${teamRows.length} ${teamRows.length === 1 ? 'person' : 'people'} · live state shows while it runs`
              }
              foot="Add or remove people with Edit. They are not told automatically yet."
            >
              {teamRows.length ? (
                <div className="cx-list cx-cb-team">
                  {teamRows.map((person) => {
                    const presence = presenceOf(person.agent);
                    const call = person.agent?.duty === 'on_call' ? callForAgent(person.agent) : null;
                    return (
                      <div className="cx-row" key={person.key || person.name}>
                        <div className="cx-av">
                          {initials(person.name)}
                          {presence ? <i className={presence.cls} /> : null}
                        </div>
                        <div className="t">
                          <b>{person.name}</b>
                          <span>
                            {presence
                              ? presence.text
                              : [person.role ? capitalizeFirstLetter(person.role) : '', person.ext ? `ext ${person.ext}` : '']
                                  .filter(Boolean)
                                  .join(' · ') || 'On the team'}
                          </span>
                        </div>
                        <div className="r">
                          {call && canMonitor ? (
                            <>
                              <IconAction
                                icon={Ear}
                                label="Listen"
                                reason={listenReason(call)}
                                onClick={() => startListen(call)}
                              />
                              <IconAction
                                icon={MessageCircle}
                                label="Whisper"
                                reason={speakReason(call, whisperAllowed, 'whisper')}
                                onClick={() => startSpeaking(call, '*86')}
                              />
                            </>
                          ) : null}
                          {/* A wrap-up holding an agent may be ended by a supervisor
                              with the take-over permission; the log records it. */}
                          {mayRescue && person.agent?.duty === 'wrap_up' && person.agent?.extension ? (
                            <IconAction
                              icon={X}
                              label="End wrap-up"
                              reason={isForcingWrap ? 'Ending a wrap-up…' : ''}
                              onClick={() => {
                                if (!resolvedCampaignId) return;
                                if (!window.confirm(`End the wrap-up for ${person.name}?`)) return;
                                mutateForceWrap({
                                  campaignId: resolvedCampaignId,
                                  extension: String(person.agent.extension),
                                });
                              }}
                            />
                          ) : null}
                          <IconAction
                            icon={Move}
                            label={`Move ${person.name} to another campaign`}
                            reason={access.why('move')}
                            onClick={() =>
                              setMoveWho({
                                key: person.key,
                                ext: person.ext,
                                name: person.name,
                                stateText: presence?.text || '',
                                onCall: person.agent?.duty === 'on_call',
                              })
                            }
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <Empty icon={Users} title="Nobody on this campaign yet" text="Add people with Edit before it can dial." />
              )}
            </Card>

            <Card title="How it runs" icon={Settings} right={access.can('edit') ? undefined : 'View only'}>
              {HOW_IT_RUNS.map(([k, v]) => (
                <KV key={k} k={k} v={v} />
              ))}
            </Card>
          </div>

          {cxState === 'run' && canMonitor ? (
            <Card
              className="cx-gap"
              title="Live calls"
              icon={Phone}
              right="Listen without being on the team"
            >
              {activeCalls.length ? (
                <div className="cx-list">
                  {activeCalls.map((call) => (
                    <div className="cx-row" key={call.key}>
                      <div className="cx-av">{initials(call.agentName || call.contactName || '')}</div>
                      <div className="t">
                        <b>
                          {call.agentName || (call.agentExtension ? `Extension ${call.agentExtension}` : 'No agent yet')}{' '}
                          → {call.contactName || normalizeCallNumber(call.phone) || 'Unknown'}
                        </b>
                        <span>
                          {[
                            normalizeCallNumber(call.phone),
                            mmss(secondsSince(call.status === 'talking' ? call.bridgedAt : call.dialedAt)),
                            CALL_STATUS_LABEL[call.status] || call.status,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                      <div className="r cx-cb-callacts">
                        <Btn small icon={Ear} reason={listenReason(call)} onClick={() => startListen(call)}>
                          Listen
                        </Btn>
                        <Btn
                          small
                          icon={MessageCircle}
                          reason={speakReason(call, whisperAllowed, 'whisper')}
                          onClick={() => startSpeaking(call, '*86')}
                        >
                          Whisper
                        </Btn>
                        <Btn
                          small
                          icon={Users}
                          reason={speakReason(call, joinAllowed, 'join')}
                          onClick={() => startSpeaking(call, '*88')}
                        >
                          Join
                        </Btn>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty
                  icon={Phone}
                  title={liveIsFresh ? 'No calls up right now' : 'No live report yet'}
                  text={
                    liveIsFresh
                      ? live?.health?.reason || 'The next call appears here the moment it is placed.'
                      : 'Calls appear here once the dialler reports.'
                  }
                />
              )}
            </Card>
          ) : null}

          <div className="cx-cb-tabs" role="tablist" aria-label="Campaign record">
            {TABS.map(([id, label, TabIcon, count]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                aria-pressed={tab === id}
                onClick={() => setTab(id)}
              >
                <TabIcon aria-hidden="true" />
                {label}
                {count ? <span className="n">{fmt(count)}</span> : null}
              </button>
            ))}
          </div>
        </div>

        {/* ── activity: what the dialler is doing, and what it has done ─── */}
        {tab === 'activity' && (
          <>
            <div className="kpis">
              {KPI_CARDS.map((kpi) => (
                <div className="kpi" key={kpi.key}>
                  <div className="k">{kpi.label}</div>
                  <div className={`v num${kpi.tone ? ` ${kpi.tone}` : ''}`}>{kpi.value}</div>
                  <div className="d">{kpi.sub}</div>
                </div>
              ))}
            </div>
            {!liveIsFresh ? (
              /* No engine board. That is the normal state for a campaign that
                 is not dialling this second, and it used to leave this tab
                 with a single grey box on it. The campaign's own record is
                 still here: what its leads did, and every call it placed. */
              <>
                <div className="grid2">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <CampaignWindowSummary
                      history={history}
                      isLoading={isHistoryLoading}
                      cap={targetAbandon}
                      readAt={historyReadAt}
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <CampaignContactBreakdown states={states} />
                    {/* The contact list and the call list are tabs of their
                        own now, so this does not carry a second, thinner copy
                        of either. */}
                    <div className="panel-card">
                      <div className="pc-head">
                        <h3>Where to look next</h3>
                      </div>
                      <div className="pc-body tight">
                        <div className="kv">
                          <span className="k">Who is on the list and where each one got to</span>
                          <span className="v">
                            <button
                              type="button"
                              className="btn ghost sm"
                              onClick={() => setTab('contacts')}
                            >
                              <Ic n="users" size={13} />
                              Contacts
                            </button>
                          </span>
                        </div>
                        <div className="kv">
                          <span className="k">Every call this campaign placed</span>
                          <span className="v">
                            <button
                              type="button"
                              className="btn ghost sm"
                              onClick={() => setTab('attempts')}
                            >
                              <Ic n="phone" size={13} />
                              Attempts
                            </button>
                          </span>
                        </div>
                        <div className="kv">
                          <span className="k">What has happened to the campaign itself</span>
                          <span className="v">
                            <button
                              type="button"
                              className="btn ghost sm"
                              onClick={() => setTab('history')}
                            >
                              <Ic n="book" size={13} />
                              History
                            </button>
                          </span>
                        </div>
                      </div>
                      <div className="pc-foot">
                        Nothing is dialling this second, so there is no live board. Everything the
                        campaign has done is still recorded and is on the tabs above.
                      </div>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="panel-card" style={{ marginBottom: 14 }}>
                  <div className="pc-head">
                    <h3>Live dial log</h3>
                    <span className="src live pc-right">
                      <Ic n="spark" size={10} />
                      {asOfText(liveReceivedAt, now, clockZone, 'live')}
                    </span>
                  </div>
                  {logRows.length ? (
                    <div className="tbl-wrap" style={{ maxHeight: 340, overflowY: 'auto' }}>
                      <table>
                        <thead>
                          <tr>
                            <th style={{ width: 80 }}>Time</th>
                            <th>Contact</th>
                            <th style={{ width: 160 }}>Number</th>
                            <th style={{ width: 130 }}>Outcome</th>
                            <th>Detail</th>
                          </tr>
                        </thead>
                        <tbody>
                          {logRows.map((row) => (
                            <tr key={row.key}>
                              <td className="num">{dialLog.length ? clockText(row.ts, clockZone) : 'now'}</td>
                              <td>
                                <strong>{row.contactName || 'Unknown'}</strong>
                              </td>
                              <td className="num">
                                {/* The switch logs the number as it left for the
                                    carrier - routing prefix and all - so it is
                                    undone before anyone reads it. */}
                                {normalizeCallNumber(row.phone) || '—'}
                              </td>
                              <td>
                                <span className={`tag ${row.tone}`}>{row.label}</span>
                                {/* A row still in progress ticks, so "live"
                                    is obviously live rather than a state that
                                    might have been abandoned minutes ago. */}
                                {row.elapsedSec !== null ? (
                                  <span
                                    className="num"
                                    style={{ marginLeft: 6, color: 'var(--ink-3)' }}
                                  >
                                    {mmss(row.elapsedSec)}
                                  </span>
                                ) : null}
                              </td>
                              <td style={{ color: 'var(--ink-3)' }}>{row.detail}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="empty">
                      <Ic n="phone" />
                      <b>Nothing dialled yet this run</b>
                      <p>
                        {paced
                          ? 'Every call the dialer places appears here as it is placed: who, which number, how it ended.'
                          : 'Calls agents place from their own screens appear here as the switch reports them.'}
                      </p>
                    </div>
                  )}
                  {!dialLog.length && quietRows.length ? (
                    <div className="pc-foot">
                      No call has been placed this run. These rows say why: each held or skipped
                      contact, then what the campaign is waiting for.
                    </div>
                  ) : !paced ? (
                    <div className="pc-foot">
                      This campaign is dialled by its agents, so every row here comes from what the
                      switch reports about their calls.
                    </div>
                  ) : null}
                </div>
                <div className="grid2">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div className="panel-card">
                      <div className="pc-head">
                        <h3>Calls in flight</h3>
                        <span className="src live pc-right">
                          <Ic n="spark" size={10} />
                          {asOfText(liveReceivedAt, now, clockZone, 'live')}
                        </span>
                      </div>
                      {activeCalls.length ? (
                        <div className="tbl-wrap">
                          <table>
                            <thead>
                              <tr>
                                <th>Contact</th>
                                <th style={{ width: 200 }}>State</th>
                                <th style={{ width: 150 }}>Agent</th>
                                <th style={{ width: 70 }}>For</th>
                              </tr>
                            </thead>
                            <tbody>
                              {activeCalls.map((call) => (
                                <tr key={call.key}>
                                  <td>
                                    <strong>{call.contactName || 'Unknown'}</strong>
                                    <div
                                      className="num"
                                      style={{ color: 'var(--ink-3)', fontSize: 11.5 }}
                                    >
                                      {normalizeCallNumber(call.phone)}
                                      {call.origin === 'agent' ? ' · agent dialled' : ''}
                                    </div>
                                  </td>
                                  <td>
                                    <span
                                      className={`tag ${call.status === 'talking' ? 'pos' : call.status === 'answered' ? 'warn' : 'neu'}`}
                                    >
                                      {call.status === 'talking' || call.status === 'ringing' ? (
                                        <span className="dot green" />
                                      ) : null}
                                      {CALL_STATUS_LABEL[call.status] || call.status}
                                    </span>
                                  </td>
                                  <td>
                                    {call.agentName || call.agentExtension || (
                                      <span style={{ color: 'var(--ink-4)' }}>—</span>
                                    )}
                                  </td>
                                  <td className="num">
                                    {mmss(
                                      secondsSince(
                                        call.status === 'talking' ? call.bridgedAt : call.dialedAt,
                                      ),
                                    )}
                                  </td>
                                  <td>
                                    {/* A call the board has shown in flight for too long is
                                        holding a lead and an agent. A supervisor with the
                                        take-over permission may end it from here; the switch
                                        books the outcome and the log names who did it. */}
                                    {mayRescue && (call.callUuid || call.sipCallId) ? (
                                      <button
                                        type="button"
                                        className="btn ghost sm"
                                        title="End this call now (supervisor). The lead is released and the action is logged."
                                        onClick={() => {
                                          if (!socketEventsManager) return;
                                          if (!window.confirm(`End the call with ${call.contactName || call.phone}?`)) return;
                                          socketEventsManager.emit('call-hangup', {
                                            data: { uuid: call.callUuid || undefined, sipCallId: call.sipCallId || undefined, rescue: true },
                                          });
                                          handleAlert({ text: 'Ending the call…', type: 'info' });
                                        }}
                                      >
                                        <Ic n="x" size={12} />
                                        End call
                                      </button>
                                    ) : null}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="empty">
                          <Ic n="phone" />
                          <b>No calls up right now</b>
                          <p>
                            {live?.health?.reason ||
                              'The next call appears here the moment it is placed.'}
                          </p>
                        </div>
                      )}
                      {recentEnded.length ? (
                        <div className="pc-foot">
                          Just finished:{' '}
                          {recentEnded.slice(-4).map((call) => {
                            /* OUTCOME_LABEL says "Failed" for the engine's
                               leftover bucket. The chip has the call's own
                               hangup cause, so it can say the network refused
                               it instead of implying the lead did something. */
                            const failedWords =
                              String(call.outcome).toUpperCase() === 'FAILED'
                                ? REACH_WORDS[
                                    reachOf({ status: call.hangupCause, billsec: call.talkSec })
                                  ]
                                : null;
                            return (
                              <span
                                className="tag neu"
                                key={call.key}
                                title={failedWords?.explain || ''}
                              >
                                {call.contactName || normalizeCallNumber(call.phone)} ·{' '}
                                {failedWords?.short || OUTCOME_LABEL[call.outcome] || call.outcome}
                                {call.talkSec ? ` ${mmss(call.talkSec)}` : ''}
                              </span>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>

                    <div className="panel-card">
                      <div className="pc-head">
                        <h3>Dialling activity</h3>
                        <span className="src pc-right">
                          last 30 days · engine up since{' '}
                          {clockText(live?.startedAt || now, clockZone)}
                        </span>
                      </div>
                      <div className="pc-body tight">
                        <div className="kv">
                          <span className="k">Dialled</span>
                          <span className="v num">{fmt(run?.dialed)}</span>
                        </div>
                        <div className="kv">
                          <span className="k">Answered</span>
                          <span className="v num">{fmt(run?.answeredLive)}</span>
                        </div>
                        <div className="kv">
                          <span className="k">Reached an agent</span>
                          <span className="v num">{fmt(run?.bridged)}</span>
                        </div>
                        <div className="kv">
                          <span className="k">Abandoned before an agent</span>
                          <span className={`v num${num(run?.abandoned) ? ' warnv' : ''}`}>
                            {fmt(run?.abandoned)}
                          </span>
                        </div>
                        <div className="kv">
                          <span className="k">
                            Waited over {num(dialer?.compliance_abandon_seconds ?? 2)}s for an agent
                          </span>
                          <span className="v num">{fmt(run?.complianceAbandoned)}</span>
                        </div>
                        {agentWaitNote({
                          dialMethod: campaign?.dialMethod,
                          complianceSeconds: dialer?.compliance_abandon_seconds ?? 2,
                          ringSeconds: dialer?.ringing_agent_time,
                        }) ? (
                          <div className="pc-foot" style={{ paddingTop: 4 }}>
                            {agentWaitNote({
                              dialMethod: campaign?.dialMethod,
                              complianceSeconds: dialer?.compliance_abandon_seconds ?? 2,
                              ringSeconds: dialer?.ringing_agent_time,
                            })}
                          </div>
                        ) : null}
                        <div className="kv">
                          <span className="k">No answer</span>
                          <span className="v num">{fmt(run?.noAnswer)}</span>
                        </div>
                        <div className="kv">
                          <span className="k">Busy</span>
                          <span className="v num">{fmt(run?.busy)}</span>
                        </div>
                        <div className="kv">
                          {/* Was "Failed". It is not the leads failing: it is
                              the engine's leftover bucket, and on this platform
                              it is overwhelmingly the phone network refusing to
                              carry the call before anybody's phone rang. */}
                          <span className="k">{NEVER_GOT_THROUGH_LABEL}</span>
                          <span className={`v num${num(run?.failed) ? ' warnv' : ''}`}>
                            {fmt(run?.failed)}
                          </span>
                        </div>
                      </div>
                      <div className="pc-foot" style={{ display: 'block', lineHeight: 1.5 }}>
                        Counted over the last 30 days from the campaign call log, re-read every
                        fifteen minutes — which is what keeps the abandon rate honest across a
                        restart. Skipped and the compliance count are from the engine itself and
                        cover the period since that last read.
                        <br />
                        <strong>{NEVER_GOT_THROUGH_LABEL}</strong> is every call the engine could
                        place in none of the rows above. Nearly all of them are the phone network
                        refusing the call before it could ring — not the leads, and not anything
                        the campaign settings can change. The call log does not yet separate them,
                        so the figure is not broken down further here.
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div className="panel-card">
                      <div className="pc-head">
                        <h3>Contact list</h3>
                        <span className="tag neu num">{num(leads?.progressPct)}% done</span>
                      </div>
                      <div className="pc-body">
                        <div className="bar" style={{ marginBottom: 10 }}>
                          <i style={{ width: `${num(leads?.progressPct)}%` }} />
                        </div>
                        <BreakdownRow
                          label="Due now"
                          value={num(leads?.due)}
                          total={num(leads?.total)}
                          colour="var(--live)"
                        />
                        <BreakdownRow
                          label="Being dialled"
                          value={num(leads?.inProgress)}
                          total={num(leads?.total)}
                          colour="var(--warn)"
                        />
                        <BreakdownRow
                          label="Retry later"
                          value={num(leads?.future)}
                          total={num(leads?.total)}
                          colour="var(--surface-3)"
                        />
                        <BreakdownRow
                          label="Callbacks due"
                          value={num(leads?.callbacks)}
                          total={num(leads?.total)}
                          colour="var(--accent)"
                        />
                        <BreakdownRow
                          label="Completed"
                          value={num(leads?.completed)}
                          total={num(leads?.total)}
                          colour="var(--ink-4)"
                        />
                        <BreakdownRow
                          label="Attempts used up"
                          value={num(leads?.exhausted)}
                          total={num(leads?.total)}
                          colour="var(--crit)"
                        />
                        <BreakdownRow
                          label="Do not call"
                          value={num(leads?.dnc)}
                          total={num(leads?.total)}
                          colour="var(--crit)"
                        />
                      </div>
                    </div>

                    <div className="panel-card">
                      <div className="pc-head">
                        <h3>What just happened</h3>
                      </div>
                      <div className="pc-body tight" style={{ maxHeight: 320, overflowY: 'auto' }}>
                        {events.length ? (
                          events.map((event, index) => (
                            <div className="kv" key={`${event.ts}-${index}`}>
                              <span className="k num" style={{ minWidth: 70 }}>
                                {clockText(event.ts, clockZone)}
                              </span>
                              <span
                                className="v"
                                style={{
                                  fontWeight: event.kind === 'abandon' ? 800 : 600,
                                  color: event.kind === 'abandon' ? 'var(--crit)' : undefined,
                                }}
                              >
                                {event.text}
                              </span>
                            </div>
                          ))
                        ) : (
                          <div className="src">Nothing yet.</div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}
            {/* How the team's calls went - the agents' own table moved into
                the Team card above, with its live state and End wrap-up. */}
            <div style={{ marginTop: 14 }}>
              <CampaignAgentPerformance
                members={members}
                from={reportRange.from}
                to={reportRange.to}
                timezone={timezone}
              />
            </div>
          </>
        )}

        {/* ── contacts ─────────────────────────────────────────────── */}
        {tab === 'contacts' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <ContactsTab
              campaignId={resolvedCampaignId}
              campaignName={campaign?.name || ''}
              maxAttemptsPerRecord={num(dialer?.max_attempt_per_record)}
              leadGroupCount={Array.isArray(campaign?.groupId) ? campaign.groupId.length : 0}
              states={states}
              isRunning={isRunning}
            />

            <div className="grid2">
              <div className="panel-card">
                <div className="pc-head">
                  <h3>Contact outcomes</h3>
                  <span className="src pc-right">
                    {isRefreshing ? 'refreshing…' : 'updates after every call'}
                  </span>
                </div>
                <div
                  className="pc-body"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 14,
                  }}
                >
                  {leadTotal ? (
                    <>
                      <OutcomeDonut analytics={outcomeAnalytics} />
                      <div style={{ textAlign: 'center' }}>
                        <div className="num" style={{ fontSize: 15, fontWeight: 800 }}>
                          {fmt(leadDialed)}{' '}
                          <span style={{ color: 'var(--ink-4)', fontWeight: 600 }}>
                            of {fmt(leadTotal)}
                          </span>
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-3)', fontWeight: 600 }}>
                          {fmt(leadRemaining)} contacts still callable
                        </div>
                      </div>
                      <div style={{ width: '100%' }}>
                        <BreakdownRow
                          label="Answered"
                          value={leadAnswered}
                          total={leadTotal}
                          colour="var(--live)"
                        />
                        <BreakdownRow
                          label="No answer"
                          value={leadNoAnswer}
                          total={leadTotal}
                          colour="var(--warn)"
                        />
                        <BreakdownRow
                          label="DNC / blocked"
                          value={leadDnc}
                          total={leadTotal}
                          colour="var(--crit)"
                        />
                        <BreakdownRow
                          label="Pending"
                          value={leadRemaining}
                          total={leadTotal}
                          colour="var(--surface-3)"
                        />
                      </div>
                    </>
                  ) : (
                    <div className="empty">
                      <Ic n="mega" />
                      <b>Nothing dialled yet</b>
                      <p>
                        This campaign has no contact outcomes to show. Once it starts dialling, the
                        breakdown appears here.
                      </p>
                    </div>
                  )}
                </div>
                <div className="pc-foot">
                  <OutcomeLegend />
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <CampaignContactBreakdown states={states} />
                <CampaignDispositionMix campaignId={resolvedCampaignId} names={dispositionNames} />
              </div>
            </div>
          </div>
        )}

        {/* Preview campaigns only: how agents spent their preview and
            wrap-up time. */}
        {tab === 'preview' && isPreviewCampaign ? (
          <CampaignPreviewTab campaignId={resolvedCampaignId} />
        ) : null}

        {/* ── attempts ─────────────────────────────────────────────── */}
        {tab === 'attempts' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <AttemptsTab
              campaignId={resolvedCampaignId}
              campaignName={campaign?.name || ''}
              queueName={campaign?.queue || ''}
              maxAttemptsPerRecord={num(dialer?.max_attempt_per_record)}
              history={history}
              isRunning={isRunning}
            />
            {/* Calls per outgoing number, from the same call log the attempts
                above come from: the regulator's question about one number. */}
            <CampaignNumberTable history={history} />
          </div>
        )}

        {/* ── settings ─────────────────────────────────────────────── */}
        {tab === 'settings' && (
          <SettingsTab
            campaign={campaign}
            campaignId={resolvedCampaignId}
            inventoryRows={inventoryRows}
            onEdit={openEdit}
            canEdit={!boardEditReason}
            editBlockedReason={boardEditReason}
            history={history}
            leadDnc={leadDnc}
          />
        )}

        {/* ── history ──────────────────────────────────────────────── */}
        {tab === 'history' && (
          <HistoryTab
            campaign={campaign}
            pauseNotice={pauseNotice}
            history={history}
            isHistoryLoading={isHistoryLoading}
            abandonCap={targetAbandon}
            timezone={timezone}
            readAt={historyReadAt}
          />
        )}

        {isLoadingDetail && !detail ? (
          <div className="src" style={{ marginTop: 12 }}>
            Loading campaign configuration…
          </div>
        ) : null}
      </div>

      {/* The campaign wizard, in the same drawer the campaign list opens it
          in, so a change made here behaves exactly like one made there. */}
      {isEditOpen ? (
        <SideDrawer
          isOpen={isEditOpen}
          title={`Edit ${campaign?.name || 'campaign'}${
            dialModeLabel(campaign?.dialMethod) ? ` · ${dialModeLabel(campaign.dialMethod)}` : ''
          }`}
          isTab={false}
          enableResponsive
          headerClassName="min-h-8 px-4 sm:px-5"
          handleClose={() => setEditOpen(false)}
          content={
            <div className="h-full">
              <div className="h-full sm:min-w-[640px] md:min-w-0">
                <AddEditCampaign
                  drawerState={isEditOpen}
                  setDrawerState={() => {
                    setEditOpen(false);
                    queryClient.invalidateQueries({
                      queryKey: ['campaignDetail', resolvedCampaignId],
                    });
                  }}
                  selectedCampaign={campaign}
                />
              </div>
            </div>
          }
        />
      ) : null}

      {/* Stopping is the server's COMPLETED state. It is not a pause, and it
          cannot be undone from here, so it says exactly that first. */}
      {isStopOpen ? (
        <AlertConfirm
          open={isStopOpen}
          setOpen={setStopOpen}
          apiLoading={isTogglingStatus}
          headerText="Stop this campaign?"
          confirmBtnText="Stop the campaign"
          closeBtnText="Keep it running"
          descriptionTextComp={
            <div className="text-md">
              <p>
                Stopping ends <strong>{campaign?.name || 'this campaign'}</strong>. The dialer stops
                placing calls and the campaign keeps the contacts it has already called.
              </p>
              <p className="mt-2">
                {fmt(leadRemaining)} contact{leadRemaining === 1 ? '' : 's'} still to call will not
                be rung. A stopped campaign cannot be started again — make a new one to call the
                rest.
              </p>
            </div>
          }
          onConfirm={() => {
            mutateStatus(
              { campaignId: resolvedCampaignId, campaignStatus: 'COMPLETED' },
              {
                onSuccess: () => {
                  setStopOpen(false);
                  handleAlert({ text: 'The campaign has been stopped.', type: 'success' });
                },
                onError: (error: any) =>
                  handleAlert({
                    text:
                      error?.response?.data?.error?.message ||
                      error?.message ||
                      'The campaign could not be stopped',
                    type: 'error',
                  }),
              },
            );
          }}
        />
      ) : null}

      {isStartOpen ? (
        <StartPreflight
          campaign={campaign}
          board={liveIsFresh ? live : null}
          open
          loading={isTogglingStatus}
          onCancel={() => setStartOpen(false)}
          onConfirm={() => {
            setStartOpen(false);
            if (routeStartBlock) {
              handleAlert({ text: routeStartBlock, type: 'warning' });
              return;
            }
            mutateStatus({ campaignId: resolvedCampaignId, campaignStatus: 'PROCESSING' });
          }}
        />
      ) : null}

      <MoveAgentModal
        person={moveWho}
        from={campaign}
        campaigns={otherCampaigns}
        onClose={() => setMoveWho(null)}
      />
    </div>
  );
};

export default CampaignRecord;
