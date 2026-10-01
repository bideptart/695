import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { allNumbersList } from '@/services/api';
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
import { dayWords, storedDay } from '@/lib/campaign-dates';
import {
  agentWaitNote,
  CALL_STATUS_LABEL,
  HEALTH_LABEL,
  OUTCOME_LABEL,
  agentDutyLabel,
  dialModeLabel,
  dialModeSentence,
  dialModeTitle,
  hasPacingControls,
} from '@/lib/campaign-dial-mode';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useUser } from '@/hooks/use-user';
import { usePlatformClock } from '@/hooks/use-platform-clock';
import { useGetGroupList } from '@/hooks/common';
import { asOfText, clockText } from '@/lib/platform-clock';
import {
  BreakdownRow,
  Crumb,
  DIAL_METHOD_LABEL,
  OutcomeDonut,
  OutcomeLegend,
  StatusPill,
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
import { isCampaignLocked } from '../add-edit-campaign/consts';
import ContactsTab from './tab-contacts';
import AttemptsTab from './tab-attempts';
import SettingsTab from './tab-settings';
import HistoryTab from './tab-history';
import '@/components/mcm/mcm-page.css';
import '../campaign.css';
import './summary-polish.css';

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

type TabId = 'overview' | 'contacts' | 'attempts' | 'settings' | 'history';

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

const CampaignRecord = () => {
  const navigate = useNavigate();
  const { state } = useLocation();
  const queryClient: any = useQueryClient();
  const { features } = useCompanyFeatures();
  const { user } = useUser();
  const { socketEventsManager } = useContext(SocketEvents);
  const campaignAccess = features?.plan_features?.campaign?.action;
  /* Rescue of a stuck call from the board: the same permission as taking over a call. */
  const mayRescue = Boolean(features?.plan_features?.monitoring_features?.action?.intercept);

  const [searchParams] = useSearchParams();
  const { campaignDetails, campaignId } = (state || {}) as any;
  /* Router state is lost on a reload or a pasted link; the id in the query
     string is not, and the board needs one to ask for anything at all. */
  const resolvedCampaignId =
    campaignId || campaignDetails?._id || searchParams.get('campaignId') || '';

  const [tab, setTab] = useState<TabId>('overview');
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
  const { data: inventoryRows = [], refetch: refetchInventory } = useQuery({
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
    mutationFn: playPauseCampaign,
    onSuccess: () => {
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

  const isPreviewCampaign =
    String(campaign?.campaignType || campaign?.dialMethod || '').toUpperCase() === 'PREVIEW';
  /* Five tabs, in the order the questions get asked: what is happening, who
     are we calling, what has been dialled, how is it set up, what has
     happened to it. Live, Outcomes, Agents, Preview and Configuration were
     five answers to overlapping questions; nothing they held has gone, it has
     moved to whichever of these five it belongs under. */
  const TABS: Array<[TabId, string, any, number | null]> = [
    ['overview', 'Overview', 'bolt', activeCalls.length || null],
    ['contacts', 'Contacts', 'users', states ? num(states.totalCall) : null],
    ['attempts', 'Attempts', 'phone', null],
    ['settings', 'Settings', 'sliders', null],
    ['history', 'History', 'book', null],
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

  /* The same rule the campaign list uses for its Edit button: a running
     campaign must be paused first, because the server rebuilds its lead
     assignments on save; a finished one keeps what it called. An inbound line
     is exempt - it is created already running and has no lead list. */
  const editLocked = isCampaignLocked(campaign?.campaignStatus, campaign?.dialMethod);
  const canEditCampaign = Boolean(campaignAccess?.edit) && !editLocked;
  const editBlockedReason = !campaignAccess?.edit
    ? 'You do not have permission to change this campaign.'
    : String(campaign?.campaignStatus).toUpperCase() === 'PROCESSING'
      ? 'Pause the campaign first, then change its settings.'
      : String(campaign?.campaignStatus).toUpperCase() === 'COMPLETED'
        ? 'This campaign has finished, so it keeps the settings it ran with. Create a new one to change them.'
        : '';

  const healthTone =
    health?.tone === 'good'
      ? 'pos'
      : health?.tone === 'crit'
        ? 'neg'
        : health?.tone === 'warn'
          ? 'warn'
          : 'neu';

  return (
    <div className="mcm-page cmp mcm-campaign-record">
      <McmIconSprite />
      <div className="page">
        <div className="page-head">
          <div>
            {/* The campaign's name, not its database id. A 24-character hex
                string tells a reader nothing and is the first thing they see
                on the page. */}
            <Crumb
              onBack={() => navigate(-1)}
              label="Campaigns"
              trail={capitalizeFirstLetter(campaign?.name) || resolvedCampaignId}
            />
            <h1>{capitalizeFirstLetter(campaign?.name) || 'Campaign'}</h1>
            {/* Which dialler this campaign is, said properly: the mode as a
                title with one sentence on what it does, on its own line above
                the run window. It was a 10px grey pill jammed in front of the
                dates, and "Predictive" there read as nothing (owner, 13 Sep). */}
            <p className="campaign-mode-line">
              {dialModeTitle(campaign?.dialMethod) ? (
                <>
                  <span
                    className="tag acc"
                    style={{ fontSize: 12, padding: '3px 9px' }}
                    title="Dialling mode"
                  >
                    <Ic n="bolt" size={12} />
                    {dialModeTitle(campaign?.dialMethod)}
                  </span>{' '}
                  <span>{dialModeSentence(campaign?.dialMethod)}</span>
                </>
              ) : (
                <span
                  className="tag warn"
                  style={{ fontSize: 12, padding: '3px 9px' }}
                  title="Dialling mode"
                >
                  Dialler not set
                </span>
              )}
            </p>
            <p>
              {windowText || 'No campaign window set'}
              {campaign?.description && campaign.description !== campaign?.name
                ? ` · ${campaign.description}`
                : ''}
            </p>
            {/* Inbound routing only. `inboundNumber` falls back to the
                campaign's caller ID, so on a Preview or Progressive campaign
                this printed "<caller id> is not in the inventory, so it cannot
                be re-routed here" - a warning about receiving calls, on a
                campaign that only makes them. It read as a fault on a healthy
                campaign. */}
            {inboundNumber && String(campaign?.dialMethod).toUpperCase() === 'INBOUND' ? (
              <p style={{ marginTop: 6 }}>
                {String(campaign?.dialMethod).toUpperCase() === 'INBOUND' ? (
                  <span className={`tag ${routedHere ? 'pos' : 'warn'}`} style={{ marginRight: 8 }}>
                    {routedHere ? 'Receiving calls' : 'Number not routed here'}
                  </span>
                ) : null}
                {routedHere
                  ? `Calls to ${inboundNumber} go to this campaign's team.`
                  : inboundDidRow
                    ? `Calls to ${inboundNumber} follow the number's own rule.`
                    : `${inboundNumber} is not in the inventory, so it cannot be re-routed here.`}{' '}
                {inboundDidRow && campaign?.queue_uuid ? (
                  <button
                    type="button"
                    className="btn ghost sm"
                    disabled={isRouting}
                    onClick={toggleInboundRouting}
                  >
                    {isRouting
                      ? 'Working…'
                      : routedHere
                        ? 'Put the number back'
                        : 'Send its calls to this team'}
                  </button>
                ) : null}
              </p>
            ) : null}
          </div>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-end',
              gap: 6,
              minWidth: 0,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
                justifyContent: 'flex-end',
              }}
            >
              {/* The state and the word for it, on every tab. The live board's
                  health used to REPLACE this, so a supervisor watching a
                  running campaign could not see the word "Running" anywhere -
                  only "Waiting for agents", which is a different question. Both
                  now, state first. */}
              <StatusPill
                status={campaign?.campaignStatus}
                dialMethod={campaign?.dialMethod}
                pauseTitle={pauseNotice ? `${pauseNotice.title}. ${pauseNotice.text}` : ''}
              />
              {liveIsFresh && health ? (
                <span className={`tag ${healthTone}`} title={live?.health?.reason || ''}>
                  {health.tone === 'good' ? <span className="dot green" /> : null}
                  {health.label}
                </span>
              ) : null}
              {campaignAccess?.pause &&
                String(campaign?.dialMethod).toUpperCase() !== 'INBOUND' && (
                  <button
                    type="button"
                    className={`btn ${isRunning ? 'ghost' : 'primary'} sm`}
                    disabled={isTogglingStatus}
                    onClick={() =>
                      mutateStatus({
                        campaignId: resolvedCampaignId,
                        campaignStatus: isRunning ? 'PAUSE' : 'PROCESSING',
                      })
                    }
                  >
                    <Ic n={isRunning ? 'pause' : 'play'} size={13} />
                    {isTogglingStatus ? 'Working…' : isRunning ? 'Pause' : 'Start campaign'}
                  </button>
                )}
              {/* Stop ends the campaign: the server's COMPLETED state, which
                  takes it off the dialer for good and recomputes its figures.
                  It is not offered on a campaign that has already finished,
                  and it always asks first. */}
              {campaignAccess?.pause &&
              String(campaign?.dialMethod).toUpperCase() !== 'INBOUND' &&
              String(campaign?.campaignStatus).toUpperCase() !== 'COMPLETED' ? (
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={isTogglingStatus}
                  onClick={() => setStopOpen(true)}
                  title="End this campaign. It keeps what it has called and cannot be started again."
                >
                  <Ic n="x" size={13} />
                  Stop
                </button>
              ) : null}
              {/* Reset results: every lead goes back to the start and the figures
                  start from zero; call logs and recordings stay (billing, legal).
                  Only while the campaign is not running, and it always asks. */}
              {mayRescue && !isRunning && String(campaign?.dialMethod).toUpperCase() !== 'INBOUND' ? (
                <button
                  type="button"
                  className="btn ghost sm"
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
                  <Ic n="refresh" size={13} />
                  {isResetting ? 'Resetting…' : 'Reset results'}
                </button>
              ) : null}
              {campaignAccess?.edit ? (
                <button
                  type="button"
                  className="btn ghost sm"
                  style={canEditCampaign ? undefined : { opacity: 0.45 }}
                  onClick={() =>
                    canEditCampaign
                      ? setEditOpen(true)
                      : handleAlert({ text: editBlockedReason, type: 'warning' })
                  }
                  title={canEditCampaign ? 'Open the campaign wizard' : editBlockedReason}
                >
                  <Ic n="sliders" size={13} />
                  Settings
                </button>
              ) : null}
              <button
                type="button"
                className="btn ghost sm"
                disabled={isRefreshing || !resolvedCampaignId}
                onClick={() =>
                  resolvedCampaignId && refreshAnalytics({ campaignId: resolvedCampaignId })
                }
              >
                <Ic n="refresh" size={13} className={isRefreshing ? 'pulsing' : ''} />
                Refresh
              </button>
            </div>

            {/* What time it is now and when the stored figures were last
                read, in the one zone every time on this page is written in.
                Without it "19:41" on a row said nothing about how long ago
                that was. */}
            <div className="src" style={{ textAlign: 'right' }} title={clockLabel}>
              Now <strong className="num">{clockText(now, clockZone)}</strong> {clockShort}
              {' · '}
              {liveIsFresh
                ? asOfText(liveReceivedAt, now, clockZone, 'live board')
                : asOfText(historyReadAt, now, clockZone, 'call log read')}
            </div>

            {/* How this campaign dials, where its calls land and what the
                person sees ringing - the three settings a supervisor checks
                first, on every tab instead of two clicks away. */}
            {headerSubLine ? (
              <div
                className="src"
                style={{ textAlign: 'right' }}
                title="Dialler · queue · outgoing number"
              >
                {headerSubLine}
              </div>
            ) : null}

            {pauseNotice ? (
              <span
                className={`text-xs ${
                  pauseNotice.tone === 'crit'
                    ? 'text-red-700'
                    : pauseNotice.tone === 'warn'
                      ? 'text-amber-700'
                      : 'text-gray-600'
                }`}
                style={{ textAlign: 'right', maxWidth: 380 }}
                title={campaign?.pausedReason || ''}
              >
                {pauseNotice.title}. {pauseNotice.text}
              </span>
            ) : null}
          </div>
        </div>

        {liveIsFresh && live?.health?.reason ? (
          <div
            className={`attn${health?.tone === 'crit' ? ' crit' : health?.tone === 'warn' ? ' warn' : ''}`}
          >
            <span className="attn-ic">
              <Ic n={health?.tone === 'good' ? 'bolt' : 'alert'} size={14} />
            </span>
            <div>
              <div className="attn-t">{health?.label}</div>
              <div className="attn-d">
                {live.health.reason}
                {live?.window && !live.window.open ? ` ${live.window.reason}` : ''}
                {Array.isArray(live?.notes) && live.notes.length ? ` ${live.notes.join(' ')}` : ''}
              </div>
            </div>
          </div>
        ) : pauseNotice ? (
          /* The engine retires a paused campaign's board about a minute after
             it stops, and with it the attention box above. A pause a person
             has to act on - no credit, no carrier, a dead routing service -
             must not lose its only explanation at that moment. */
          <div
            className={`attn${pauseNotice.tone === 'crit' ? ' crit' : pauseNotice.tone === 'warn' ? ' warn' : ''}`}
          >
            <span className="attn-ic">
              <Ic n="alert" size={14} />
            </span>
            <div>
              <div className="attn-t">{pauseNotice.title}</div>
              <div className="attn-d">{pauseNotice.text}</div>
            </div>
          </div>
        ) : null}

        <div className="kpis">
          {KPI_CARDS.map((kpi) => (
            <div className="kpi" key={kpi.key}>
              <div className="k">{kpi.label}</div>
              <div className={`v num${kpi.tone ? ` ${kpi.tone}` : ''}`}>{kpi.value}</div>
              <div className="d">{kpi.sub}</div>
            </div>
          ))}
        </div>

        <div className="ptabstrip">
          {TABS.map(([id, label, icon, count]) => (
            <button
              key={id}
              type="button"
              className={tab === id ? 'on' : ''}
              onClick={() => setTab(id)}
            >
              <Ic n={icon} size={15} />
              <span>{label}</span>
              {count ? <span className="cnt num">{count}</span> : null}
            </button>
          ))}
        </div>

        {/* ── overview: what is happening, and who is on it ────────── */}
        {tab === 'overview' && (
          <>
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

        {/* Agents sit under Overview: who is free, who is on a call, and
            how the team's calls went. It used to be a tab of its own. */}
        {tab === 'overview' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            {liveIsFresh ? (
              <div className="kpis">
                {[
                  ['Available', num(live?.agents?.idle), 'good'],
                  ['On a call', num(live?.agents?.onCall), ''],
                  ['Wrapping up', num(live?.agents?.wrapUp), ''],
                  ['On a break', num(live?.agents?.onBreak), ''],
                  ['Signed out', num(live?.agents?.offline), ''],
                ].map(([label, value, tone]: any) => (
                  <div className="kpi" key={label}>
                    <div className="k">{label}</div>
                    <div className={`v num${tone ? ` ${tone}` : ''}`}>{fmt(value)}</div>
                    <div className="d">of {fmt(live?.agents?.total)} on the campaign</div>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="panel-card">
              <div className="pc-head">
                <h3>Agents on this campaign</h3>
                {liveIsFresh ? (
                  <span className="src live pc-right">
                    <Ic n="spark" size={10} />
                    live
                  </span>
                ) : (
                  <span className="tag neu num">{members.length}</span>
                )}
              </div>
              {liveIsFresh && liveAgents.length ? (
                <div className="tbl-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Agent</th>
                        <th style={{ width: 110 }}>Extension</th>
                        <th style={{ width: 150 }}>Now</th>
                        <th>On the line with</th>
                        <th style={{ width: 100 }}>For</th>
                        <th style={{ width: 130 }} />
                      </tr>
                    </thead>
                    <tbody>
                      {liveAgents.map((agent: any, index: number) => (
                        <tr key={agent?.userUuid || agent?.extension || index}>
                          <td>
                            <strong>{agent?.name || 'Unknown'}</strong>
                          </td>
                          <td className="num">{agent?.extension || '—'}</td>
                          <td>
                            <span
                              className={`tag ${agent?.duty === 'idle' ? 'pos' : agent?.duty === 'on_call' ? 'acc' : agent?.duty === 'offline' ? 'neu' : 'warn'}`}
                            >
                              {agent?.duty === 'idle' ? <span className="dot green" /> : null}
                              {agentDutyLabel(agent)}
                            </span>
                          </td>
                          <td style={{ color: 'var(--ink-3)' }}>
                            {agent?.callContact || agent?.callPhone
                              ? `${agent.callContact || ''} ${agent.callPhone ? `(${agent.callPhone})` : ''}`.trim()
                              : '—'}
                          </td>
                          <td className="num">
                            {agent?.since ? mmss(secondsSince(agent.since)) : '—'}
                          </td>
                          <td>
                            {/* A wrap-up that is holding an agent may be ended by a supervisor
                                with the take-over permission; the picker and the log record it. */}
                            {mayRescue && agent?.duty === 'wrap_up' && agent?.extension ? (
                              <button
                                type="button"
                                className="btn ghost sm"
                                disabled={isForcingWrap}
                                title="End this agent's wrap-up now (supervisor). The action is logged."
                                onClick={() => {
                                  if (!resolvedCampaignId) return;
                                  if (!window.confirm(`End the wrap-up for ${agent?.name || agent.extension}?`)) return;
                                  mutateForceWrap({ campaignId: resolvedCampaignId, extension: String(agent.extension) });
                                }}
                              >
                                <Ic n="x" size={12} />
                                End wrap-up
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : members.length ? (
                <div className="tbl-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Agent</th>
                        <th style={{ width: 140 }}>Extension</th>
                        <th style={{ width: 180 }}>Role</th>
                        <th>Email</th>
                      </tr>
                    </thead>
                    <tbody>
                      {members.map((member: any, index: number) => {
                        const name =
                          member?.label ||
                          `${member?.first_name || ''} ${member?.last_name || ''}`.trim() ||
                          'Unknown';
                        return (
                          <tr key={member?.user_uuid || index}>
                            <td>
                              <strong>{name}</strong>
                            </td>
                            <td className="num">{member?.extension || '—'}</td>
                            <td>{member?.role ? capitalizeFirstLetter(member.role) : '—'}</td>
                            <td style={{ color: 'var(--ink-3)' }}>{member?.email || '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="empty">
                  <Ic n="users" />
                  <b>No agents assigned</b>
                  <p>Edit the campaign to add members before it can dial.</p>
                </div>
              )}
              <div className="pc-foot">
                {liveIsFresh
                  ? 'Idle means signed in, available and past wrap-up: the dialer only places calls for idle agents.'
                  : 'Live agent state (idle, on a call, wrapping up) shows here while the campaign runs.'}
              </div>
            </div>
            <CampaignAgentPerformance
              members={members}
              from={reportRange.from}
              to={reportRange.to}
              timezone={timezone}
            />
          </div>
        )}

        {/* Preview campaigns only: how agents spent their preview and
            wrap-up time. It used to be a tab of its own. */}
        {tab === 'overview' && isPreviewCampaign ? (
          <div style={{ marginTop: 14 }}>
            <CampaignPreviewTab campaignId={resolvedCampaignId} />
          </div>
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
            onEdit={() =>
              canEditCampaign
                ? setEditOpen(true)
                : handleAlert({ text: editBlockedReason, type: 'warning' })
            }
            canEdit={canEditCampaign}
            editBlockedReason={editBlockedReason}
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
          title={`Update (${campaign?.name || 'campaign'}${
            dialModeLabel(campaign?.dialMethod) ? ` · ${dialModeLabel(campaign.dialMethod)}` : ''
          })`}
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
    </div>
  );
};

export default CampaignRecord;
