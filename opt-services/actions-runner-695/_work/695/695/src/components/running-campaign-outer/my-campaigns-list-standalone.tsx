import { isServerDialed } from '@/lib/campaign-dial-mode';
import { sipContactField } from '@/lib/ring-contact-payload';
import {
  CAMPAIGN_RING_STORAGE_KEY,
  clearCampaignRingContact,
  describeCampaignJoin,
  readCampaignRingContact,
  readCampaignRingRecord,
  writeCampaignRingContact,
} from '@/lib/campaign-join-state';
import {
  CAMPAIGN_TABS_STORAGE_KEY,
  autoJoinDecision,
  checkHeldRingRecord,
  clearCampaignLeftMarks,
  clearCampaignStartedMarks,
  forgetCampaignStartedByMe,
  wasCampaignStartedByMe,
  dropRingTab,
  electRingOwner,
  forgetCampaignLeft,
  hasCampaignLeft,
  isCampaignMember,
  makeTabId,
  pickAutoJoinCampaign,
  publishRingTab,
  readRingTabs,
  rememberCampaignLeft,
  shouldDropHeldRing,
  splitAssignedCampaigns,
  withoutCampaignIds,
} from '@/lib/campaign-auto-join';
import { describeCampaignActivity } from '@/lib/campaign-live-activity';
import { emitWithAck } from '@/lib/socket-ack';
import Loader from '@/components/custom/loader';
import type { DialpadSession } from '@/context/dialpad-context';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import useDebounce from '@/hooks/use-debounce';
import { useSocketEvents } from '@/hooks/use-socket-events';
import {
  getMonitoringCallTimestamp,
  getMonitoringLiveCalls,
  isActiveMonitoringCall,
  isMonitoringCallForForwardValue,
} from '@/pages/monitoring/live-call-helpers';
import { useDialpad } from '@/hooks/use-dialpad';
import { useAgentDuty } from '@/hooks/use-agent-duty';
import { useCampaignAccess } from '@/hooks/use-campaign-access';
import DialpadWorkList from '@/components/dialpad/components/dialpad-work-list';
import { safeJSONParse } from '@/components/activity-list/constants';
import QueueMemberModal from '@/pages/auto-dialer/campaign/modal/new-queue-member-modal';
import CampaignLeaveDialog from './campaign-leave-dialog';
import CampaignJoinModeDialog from './campaign-join-mode-dialog';
import { chooseInboundMode } from '@/hooks/use-campaign-inbound-mode';
import { TEAM_LEADS_UPDATE, serverRefusal } from '@/lib/server-reply';
import { ParkedCallsList, UpdatesFeed, useMyCampaignFigures, useParkedCalls } from './workspace-extras';
import { decideRingClaim } from '@/lib/ring-claim';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import { CAMPAIGN_STATUS_CONST } from '@/pages/auto-dialer/campaign/const';
import {
  MODE_HOW,
  MODE_VERB,
  campaignState,
  dialModeOf,
  type CampaignState,
  type DialMode,
} from '@/lib/campaign-role';
import {
  Btn,
  CxPage,
  ModeChip,
  Modal,
  Notice,
  PageHead,
  SearchBox,
  StatePill,
  fmtNum,
  modeIcon,
} from '@/pages/auto-dialer/shared/cx';
import {
  campaignAnalytics,
  /* Aliased: `campaignList` is already the name of this screen's running list. */
  campaignList as fetchCompanyCampaigns,
  getCallQueueInvolvements,
  getWorkableCampaigns,
  joinCampaignTeam,
  makeCallQueueAvailable,
} from '@/services/api';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  BellRing,
  Check,
  ChevronDown,
  Coffee,
  Eye,
  Inbox,
  Info,
  LayoutGrid,
  ListOrdered,
  Loader2,
  Lock,
  Mic,
  Pause,
  Phone,
  Play,
  Power,
  RefreshCcw,
  Users,
  X,
} from 'lucide-react';
import './workspace-polish.css';
import { errorText } from '@/lib/request-error-redaction';

/* The prototype's five tabs: three cuts of the same campaigns (all, inbound,
   outbound), the running ones, and the queues. */
type TabKey = 'all-campaigns' | 'inbound-campaigns' | 'outbound-campaigns' | 'running-campaign' | 'assigned-queues';
const CAMPAIGN_TABS: { key: TabKey; label: string }[] = [
  { key: 'all-campaigns', label: 'All Campaigns' },
  { key: 'inbound-campaigns', label: 'Inbound Campaigns' },
  { key: 'outbound-campaigns', label: 'Outbound Campaigns' },
  { key: 'running-campaign', label: 'Running Campaign' },
];
/** Whether a campaign belongs on a tab. Running and All show every kind. */
const fitsTab = (tab: TabKey, campaign: any): boolean => {
  if (tab === 'inbound-campaigns') return modeOf(campaign) === 'Inbound';
  if (tab === 'outbound-campaigns') return modeOf(campaign) !== 'Inbound';
  return true;
};

const getCampaignPayload = (response: any) =>
  Array.isArray(response)
    ? response?.[0]?.response || response?.[0]
    : response?.response || response;

const getCampaignStatus = (response: any) => {
  const payload = getCampaignPayload(response);
  const items = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.rows)
      ? payload.rows
      : payload
        ? [payload]
        : [];

  return String(
    payload?.campaignStatus ||
      items.find((item: any) => item?.campaignStatus)?.campaignStatus ||
      response?.campaignStatus ||
      '',
  )
    .trim()
    .toUpperCase();
};

const getCampaignRows = (response: any) => {
  const payload = getCampaignPayload(response);
  return Array.isArray(payload?.rows) ? payload.rows : [];
};

const getRandomCallerId = (campaign: any) => {
  if (!Array.isArray(campaign?.callerId) || campaign.callerId.length === 0) return null;
  const randomIndex = Math.floor(Math.random() * campaign.callerId.length);
  return campaign.callerId[randomIndex];
};

const getHeaderFirstValueFromSessionHeaders = (
  headers: DialpadSession['headers'] | undefined,
  headerName: string,
): string => {
  if (!headers) return '';

  const normalizedHeaderName = headerName.trim().toLowerCase();
  const matchingHeaderEntry = Object.entries(headers).find(
    ([name]) => name.trim().toLowerCase() === normalizedHeaderName,
  );
  if (!matchingHeaderEntry) return '';

  const [, values] = matchingHeaderEntry;
  if (!Array.isArray(values) || values.length === 0) return '';
  return String(values[0] || '').trim();
};

const getSessionCampaignId = (session: DialpadSession | null | undefined): string => {
  if (!session) return '';

  const liveForwardType = String(session?.liveCallData?.forward_type || '')
    .trim()
    .toUpperCase();
  const headerCampaignId = getHeaderFirstValueFromSessionHeaders(
    session?.headers,
    'x-campaignuuid',
  );
  const liveCampaignId = String(
    session?.liveCallData?.campaign_uuid ||
      (liveForwardType === 'CAMPAIGN' ? session?.liveCallData?.forward_value : '') ||
      '',
  ).trim();

  return String(session?.campaignMetaData?.id || liveCampaignId || headerCampaignId || '').trim();
};

/* ── the owner's campaigns-role prototype, as this screen draws it ─────────
   Presentation helpers only. Every join, leave, switch and queue write below
   is the same call the workspace made before the redesign. */

/** The kind of dialler. A campaign with no dial method has always been shown
    as Preview on this screen, so it still is. */
const modeOf = (campaign: any): DialMode =>
  campaign?.dialMethod ? dialModeOf(campaign.dialMethod) : 'Preview';

type DutyNow = 'on' | 'break' | 'off' | 'unknown';

const OFF_DUTY_REASON = 'Go on duty first — you can only be on a campaign while you are on duty.';

/** What a running campaign means for this person right now. */
const runningSentence = (mode: DialMode, duty: DutyNow): string => {
  if (duty === 'break' || duty === 'off') return 'Running — go on duty to get its calls.';
  if (mode === 'Preview') return 'You see each person before the call and decide.';
  /* Join is "take its calls", Leave is "stop" (owner, 19 Oct 2026): one
     control for the person; the campaign's own Pause is the supervisor's. */
  if (mode === 'Inbound') return 'Join to take its calls; Leave to stop them. Callers are offered to you when you are free.';
  return 'Calls connect to you automatically when someone answers.';
};

/** A campaign the person is on that is not running, in the prototype's words. */
const restingWords = (state: CampaignState): { what: string; lock: string; why: string } => {
  if (state === 'pause')
    return {
      what: 'Paused. Nothing to do — it opens again when a supervisor resumes it.',
      lock: 'Dialler paused',
      why: 'Paused — it opens again when a supervisor resumes it',
    };
  if (state === 'done') return { what: 'Finished.', lock: 'Dialler closed', why: 'This campaign has finished' };
  /* Running, but the server's running list left it out: outside its calling
     hours or dates right now (campaign-api openCampaignList). It used to
     vanish from the workspace altogether at those times (19 Oct 2026). */
  if (state === 'run')
    return {
      what: 'Running, but outside its calling hours right now. Its dialler opens here when its hours start.',
      lock: 'Opens in its calling hours',
      why: 'Outside its calling hours right now',
    };
  if (state === 'sched')
    return {
      what: 'Not started yet. Its dialler opens here when it starts.',
      lock: 'Dialler opens when it starts',
      why: 'Opens when it starts',
    };
  return { what: 'Being set up — not ready to run yet.', lock: 'Dialler not ready', why: 'Not ready to run yet' };
};

const toCount = (value: any): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** The campaign's analytics as the numbers a card shows. These are
    whole-campaign figures from /api/campaign/analytics, not this person's. */
const campaignFigures = (analytics: any) => {
  const answered = toCount(analytics?.answeredLeads ?? analytics?.connected);
  const noAnswer = toCount(analytics?.totalCallNotAnswered ?? analytics?.notAnswered ?? analytics?.noAnswer);
  return {
    leads: toCount(analytics?.assignedLeads),
    answered,
    noAnswer,
    /* Calls made: the engine's own count when it has one, else what was and
       was not answered. */
    calls: toCount(analytics?.dialedLeads ?? analytics?.dialedCalls) || answered + noAnswer,
    left: toCount(analytics?.pendingLeads),
  };
};

/* One queue as a row: its name, who manages it, its members, and this
   person's own on/off for it. The write is CallQueueCard's, unchanged:
   Available + Waiting to take its calls, On Break + Idle to stop - for this
   queue only. */
type QueueMembersModal = { open: boolean; data: any[]; type: string | null };

const waitClock = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

const WorkspaceQueueRow = ({ queue, refetch, duty }: { queue: any; refetch: () => void; duty: DutyNow }) => {
  const { setActiveQueueData } = useDialpad();
  /* Waiting and Longest wait, from the live calls the portal already
     receives - the same reading the Performance page makes of a queue
     (src/pages/performance/queue-rows.ts). Was "Not live yet" (19 Oct 2026). */
  const { liveCalls, eventLiveCallsData } = useSocketEvents();
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const queueUuid = String(queue?.uuid || '');
  const waitingCalls = useMemo(
    () =>
      getMonitoringLiveCalls(liveCalls, eventLiveCallsData)
        .filter(isActiveMonitoringCall)
        .filter((call: any) => isMonitoringCallForForwardValue(call, queueUuid))
        .filter((call: any) => call?.status === 'waiting'),
    [liveCalls, eventLiveCallsData, queueUuid],
  );
  const oldestWaitMs = waitingCalls.reduce((oldest: number | null, call: any) => {
    const at = getMonitoringCallTimestamp(call);
    return at !== null && (oldest === null || at < oldest) ? at : oldest;
  }, null);
  const longestWait = oldestWaitMs === null ? null : Math.max(0, Math.floor((nowMs - oldestWaitMs) / 1000));
  const [membersModal, setMembersModal] = useState<QueueMembersModal>({ open: false, data: [], type: null });
  const uuid = String(queue?.uuid || '');
  const manager: any = safeJSONParse(queue?.manager, {}) || {};
  const members: any[] = useMemo(() => {
    try {
      const raw = queue?.members
        ? typeof queue.members === 'string'
          ? JSON.parse(queue.members || '[]')
          : queue.members
        : [];
      return Array.isArray(raw)
        ? Array.from(new Map(raw.map((item: any) => [item?.user_uuid, item])).values())
        : [];
    } catch {
      return [];
    }
  }, [queue?.members]);

  const { mutate, isPending } = useMutation({
    mutationFn: makeCallQueueAvailable,
    onSuccess: (_response, variables: any) => {
      if (variables?.status === 'Available') setActiveQueueData(queue);
      if (variables?.status === 'On Break') {
        setActiveQueueData((previous: any) => (previous?.uuid === uuid ? null : previous));
      }
      refetch();
    },
  });

  const isAvailable = queue?.agent?.[0]?.status === 'Available';
  /* Turning a queue off is always allowed; turning one on needs duty. */
  const refusal = !isAvailable && (duty === 'break' || duty === 'off') ? 'Go on duty first' : '';
  const name = String(queue?.name || 'Untitled queue');

  return (
    <div className={`cx-ws-q${isAvailable ? ' on' : ''}`}>
      <div className="n">
        <b title={name}>{name}</b>
        <span>
          Queue{queue?.extension ? ` · ext ${queue.extension}` : ''}
          {manager?.name ? ` · managed by ${manager.name}` : ''}
          {isAvailable ? ' · you are taking its calls' : ''}
        </span>
      </div>
      <div className="m">
        <div>
          <b>{waitingCalls.length}</b>
          <span>Waiting</span>
        </div>
        <div>
          <b className="mono">{longestWait === null ? '00:00' : waitClock(longestWait)}</b>
          <span>Longest wait</span>
        </div>
        <div>
          {members.length ? (
            <button
              type="button"
              className="cx-ws-qmem"
              onClick={() => setMembersModal({ open: true, data: members, type: 'Total Members' })}
              title="See who is on this queue"
            >
              {members.length}
            </button>
          ) : (
            <b>0</b>
          )}
          <span>Members</span>
        </div>
      </div>
      {isPending ? <Loader2 className="cx-ws-spin" aria-hidden="true" /> : null}
      <button
        type="button"
        className="cx-tog"
        aria-pressed={isAvailable}
        aria-label={`Take calls from ${name}`}
        disabled={isPending || Boolean(refusal)}
        title={refusal || (isAvailable ? `Stop taking calls from ${name}` : `Take calls from ${name}`)}
        onClick={() =>
          mutate({
            queue_uuid: uuid,
            status: isAvailable ? 'On Break' : 'Available',
            state: isAvailable ? 'Idle' : 'Waiting',
          })
        }
      />
      {membersModal.open ? (
        <QueueMemberModal modalState={membersModal as any} setModalState={setMembersModal as any} />
      ) : null}
    </div>
  );
};

const MyCampaignListStandalone = () => {
  const { socketEventsManager } = useSocketEvents();
  const {
    setCampaignContactCards,
    openDialpad,
    joinedCampaignId,
    activeCampaign,
    setJoinedCampaignId,
    setActiveCampaign,
    startCampaignClearingTimer,
    sessions,
    isRegistered,
    sipContact,
  } = useDialpad();
  const { user } = useUser();
  const queryClient = useQueryClient();
  /* Duty, not presence: the header's chip and this screen read the same row,
     so "on duty" can never mean two things. The query is the one the header
     already runs - react-query shares it by key, so this adds no polling. */
  const { mine: myDuty, setDuty } = useAgentDuty();
  /* The Campaign area's role layer: an agent reads "My campaigns", everybody
     else "Campaign workspace" plus the running campaigns they are not on. */
  const access = useCampaignAccess();
  const navigate = useNavigate();

  const userDetailsPayload = useMemo(
    () => ({
      first_name: String(user?.user_info?.first_name || user?.first_name || '').trim(),
      last_name: String(user?.user_info?.last_name || user?.last_name || '').trim(),
      email: String(user?.user_info?.email || user?.email || '').trim(),
      extension: String(user?.user_info?.extension || '').trim(),
      user_uuid: String(user?.uuid || '').trim(),
      company_uuid: String(user?.company_info?.uuid || user?.company_uuid || '').trim(),
      domain: String(user?.sip_credentials?.domain || user?.user_info?.domain || '').trim(),
      role: String(user?.role || user?.user_info?.role || '').trim(),
      caller_id: String(user?.user_info?.caller_id || user?.caller_id || '').trim(),
    }),
    [user],
  );

  const [activeTab, setActiveTab] = useState<TabKey>('running-campaign');
  const [queueSearch, setQueueSearch] = useState('');
  const [campaignActionPendingId, setCampaignActionPendingId] = useState<string | null>(null);
  const [refreshingCampaignIds, setRefreshingCampaignIds] = useState<Record<string, boolean>>({});
  const [campaignAnalyticsMap, setCampaignAnalyticsMap] = useState<Record<string, any>>({});
  const [micPermissionDialogOpen, setMicPermissionDialogOpen] = useState(false);
  const [pendingCampaign, setPendingCampaign] = useState<any>(null);
  /* Join and Switch here first ask the session's inbound mode (prototype
     round 19); the join itself runs once it is answered. */
  const [joinModeRequest, setJoinModeRequest] = useState<{ campaign: any; switching: boolean } | null>(null);
  const [micPermissionState, setMicPermissionState] = useState<
    'prompt' | 'granted' | 'denied' | 'unsupported'
  >('prompt');
  const [micPermissionMessage, setMicPermissionMessage] = useState('');
  /* The campaign the SERVER's roster puts this person on, which is not the
     same question as "did this tab press Join". */
  const [rosterCampaignId, setRosterCampaignId] = useState<string | null>(null);
  /* Bumped whenever the browser's record of which tab holds the ring changes -
     here, or in another tab (the `storage` event fires in the OTHER tabs). It
     is what makes a second window stop offering Join the moment the first one
     takes the ring. */
  const [ringRecordVersion, setRingRecordVersion] = useState(0);
  /* This window's name in the election below. One per tab, for as long as the
     tab lives; it is never sent anywhere. */
  const tabIdRef = useRef<string>('');
  if (!tabIdRef.current) tabIdRef.current = makeTabId();
  /* Bumped when any tab checks in or leaves, so the election is re-run. */
  const [tabsVersion, setTabsVersion] = useState(0);
  /* Whether the browser has already been given the microphone. An auto-join
     cannot ask for it - there is no gesture to ask on - and ringing an agent
     whose microphone is blocked is worse than not ringing them. */
  const [microphoneGranted, setMicrophoneGranted] = useState(false);
  /* The campaign this tab joined by itself, so the card can say so quietly. */
  const [autoJoinedCampaignId, setAutoJoinedCampaignId] = useState<string | null>(null);
  /* One auto-join per campaign per session: the join endpoint is idempotent
     (a plain $set of status, state and ring_contact), but there is no reason
     to re-assert it on every render, and dialpad-context already re-sends the
     contact when the softphone re-registers. */
  const autoJoinAttemptedRef = useRef<Set<string>>(new Set());
  /* null = not touched yet: open when there are few enough not to bury the
     running ones (the rule this section has always had). */
  const [showNotRunning, setShowNotRunning] = useState<boolean | null>(null);
  /* The company park lot, opened from "Pick up a parked call". */
  const [parkOpen, setParkOpen] = useState(false);
  /* Which campaigns' analytics have been asked for at least once, so a card
     can tell "still reading" from "the server had nothing". */
  const [analyticsTried, setAnalyticsTried] = useState<Record<string, boolean>>({});
  /* Leave asks why before it acts: a break, away from the desk, the end of the
     shift, or simply moving to another campaign. See campaign-leave-dialog. */
  const [leaveRequest, setLeaveRequest] = useState<any>(null);
  /* The engine's board, so a joined agent can see what the campaign is doing
     without opening the dialer. Pushed on the socket that is already open; no
     new request and no polling. */
  const [liveStats, setLiveStats] = useState<any>(null);

  const debouncedQueueSearch = useDebounce(queueSearch, 1000);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === CAMPAIGN_TABS_STORAGE_KEY) {
        setTabsVersion((version) => version + 1);
        return;
      }
      if (event.key && event.key !== CAMPAIGN_RING_STORAGE_KEY) return;
      setRingRecordVersion((version) => version + 1);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (!socketEventsManager) return;
    const onStats = (payload: any) => {
      if (!payload || typeof payload !== 'object') return;
      setLiveStats({ ...payload, receivedAt: Date.now() });
    };
    socketEventsManager.on('campaign-live-stats', onStats);
    return () => {
      socketEventsManager.off('campaign-live-stats', onStats);
    };
  }, [socketEventsManager]);

  /* ── which window owns the ring ──────────────────────────────────────────
     Joining names a tab: the agent's row keeps one `ring_contact` and the
     queue script rings that one contact. Auto-joining from every open tab
     would therefore hand the ring to whichever tab happened to run last and
     leave the agent staring at a window that never rings - the 12 Sep fault.
     So each tab says it is alive here, and every tab elects the same winner
     from the same record: the one on screen, the more recently active of two
     equals, the lower id in a dead heat. Only the winner auto-joins. */
  const heartbeatRef = useRef<() => void>(() => {});
  useEffect(() => {
    const tabId = tabIdRef.current;
    const beat = () => {
      publishRingTab(tabId, document.visibilityState === 'visible', Date.now());
      setTabsVersion((version) => version + 1);
    };
    heartbeatRef.current = beat;
    beat();
    const leave = () => dropRingTab(tabId);
    document.addEventListener('visibilitychange', beat);
    window.addEventListener('focus', beat);
    window.addEventListener('blur', beat);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', beat);
      window.removeEventListener('focus', beat);
      window.removeEventListener('blur', beat);
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, []);

  /* Re-judges the board's age and the in-flight timers; nothing is fetched.
     The tab heartbeat rides the same tick rather than adding a timer. */
  const [boardClock, setBoardClock] = useState(0);
  useEffect(() => {
    const id = setInterval(() => {
      setBoardClock((clock) => clock + 1);
      heartbeatRef.current();
    }, 5000);
    return () => clearInterval(id);
  }, []);

  /* What this BROWSER last pointed a ring at, whichever tab did it. A tab
     that never pressed Join has no other way to know another one is already
     joined, and without it this tab would offer a bare Join and take the call
     away from the window the agent is watching. */
  const browserRing = useMemo(() => {
    void ringRecordVersion;
    return readCampaignRingRecord();
  }, [ringRecordVersion]);

  const ownsRing = useMemo(() => {
    /* tabsVersion and boardClock are read so the election is re-run when a
       tab checks in, goes away, or simply goes stale. */
    void tabsVersion;
    void boardClock;
    return electRingOwner(readRingTabs()) === tabIdRef.current;
  }, [tabsVersion, boardClock]);

  const {
    data: campaignList = [],
    isLoading: isCampaignListLoading,
    /* A failed read is not an empty list, and must never be treated as proof
       that a campaign has gone away. */
    isSuccess: isCampaignListLoaded,
  } = useQuery({
    /* Running Inbound campaigns ride along: the server's list leaves them out. */
    queryKey: ['getRunningCampaignsList'],
    queryFn: () => getWorkableCampaigns(userDetailsPayload.user_uuid),
    select: (data) => data?.data?.data?.result?.rows || [],
    /* Read again on a timer. Without this the list was fetched once on mount,
       so a campaign paused or finished by a supervisor went on showing
       "Processing" on the agent's screen until they reloaded the page - and a
       campaign started while they were looking never appeared at all. The
       agent's view of a campaign has to be the campaign's actual state, not
       its state when the tab was opened. A campaign that stops running also
       drops out of this list, which is what releases the agent from it. */
    refetchInterval: 20 * 1000,
    refetchOnWindowFocus: true,
  });

  /* The campaigns this person is assigned to that are NOT running.
     `member-based` above answers one question - which running campaigns am I
     on - and the workspace showed only that, so the owner assigned himself to
     a campaign that had not been started and saw an empty screen. He read it
     as a bug, and he was right to: the screen was hiding work he had been
     given. The company list is the only route that carries the other states,
     so it is read once and filtered here to the campaigns whose member list
     names this person. Completed ones are dropped; nothing can be done with
     them. */
  const { data: companyCampaigns = { rows: [], total: 0 } } = useQuery({
    queryKey: ['assignedCampaignsNotRunning'],
    queryFn: () =>
      fetchCompanyCampaigns({
        page: 1,
        limit: 200,
        filters: [],
        sort: { key: 'createdAt', desc: true },
      }),
    select: (data: any) => ({
      rows: data?.data?.data?.result?.rows || [],
      total: Number(data?.data?.data?.result?.total) || 0,
    }),
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
  });

  /* The ids this person can work right now, straight from the member-scoped
     list. Used twice: to keep a campaign out of the "not running" section
     when the running list already has it, and to judge the ring record this
     browser is holding. */
  const workableCampaignIds = useMemo(
    () =>
      (campaignList as any[])
        .map((row: any) => String(row?._id || '').trim())
        .filter(Boolean),
    [campaignList],
  );

  const assignedNotRunning = useMemo(() => {
    const mine = (companyCampaigns.rows || []).filter((row: any) =>
      isCampaignMember(row, userDetailsPayload.user_uuid),
    );
    /* The two lists are read at two moments and disagree the instant a
       campaign is started: the owner saw "1234sk · Processing" on a card and
       "1234sk · Not started" below it at the same time. The running list is
       the authority for anything it names. */
    const split = splitAssignedCampaigns(withoutCampaignIds(mine, workableCampaignIds));
    /* A running campaign the running list does not carry is outside its
       hours today: shown here, locked, rather than nowhere. */
    return [
      ...split.running.map((campaign: any) => ({ campaign, state: 'running' as const, label: 'Outside its calling hours' })),
      ...split.notRunning,
    ];
  }, [companyCampaigns, userDetailsPayload.user_uuid, workableCampaignIds]);

  /* Said plainly rather than silently truncated: the company list is read one
     page deep, so a very large company could have assigned campaigns this
     screen has not seen. */
  const assignedListIsPartial =
    (companyCampaigns.total || 0) > (companyCampaigns.rows?.length || 0);

  const {
    data: callQueueData = [],
    isError: isQueueError,
    isLoading: isQueueLoading,
    refetch: refetchCallQueue,
  } = useQuery({
    queryKey: ['getCallQueueInvolvements', debouncedQueueSearch],
    queryFn: () =>
      getCallQueueInvolvements({
        search: debouncedQueueSearch,
      }),
    select: (res) => res?.data?.data?.result ?? [],
    enabled: activeTab === 'assigned-queues',
  });

  // const { mutateAsync: mutateCampaignJoinUpsert } = useMutation({
  //   mutationFn: upsertCampaignJoin,
  // });

  /* Who the SERVER thinks is joined, asked once when the workspace loads.
     "Joined" was browser state only, so a reload - or a second tab - offered
     Join Campaign again on a campaign the agent was already on the roster of,
     and the dialer went on ringing them for it. campaign-event-logs returns
     the company's whole roster for any eventType it does not recognise, so
     this reads without writing anything. */
  const rosterRestoredRef = useRef(false);
  useEffect(() => {
    if (rosterRestoredRef.current) return;
    if (!socketEventsManager || isCampaignListLoading || !campaignList.length) return;
    if (!userDetailsPayload.user_uuid || !userDetailsPayload.company_uuid) return;
    if (joinedCampaignId) {
      rosterRestoredRef.current = true;
      return;
    }
    rosterRestoredRef.current = true;

    emitWithAck(
      (onAck) =>
        socketEventsManager.emit(
          'campaign-event-logs',
          { campaignDetail: {}, eventType: 'ROSTER', userDetail: userDetailsPayload },
          onAck,
        ),
      {
        retries: 0,
        what: 'check which campaign you are on',
        /* Silent on failure: this only restores a convenience, and a toast on
           every slow load would be noise. The agent can still press Join. */
        onTimeout: () => {},
        onAck: (res: any) => {
          const rosterRows: any[] = Array.isArray(res) ? (Array.isArray(res[0]) ? res[0] : res) : [];
          const mine = rosterRows.find(
            (row: any) =>
              Array.isArray(row?.userDetail) &&
              row.userDetail.some(
                (member: any) =>
                  String(member?.user_uuid || '') === userDetailsPayload.user_uuid,
              ),
          );
          const rosterCampaignId = String(mine?.campaignDetail?.campaignId || '').trim();
          if (!rosterCampaignId) return;
          /* Only a campaign this agent can actually work right now: the list
             already holds only PROCESSING campaigns they are a member of. */
          const campaign = campaignList.find(
            (row: any) => String(row?._id || '').trim() === rosterCampaignId,
          );
          if (!campaign) return;
          /* Kept whether or not this tab is the one being rung: the card needs
             to know "joined" and "rung here" separately, because they came
             apart every time a second window pressed Join. */
          setRosterCampaignId(rosterCampaignId);
          setJoinedCampaignId(rosterCampaignId);
          setActiveCampaign({ ...campaign, selectedCallerId: getRandomCallerId(campaign) });
        },
      },
    );
  }, [
    campaignList,
    isCampaignListLoading,
    joinedCampaignId,
    setActiveCampaign,
    setJoinedCampaignId,
    socketEventsManager,
    userDetailsPayload,
  ]);

  useEffect(() => {
    if (!joinedCampaignId || isCampaignListLoading) return;

    const isJoinedCampaignAvailable = campaignList.some(
      (campaign: any) => String(campaign?._id || '').trim() === joinedCampaignId,
    );
    if (!isJoinedCampaignAvailable) {
      setJoinedCampaignId(null);
      setRosterCampaignId(null);
      setActiveCampaign(null);
      clearCampaignRingContact();
      setRingRecordVersion((version) => version + 1);
    }
  }, [
    campaignList,
    isCampaignListLoading,
    joinedCampaignId,
    setActiveCampaign,
    setJoinedCampaignId,
  ]);

  useEffect(() => {
    if (activeCampaign !== null) return;
    setJoinedCampaignId(null);
    setActiveCampaign(null);
  }, [activeCampaign, setActiveCampaign, setJoinedCampaignId]);

  /* ── the ring record has to earn the right to block a join ───────────────
     On 13 Sep the owner made a fresh campaign, was a member of it, and the
     workspace answered "You are working another campaign. Leave it first to
     join this one." The browser was holding a ring record for campaign
     6aa68597…, which had since been DELETED - and nothing had ever checked
     that record against the server, so it refused every campaign he tried
     until his storage was cleared by hand. A held campaign now has to still
     be one he is assigned to AND still running; anything else is rubbish and
     goes, quietly, with the join allowed through. */
  useEffect(() => {
    const verdict = checkHeldRingRecord({
      record: browserRing,
      workableCampaignIds,
      /* Judged only against a list that actually arrived: a failed or
         still-running read must never look like "the campaign is gone". */
      listIsKnown: isCampaignListLoaded && !isCampaignListLoading,
    });
    if (!shouldDropHeldRing(verdict)) return;
    console.log(
      `[campaign] dropping the held ring record for ${browserRing.campaignId}: ${
        verdict === 'expired' ? 'it is older than a shift' : 'that campaign is no longer yours to work'
      }`,
    );
    clearCampaignRingContact();
    if (joinedCampaignId && joinedCampaignId === browserRing.campaignId) {
      setJoinedCampaignId(null);
      setRosterCampaignId(null);
      setActiveCampaign(null);
    }
    setRingRecordVersion((version) => version + 1);
  }, [
    browserRing,
    isCampaignListLoaded,
    isCampaignListLoading,
    joinedCampaignId,
    setActiveCampaign,
    setJoinedCampaignId,
    workableCampaignIds,
  ]);

  /* When the running list changes - a campaign started, finished or was
     paused - the company-wide read behind the "not running" section is out of
     date by definition. Re-read it once, rather than leaving a paused
     campaign invisible in both lists until the page is reloaded. */
  const runningIdsKey = workableCampaignIds.join(',');
  const lastRunningIdsKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isCampaignListLoaded || isCampaignListLoading) return;
    if (lastRunningIdsKeyRef.current === runningIdsKey) return;
    const isFirstSight = lastRunningIdsKeyRef.current === null;
    lastRunningIdsKeyRef.current = runningIdsKey;
    /* The first load already fetched both lists. */
    if (isFirstSight) return;
    queryClient.invalidateQueries({ queryKey: ['assignedCampaignsNotRunning'] });
  }, [isCampaignListLoaded, isCampaignListLoading, queryClient, runningIdsKey]);

  const { mutateAsync: mutateCampaignAnalytics } = useMutation({
    mutationFn: campaignAnalytics,
  });

  const refreshCampaignAnalytics = async (campaignId?: string) => {
    if (!campaignId || refreshingCampaignIds[campaignId]) return;
    setRefreshingCampaignIds((prev) => ({ ...prev, [campaignId]: true }));
    try {
      const response: any = await mutateCampaignAnalytics({ campaignId });
      const analytics = response?.data?.data?.result;
      if (!analytics) return;
      setCampaignAnalyticsMap((prev) => ({ ...prev, [campaignId]: analytics }));
    } catch (error) {
      console.error('Failed to fetch campaign analytics:', error);
    } finally {
      setRefreshingCampaignIds((prev) => {
        const next = { ...prev };
        delete next[campaignId];
        return next;
      });
      setAnalyticsTried((prev) => (prev[campaignId] ? prev : { ...prev, [campaignId]: true }));
    }
  };

  useEffect(() => {
    if (activeTab === 'assigned-queues') return;
    if (isCampaignListLoading || !campaignList?.length) return;

    setCampaignAnalyticsMap((prev) => {
      const allowedIds = new Set(
        campaignList.map((campaign: any) => campaign?._id).filter(Boolean),
      );
      return Object.fromEntries(
        Object.entries(prev).filter(([campaignId]) => allowedIds.has(campaignId)),
      );
    });

    campaignList.forEach((campaign: any) => {
      if (campaign?._id) {
        refreshCampaignAnalytics(campaign._id);
      }
    });
  }, [activeTab, campaignList, isCampaignListLoading]);

  const getMicrophonePermissionState = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      return 'unsupported' as const;
    }

    if (!navigator.permissions?.query) return 'prompt' as const;

    try {
      const result = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });

      if (result.state === 'granted') return 'granted' as const;
      if (result.state === 'denied') return 'denied' as const;
      return 'prompt' as const;
    } catch {
      return 'prompt' as const;
    }
  }, []);

  const ensureMicrophonePermission = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setMicPermissionState('unsupported');
      setMicPermissionMessage('Microphone access is not supported in this browser.');
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      setMicPermissionState('granted');
      setMicPermissionMessage('');
      return true;
    } catch (error: any) {
      const errorName = String(error?.name || '').toLowerCase();
      const isDenied = errorName === 'notallowederror' || errorName === 'permissiondeniederror';

      setMicPermissionState(isDenied ? 'denied' : 'prompt');
      setMicPermissionMessage(
        isDenied
          ? 'Microphone access is blocked. Please enable microphone permission from the browser site settings near the address bar, then try again.'
          : 'Unable to access your microphone. Please check microphone permission and try again.',
      );
      return false;
    }
  }, []);

  /* Undo a join that never took. The browser marks the agent joined before
     anything is confirmed, which is what keeps the card responsive; when the
     confirmation never comes, this is what puts it back rather than leaving a
     workspace waiting on a dialer that has never heard of them. */
  const rollBackJoin = useCallback(
    (message: string) => {
      setJoinedCampaignId(null);
      setRosterCampaignId(null);
      setActiveCampaign(null);
      setCampaignContactCards(null);
      /* The ring was never moved, so the browser must not claim it was. */
      clearCampaignRingContact();
      setRingRecordVersion((version) => version + 1);
      handleAlert({ text: message, type: 'error' });
    },
    [setActiveCampaign, setCampaignContactCards, setJoinedCampaignId],
  );

  /* Remember that THIS tab's contact is the one the campaign now rings, so a
     second window can say "you are joined in another tab" instead of offering
     a Join that quietly steals the call. */
  const recordRingHere = useCallback(
    (campaignId: string) => {
      writeCampaignRingContact(campaignId, sipContact);
      setRingRecordVersion((version) => version + 1);
    },
    [sipContact],
  );

  const launchCampaign = async (campaign: any) => {
    const { _id } = campaign || {};

    if (!_id) return;
    if (campaignActionPendingId) return;
    if (joinedCampaignId && joinedCampaignId !== _id) return;

    if (!userDetailsPayload.user_uuid || !userDetailsPayload.company_uuid) {
      handleAlert({
        text: 'Unable to join campaign. User details are missing.',
        type: 'error',
      });
      return;
    }

    setCampaignActionPendingId(_id);
    setActiveCampaign({
      ...campaign,
      selectedCallerId: getRandomCallerId(campaign),
    });
    setJoinedCampaignId(_id);
    setRosterCampaignId(_id);
    socketEventsManager?.emit('campaign-event-logs', {
      campaignDetail: {
        campaignName: campaign?.name,
        campaignId: _id,
        companyId: campaign?.companyId,
      },
      eventType: 'INSERT',
      userDetail: {
        first_name: userDetailsPayload.first_name,
        last_name: userDetailsPayload.last_name,
        email: userDetailsPayload.email,
        extension: userDetailsPayload.extension,
        user_uuid: userDetailsPayload.user_uuid,
        company_uuid: userDetailsPayload.company_uuid,
        domain: userDetailsPayload.domain,
        role: userDetailsPayload.role,
        caller_id: campaign?.callerId,
      },
    });

    /* Predictive and (once the server dials it) progressive: the agent goes
       available in the campaign's queue and waits for the dialer to ring them.
       Preview: the agent pulls records and dials from their own phone. */
    const isPredictiveCampaign = isServerDialed(campaign?.dialMethod);

    if (isPredictiveCampaign) {
      try {
        await makeCallQueueAvailable({
          campaign_uuid: _id,
          status: 'Available',
          state: 'Waiting',
          /* This tab's SIP identity: the queue rings this tab, not every tab
             of the login. launchCampaign has two callers, and only one of
             them (handleJoinCampaign) checks isRegistered first - found
             30 Sep, tracing all eight sip_contact send sites function by
             function after a partial-guard report. Omit rather than send
             empty so this call site is safe regardless of which caller. */
          ...sipContactField(sipContact),
        });
        recordRingHere(_id);
        openDialpad('maxi');
      } catch (error: any) {
        /* This write is what makes the agent callable. It used to be swallowed
           to the console and the dialer opened anyway, so a failed join sat on
           "Waiting for call - connecting you to the next campaign contact"
           forever while the dialer had never heard of the agent. */
        console.error('makeCallQueueAvailable failed for predictive campaign:', errorText(error));
        rollBackJoin(
          `Could not join ${campaign?.name || 'the campaign'}: ${
            error?.response?.data?.error?.message || error?.message || 'the server refused'
          }. Try again.`,
        );
      } finally {
        setCampaignActionPendingId(null);
      }
    } else {
      if (!socketEventsManager) {
        setCampaignActionPendingId(null);
        return;
      }
      /* Inbound: joining is wanting its calls - this person's seat on the
         campaign's queue goes Available (owner, 19 Oct 2026). Best effort: a
         refused write leaves the seat as it was, and the toggle on the card
         shows which. */
      if (modeOf(campaign) === 'Inbound') {
        void makeCallQueueAvailable({
          campaign_uuid: _id,
          status: 'Available',
          state: 'Waiting',
          ...sipContactField(sipContact),
        }).catch((error: any) => console.warn('[campaign] inbound seat not set Available', errorText(error)));
      }

      emitWithAck(
        (onAck) =>
          socketEventsManager.emit(
            'campaign-preview-contact-list',
            {
              body: {
                campaignId: _id,
                user_uuid: userDetailsPayload.user_uuid,
                company_uuid: userDetailsPayload.company_uuid,
                userDetail: userDetailsPayload,
              },
            },
            onAck,
          ),
        {
          what: `join ${campaign?.name || 'the campaign'}`,
          /* The campaign service never reports a failure on this socket - an
             answer arrives or nothing does - so the timeout has to be ours.
             Without it "Joining..." sat on the card for the rest of the shift. */
          onTimeout: (message) => {
            setCampaignActionPendingId(null);
            rollBackJoin(message);
          },
          onAck: (res: any) => {
          const campaignStatus = getCampaignStatus(res);
          if (['COMPLETED', 'COMPLETE', 'PAUSE'].includes(campaignStatus)) {
            socketEventsManager.emit('campaign-event-logs', {
              campaignDetail: {
                campaignName: campaign?.name,
                campaignId: _id,
                companyId: campaign?.companyId,
              },
              eventType: 'DELETE',
              userDetail: {
                first_name: userDetailsPayload.first_name,
                last_name: userDetailsPayload.last_name,
                email: userDetailsPayload.email,
                extension: userDetailsPayload.extension,
                user_uuid: userDetailsPayload.user_uuid,
                company_uuid: userDetailsPayload.company_uuid,
                domain: userDetailsPayload.domain,
                role: userDetailsPayload.role,
                caller_id: campaign?.callerId,
              },
            });
            setActiveCampaign(null);
            setJoinedCampaignId(null);
            setCampaignContactCards(null);
            setCampaignActionPendingId(null);
            handleAlert({
              text:
                campaignStatus === 'PAUSE'
                  ? 'Campaign has been paused.'
                  : 'Campaign has been completed. No more contacts are available.',
              type: campaignStatus === 'PAUSE' ? 'info' : 'success',
            });
            return;
          }

            setActiveCampaign((prev: any) => ({ ...prev, manualStatus: campaignStatus }));
            const rows = getCampaignRows(res);
            setCampaignContactCards(rows);
            /* A preview campaign hands records to this tab, so this tab is the
               one working it; the other windows must say so. */
            recordRingHere(_id);
            openDialpad('maxi');
            setCampaignActionPendingId(null);
          },
        },
      );
    }
  };

  const handleMicPermissionConfirm = useCallback(async () => {
    if (!pendingCampaign) return;

    setMicPermissionMessage('');
    const currentPermissionState = await getMicrophonePermissionState();
    setMicPermissionState(currentPermissionState);

    if (currentPermissionState === 'denied') {
      setMicPermissionMessage(
        'Microphone access is blocked. Please click the site settings icon near the address bar, allow microphone access for this site, then click the button again.',
      );
      return;
    }

    const hasPermission = await ensureMicrophonePermission();
    if (!hasPermission) return;

    setMicPermissionDialogOpen(false);
    await launchCampaign(pendingCampaign);
    setPendingCampaign(null);
  }, [ensureMicrophonePermission, getMicrophonePermissionState, launchCampaign, pendingCampaign]);

  /**
   * Move the ring to this tab, deliberately.
   *
   * Joining is per browser tab: the join writes this tab's SIP contact onto
   * the agent's row and the queue script rings that contact only. So a second
   * tab pressing "Join" does not add itself, it takes the call away from the
   * first tab, which then waits for a call that rings somewhere else - the
   * condition behind the 12 Sep dropped-customer blocker. The card therefore
   * never offers a bare Join to somebody who is already joined; it offers
   * this, and says what it does.
   */
  const handleRingThisTab = async (campaign: any) => {
    const { _id } = campaign || {};
    if (!_id || campaignActionPendingId) return;
    if (!isRegistered || !sipContact) {
      handleAlert({
        text: 'This window is not registered for calls yet. Wait for the phone to connect, then try again.',
        type: 'warning',
      });
      return;
    }

    setCampaignActionPendingId(_id);
    forgetCampaignLeft(_id);
    forgetCampaignStartedByMe(_id);
    setAutoJoinedCampaignId(null);
    try {
      if (isServerDialed(campaign?.dialMethod)) {
        await makeCallQueueAvailable({
          campaign_uuid: _id,
          status: 'Available',
          state: 'Waiting',
          sip_contact: sipContact,
        });
      }
      recordRingHere(_id);
      setJoinedCampaignId(_id);
      setRosterCampaignId(_id);
      setActiveCampaign((prev: any) =>
        String(prev?._id || '') === String(_id)
          ? prev
          : { ...campaign, selectedCallerId: getRandomCallerId(campaign) },
      );
      handleAlert({ text: 'Campaign calls now ring this window.', type: 'success' });
      openDialpad('maxi');
    } catch (error: any) {
      handleAlert({
        text: `Could not move the ring to this window: ${
          error?.response?.data?.error?.message || error?.message || 'the server refused'
        }.`,
        type: 'error',
      });
    } finally {
      setCampaignActionPendingId(null);
    }
  };

  /* The window the agent is looking at takes the ring by itself - the same
     move as "Ring this tab instead", made when this window has been the
     elected owner for a moment and the ring points elsewhere. Quiet: no
     toast, no dialer thrown open. Rule in lib/ring-claim.ts. */
  const ownedSinceRef = useRef<number>(0);
  const claimingRef = useRef(false);
  useEffect(() => {
    if (!ownsRing) {
      ownedSinceRef.current = 0;
      return;
    }
    if (!ownedSinceRef.current) ownedSinceRef.current = Date.now();
    const hasLiveCall = Object.values(sessions || {}).some((sessionItem: any) => {
      const status = String(sessionItem?.status || '').toLowerCase();
      return Boolean(status) && !['ended', 'failed'].includes(status);
    });
    const decision = decideRingClaim({
      ownsRing,
      ownedForMs: Date.now() - ownedSinceRef.current,
      ringRecord: browserRing,
      sipContact: String(sipContact || ''),
      isRegistered: Boolean(isRegistered),
      hasLiveCall,
    });
    if (!decision.claim || claimingRef.current || campaignActionPendingId) return;
    const campaign = (campaignList as any[]).find((row: any) => String(row?._id || '') === decision.campaignId);
    claimingRef.current = true;
    (async () => {
      try {
        if (!campaign || isServerDialed(campaign?.dialMethod)) {
          await makeCallQueueAvailable({
            campaign_uuid: decision.campaignId,
            status: 'Available',
            state: 'Waiting',
            sip_contact: sipContact,
          });
        }
        recordRingHere(decision.campaignId);
        if (String(joinedCampaignId || '') !== decision.campaignId) {
          setJoinedCampaignId(decision.campaignId);
          setRosterCampaignId(decision.campaignId);
          if (campaign) setActiveCampaign({ ...campaign, selectedCallerId: getRandomCallerId(campaign) });
        }
        console.log(`[campaign] this window took the ring for ${decision.campaignId} (${sipContact})`);
      } catch (error) {
        console.error('[campaign] could not move the ring to this window', errorText(error));
      } finally {
        claimingRef.current = false;
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownsRing, tabsVersion, browserRing.campaignId, browserRing.contact, sipContact, isRegistered, sessions, campaignActionPendingId]);

  const handleJoinCampaign = async (campaign: any, options: { replacing?: boolean } = {}) => {
    if (joinedCampaignId === campaign?._id || campaignActionPendingId) return;
    /* A switch has already left the other campaign; the state that says so has
       not re-rendered yet, so this guard would refuse the join that the agent
       explicitly asked for. */
    if (!options.replacing && joinedCampaignId && joinedCampaignId !== campaign?._id) return;

    /* Pressing Join withdraws an earlier Leave, and the campaign is theirs by
       hand from here on - the card stops saying it joined them. */
    forgetCampaignLeft(campaign?._id);
    forgetCampaignStartedByMe(campaign?._id);
    autoJoinAttemptedRef.current.delete(String(campaign?._id || ''));
    setAutoJoinedCampaignId(null);

    if (!isRegistered) {
      handleAlert({
        text: 'You are not registered to start the campaign',
        type: 'warning',
      });
      return;
    }

    if (campaign?.campaignStatus !== CAMPAIGN_STATUS_CONST.PROCESSING) return;

    const currentPermissionState = await getMicrophonePermissionState();
    setMicPermissionState(currentPermissionState);

    if (currentPermissionState === 'granted') {
      await launchCampaign(campaign);
      return;
    }

    setPendingCampaign(campaign);
    setMicPermissionDialogOpen(true);
  };

  useEffect(() => {
    if (!micPermissionDialogOpen) {
      setMicPermissionMessage('');
      return;
    }

    void getMicrophonePermissionState().then((state) => {
      setMicPermissionState(state);
      if (state === 'denied') {
        setMicPermissionMessage(
          'Microphone access is currently blocked for this site. Enable it from the browser site settings near the address bar.',
        );
      } else if (state === 'unsupported') {
        setMicPermissionMessage('Microphone access is not supported in this browser.');
      } else {
        setMicPermissionMessage('');
      }
    });
  }, [getMicrophonePermissionState, micPermissionDialogOpen]);

  const handleLeaveCampaign = async (campaign: any) => {
    const { _id } = campaign || {};
    /* Leave must work from whichever window the card says "Joined" in. The
       card reads the join from this window, the browser's ring record and
       the server's roster; the guard here read only this window, so a
       campaign joined from another window showed a Leave button that did
       nothing (owner, 14 Sep: "it won't let any agent leave"). */
    const joinedSomewhere =
      Boolean(_id) &&
      [joinedCampaignId, rosterCampaignId, browserRing.campaignId].some(
        (value) => String(value || '').trim() === String(_id).trim(),
      );
    if (!_id || !joinedSomewhere) return;
    if (campaignActionPendingId) return;

    const hasActiveCallForThisCampaign = Object.values(sessions || {}).some((sessionItem) => {
      const sessionCampaignId = getSessionCampaignId(sessionItem);
      return Boolean(sessionCampaignId && sessionCampaignId === _id);
    });

    if (hasActiveCallForThisCampaign) {
      handleAlert({
        text: 'There is an active call going on. Disposition the call first.',
        type: 'error',
      });
      return;
    }

    setCampaignActionPendingId(_id);
    /* Leaving is a decision, and it has to survive the next render: without
       this the screen would join the agent straight back, which is the worst
       possible answer to somebody pressing Leave. It is forgotten when they
       press Join, or when they go off duty and come back. */
    rememberCampaignLeft(_id);
    setAutoJoinedCampaignId((current) => (current === _id ? null : current));
    autoJoinAttemptedRef.current.add(_id);
    socketEventsManager?.emit('campaign-event-logs', {
      campaignDetail: {
        campaignName: campaign?.name,
        campaignId: _id,
        companyId: campaign?.companyId,
      },
      eventType: 'DELETE',
      userDetail: {
        first_name: userDetailsPayload.first_name,
        last_name: userDetailsPayload.last_name,
        email: userDetailsPayload.email,
        extension: userDetailsPayload.extension,
        user_uuid: userDetailsPayload.user_uuid,
        company_uuid: userDetailsPayload.company_uuid,
        domain: userDetailsPayload.domain,
        role: userDetailsPayload.role,
        caller_id: campaign?.callerId,
      },
    });
    const isPredictiveCampaign = isServerDialed(campaign?.dialMethod);
    /* Inbound: leaving stops its calls reaching this person - their seat on
       the campaign's queue goes On Break; duty and other queues are untouched. */
    if (modeOf(campaign) === 'Inbound') {
      void makeCallQueueAvailable({ campaign_uuid: _id, status: 'On Break', state: 'Idle' }).catch((error: any) =>
        console.warn('[campaign] inbound seat not paused on leave', errorText(error)),
      );
    }

    /* Leaving a campaign is not a break: the leave event below is what the
       engine reads, and the person's duty on every queue stays as it is.
       (isPredictiveCampaign is still read above for the other branches.) */
    void isPredictiveCampaign;
    try {
      /* nothing to write before the leave event */
    } finally {
      startCampaignClearingTimer();
      setJoinedCampaignId(null);
      setRosterCampaignId(null);
      setActiveCampaign(null);
      setCampaignContactCards(null);
      setCampaignActionPendingId(null);
      clearCampaignRingContact();
      setRingRecordVersion((version) => version + 1);
    }
  };

  /**
   * Move the ring from whatever campaign holds this person onto this one.
   *
   * Before this, a card for a campaign the agent was not on rendered NO button
   * at all - just the sentence "You are working another campaign. Leave it
   * first to join this one." The owner hit it on three cards at once while off
   * duty and working none of them, because a single claim on a fourth campaign
   * silences every other card. Leaving and joining are the same two calls the
   * agent would have made by hand; doing them in one press is the whole fix.
   */
  const handleSwitchCampaign = async (campaign: any) => {
    if (!campaign?._id || campaignActionPendingId) return;

    const heldId = String(joinedCampaignId || browserRing.campaignId || '').trim();
    const held = campaignList.find((row: any) => String(row?._id || '').trim() === heldId);

    if (held) {
      await handleLeaveCampaign(held);
    } else if (heldId) {
      /* The campaign holding the ring is not one this agent can see any more -
         a deleted or finished one. There is nothing to leave on the server, so
         drop the local claim rather than refusing the switch. */
      setJoinedCampaignId(null);
      setRosterCampaignId(null);
      setActiveCampaign(null);
      clearCampaignRingContact();
      setRingRecordVersion((version) => version + 1);
    }

    await handleJoinCampaign(campaign, { replacing: true });
  };

  /* ── joining by itself ───────────────────────────────────────────────────
     Membership plus being on duty is what makes an agent available; there is
     no separate join step to wait for. The owner put it plainly: "we assigned
     the agent, so as soon as the campaign is signed he should automatically
     join if he is signed in; if he doesn't sign in that is a loss for
     business." The rules live in lib/campaign-auto-join.ts so they can be
     read and tested without a browser. */

  /* The microphone cannot be asked for without a gesture, so an auto-join
     only happens when it has already been granted; otherwise the card keeps
     its Join button, which can ask. */
  useEffect(() => {
    let cancelled = false;
    void getMicrophonePermissionState().then((state) => {
      if (!cancelled) setMicrophoneGranted(state === 'granted');
    });
    return () => {
      cancelled = true;
    };
  }, [getMicrophonePermissionState, micPermissionState, myDuty?.duty]);

  /* Quieter than launchCampaign: no microphone dialog (there is no gesture to
     hang one on), no dialer thrown open over whatever the agent is doing, and
     no red alert if the write fails - the agent did not ask for this, so a
     failure puts the card back and says so in the console only. */
  const runAutoJoin = useCallback(
    async (campaign: any) => {
      const campaignId = String(campaign?._id || '').trim();
      if (!campaignId) return;
      autoJoinAttemptedRef.current.add(campaignId);
      setCampaignActionPendingId(campaignId);
      setActiveCampaign({ ...campaign, selectedCallerId: getRandomCallerId(campaign) });
      setJoinedCampaignId(campaignId);
      setRosterCampaignId(campaignId);
      try {
        try {
          await makeCallQueueAvailable({
            campaign_uuid: campaignId,
            status: 'Available',
            state: 'Waiting',
            /* This tab's SIP identity: the elected window, and only it. */
            sip_contact: sipContact,
          });
        } catch (error) {
          /* A preview campaign may have no queue at all - the engine counts
             its members from their sessions instead - so "Queue not found"
             is not a failed join there. A server-dialled campaign cannot
             ring somebody who is not Available on its queue, so for it the
             write has to succeed. */
          if (isServerDialed(campaign?.dialMethod)) throw error;
          console.warn('[campaign] preview join: queue status not written', errorText(error));
        }
        recordRingHere(campaignId);
        setAutoJoinedCampaignId(campaignId);
        /* Told after the write, not before: the roster is what the supervisor
           board reads, and it must not show an agent the dialer cannot ring. */
        socketEventsManager?.emit('campaign-event-logs', {
          campaignDetail: {
            campaignName: campaign?.name,
            campaignId,
            companyId: campaign?.companyId,
          },
          eventType: 'INSERT',
          userDetail: { ...userDetailsPayload, caller_id: campaign?.callerId },
        });
      } catch (error) {
        console.error('[campaign] could not join automatically', errorText(error));
        setJoinedCampaignId(null);
        setRosterCampaignId(null);
        setActiveCampaign(null);
        setAutoJoinedCampaignId(null);
        clearCampaignRingContact();
        setRingRecordVersion((version) => version + 1);
      } finally {
        setCampaignActionPendingId(null);
      }
    },
    [
      recordRingHere,
      setActiveCampaign,
      setJoinedCampaignId,
      sipContact,
      socketEventsManager,
      userDetailsPayload,
    ],
  );

  useEffect(() => {
    if (!ownsRing) return;
    if (isCampaignListLoading || campaignActionPendingId) return;
    /* A call, or the wrap-up panel that outlives it, both leave a session on
       the dialpad; neither is a moment to promise the picker a free agent. */
    const isBusy = Object.keys(sessions || {}).length > 0;
    const picked = pickAutoJoinCampaign(campaignList as any[], (campaign: any) =>
      autoJoinDecision({
        campaign,
        userUuid: userDetailsPayload.user_uuid,
        isServerDialled: isServerDialed(campaign?.dialMethod),
        duty: (myDuty?.duty as any) || '',
        /* Any tab of this browser being joined counts: the ring is one
           value, and a tab that became visible must not steal it from the
           tab that is actually working the campaign. Moving it is a
           deliberate act ("Ring this tab instead"), never an automatic one. */
        joinedCampaignId: joinedCampaignId || browserRing.campaignId,
        isBusy,
        isRegistered,
        hasSipContact: Boolean(sipContact),
        microphoneGranted,
        leftByHand: hasCampaignLeft(campaign?._id),
        startedByMe: wasCampaignStartedByMe(campaign?._id),
        ownsRing,
      }),
    );
    if (!picked) return;
    const campaignId = String((picked.campaign as any)?._id || '');
    if (!campaignId || autoJoinAttemptedRef.current.has(campaignId)) return;
    void runAutoJoin(picked.campaign);
  }, [
    browserRing.campaignId,
    campaignActionPendingId,
    campaignList,
    isCampaignListLoading,
    isRegistered,
    joinedCampaignId,
    microphoneGranted,
    myDuty?.duty,
    ownsRing,
    runAutoJoin,
    sessions,
    sipContact,
    userDetailsPayload.user_uuid,
  ]);

  /* Ending the shift leaves (a break does not); coming back on duty re-joins - including a
     campaign the agent had deliberately left, because ending a shift is how
     a person says "start again tomorrow". Only what this screen joined by
     itself is dropped: a campaign the agent chose to join is theirs, and duty
     already stops the picker offering calls either way. */
  const previousDutyRef = useRef<string | null>(null);
  useEffect(() => {
    const duty = String(myDuty?.duty || '');
    if (!duty || previousDutyRef.current === duty) return;
    const previous = previousDutyRef.current;
    previousDutyRef.current = duty;
    /* First sight of the row is not a change: a reload must not wipe a Leave
       the agent made a minute ago. */
    if (previous === null) return;

    if (duty === 'on_duty') {
      clearCampaignLeftMarks();
      clearCampaignStartedMarks();
      autoJoinAttemptedRef.current.clear();
      setRingRecordVersion((version) => version + 1);
      return;
    }

    /* A break is not a leave: the agent stays on the campaign screen, on
       break, with their place in the team kept (prototype "You're on a
       break"). Pressing Break used to run the leave below, which cleared the
       joined campaign and dropped the agent onto the plain dialer. Only
       ending the shift leaves. */
    if (duty !== 'off_duty') return;
    if (!autoJoinedCampaignId || joinedCampaignId !== autoJoinedCampaignId) return;
    if (Object.keys(sessions || {}).length) return;
    const campaign =
      (campaignList as any[]).find(
        (row: any) => String(row?._id || '') === autoJoinedCampaignId,
      ) || activeCampaign;
    if (!campaign) return;
    setAutoJoinedCampaignId(null);
    void handleLeaveCampaign(campaign);
    /* handleLeaveCampaign and the campaign list are re-created on every
       render, so they are deliberately not dependencies: this effect is about
       one thing changing, the duty. */
  }, [myDuty?.duty]);

  /* ── what the screen draws ─────────────────────────────────────────────── */

  const isAgent = access.isAgent;
  const myDutyNow: DutyNow =
    myDuty?.duty === 'on_duty'
      ? 'on'
      : myDuty?.duty === 'on_break'
        ? 'break'
        : myDuty?.duty === 'off_duty'
          ? 'off'
          : 'unknown';
  /* Only a duty the server has actually reported refuses a join; a person
     with no duty row (no queue membership yet) keeps the Join they had. */
  const dutyRefusal = myDutyNow === 'break' || myDutyNow === 'off' ? OFF_DUTY_REASON : '';
  const hasActionPending = Boolean(campaignActionPendingId);

  /* ringRecordVersion and boardClock are read so the cards re-render when
     another tab takes the ring and when the live board ages; their values
     are not used. */
  void ringRecordVersion;
  void boardClock;
  const heldCampaignName = (campaignList as any[]).find(
    (row: any) =>
      String(row?._id || '').trim() === String(joinedCampaignId || browserRing.campaignId || '').trim(),
  )?.name;
  const joinById = new Map<string, ReturnType<typeof describeCampaignJoin>>();
  (campaignList as any[]).forEach((campaign: any) => {
    joinById.set(
      String(campaign?._id || ''),
      describeCampaignJoin({
        campaignId: campaign?._id,
        joinedCampaignId,
        rosterCampaignId: rosterCampaignId || browserRing.campaignId,
        lastJoinedContact: readCampaignRingContact(campaign?._id),
        myContact: sipContact,
        isPending: campaignActionPendingId === campaign?._id,
        otherCampaignName: heldCampaignName,
      }),
    );
  });
  const joinedCampaign: any =
    (campaignList as any[]).find((campaign: any) => joinById.get(String(campaign?._id || ''))?.isJoined) ||
    null;
  const joinedJoin = joinedCampaign ? joinById.get(String(joinedCampaign._id || '')) : null;
  const activityFor = (campaign: any) =>
    describeCampaignActivity({
      live: liveStats,
      campaignId: campaign?._id,
      myExtension: userDetailsPayload.extension,
    });

  /* Opening the dialer has to say WHICH campaign. "Joined" can come from the
     roster while this tab's own campaign state is empty - after a reload, or
     a second window - so the session is restored from the card's own
     campaign, exactly as joining does, before the dialer opens. */
  const openDialerFor = (campaign: any) => {
    const id = String(campaign?._id || '').trim();
    if (id) setJoinedCampaignId(id);
    setActiveCampaign({ ...campaign, selectedCallerId: getRandomCallerId(campaign) });
    openDialpad('maxi');
  };

  /* Running campaigns this person can see but is not on: the owner sees
     every one, a supervisor the ones the company list returns to them. */
  const overseeRows: any[] = useMemo(() => {
    if (isAgent) return [];
    const mine = new Set(workableCampaignIds);
    return (companyCampaigns.rows || []).filter(
      (row: any) =>
        campaignState(row?.campaignStatus) === 'run' &&
        !mine.has(String(row?._id || '').trim()) &&
        !isCampaignMember(row, userDetailsPayload.user_uuid),
    );
  }, [companyCampaigns, isAgent, userDetailsPayload.user_uuid, workableCampaignIds]);
  const OVERSEE_SHOWN = 12;
  /* "Take calls here": a supervisor puts themselves on a running campaign's
     team (campaign-api members/join-self, MCM_CAMPAIGN_TEAM_LEADS_V1). The
     campaign then appears above with its Join button. */
  const [takingCallsId, setTakingCallsId] = useState<string | null>(null);
  const takeCallsHere = async (row: any) => {
    const id = String(row?._id || '');
    if (!id || takingCallsId) return;
    setTakingCallsId(id);
    try {
      await joinCampaignTeam({ campaignId: id });
      handleAlert({
        text: `You're on the ${row?.name || 'campaign'} team now. Press Join on it to start taking its calls.`,
        type: 'success',
      });
      queryClient.invalidateQueries({ queryKey: ['getRunningCampaignsList'] });
      queryClient.invalidateQueries({ queryKey: ['assignedCampaignsNotRunning'] });
    } catch (error: any) {
      handleAlert({ text: serverRefusal(error, 'Could not add you to the team.', TEAM_LEADS_UPDATE), type: 'error' });
    } finally {
      setTakingCallsId(null);
    }
  };
  const overseeShown = overseeRows.slice(0, OVERSEE_SHOWN);
  const overseeAnalytics = useQueries({
    queries: overseeShown.map((row: any) => ({
      queryKey: ['workspaceOverseeAnalytics', String(row?._id || '')],
      queryFn: () => campaignAnalytics({ campaignId: String(row?._id || '') }),
      select: (res: any) => res?.data?.data?.result ?? null,
      staleTime: 60 * 1000,
      refetchInterval: 60 * 1000,
      retry: 0,
    })),
  });
  /* This person's own figures for today, per campaign (the "My results" source). */
  const myFigures = useMyCampaignFigures(userDetailsPayload.user_uuid, true);
  /* The park lot: the count on "Pick up a parked call", and the dialog's rows. */
  const parked = useParkedCalls(parkOpen);
  const watchRefusal = access.can('monitor') && access.can('list') ? '' : access.why('monitor') || access.why('list');

  const figuresRow = (
    analytics: any,
    state: 'loading' | 'none' | 'ready',
    refresh?: { busy: boolean; onClick: () => void },
  ) => {
    const refreshBtn = refresh ? (
      <button
        type="button"
        className="cx-ws-refresh"
        disabled={refresh.busy}
        onClick={refresh.onClick}
        title="Read the numbers again"
        aria-label="Read the numbers again"
      >
        {refresh.busy ? <Loader2 className="cx-ws-spin" aria-hidden="true" /> : <RefreshCcw aria-hidden="true" />}
      </button>
    ) : null;
    if (state !== 'ready' || !analytics) {
      return (
        <div className="cx-ws-figs-note">
          <span>{state === 'loading' ? 'Reading its numbers…' : 'No numbers recorded yet'}</span>
          {refreshBtn}
        </div>
      );
    }
    const f = campaignFigures(analytics);
    return (
      <>
        <div className="mine">
          <div>
            <b>{fmtNum(f.answered)}</b>
            <span>Answered</span>
          </div>
          <div>
            <b>{fmtNum(f.noAnswer)}</b>
            <span>No answer</span>
          </div>
          <div>
            <b>{fmtNum(f.left)}</b>
            <span>Left</span>
          </div>
        </div>
        <div className="cx-ws-figs-note">
          <span>Whole campaign · {fmtNum(f.leads)} leads</span>
          {refreshBtn}
        </div>
      </>
    );
  };

  /* A card for a campaign this person is on: their OWN reached calls, talk
     time and wrap-up today, with the whole campaign's remaining leads as a
     quiet line under it. */
  const myFiguresRow = (
    campaignId: string,
    analytics: any,
    state: 'loading' | 'none' | 'ready',
    refresh: { busy: boolean; onClick: () => void },
  ) => {
    if (myFigures.isError) return figuresRow(analytics, state, refresh);
    if (myFigures.isPending) {
      return (
        <div className="cx-ws-figs-note">
          <span>Reading your numbers…</span>
        </div>
      );
    }
    const mine = myFigures.byId.get(campaignId);
    const f = analytics ? campaignFigures(analytics) : null;
    return (
      <>
        <div className="mine">
          <div>
            <b>{fmtNum(mine?.reached ?? 0)}</b>
            <span>Reached</span>
          </div>
          <div>
            <b>{mine?.talkText ?? '0:00'}</b>
            <span>Talk time</span>
          </div>
          <div>
            <b>{mine?.wrapText ?? '0:00'}</b>
            <span>Wrap-up</span>
          </div>
        </div>
        <div className="cx-ws-figs-note">
          <span>
            Yours today
            {f ? ` · whole campaign: ${fmtNum(f.left)} left of ${fmtNum(f.leads)}` : ''}
          </span>
          <button
            type="button"
            className="cx-ws-refresh"
            disabled={refresh.busy}
            onClick={refresh.onClick}
            title="Read the numbers again"
            aria-label="Read the numbers again"
          >
            {refresh.busy ? <Loader2 className="cx-ws-spin" aria-hidden="true" /> : <RefreshCcw aria-hidden="true" />}
          </button>
        </div>
      </>
    );
  };

  /* A running campaign this person watches but is not on: the campaign's
     calls, how many reached someone, and what is left. */
  const overseeFiguresRow = (analytics: any, state: 'loading' | 'none') => {
    if (!analytics) {
      return (
        <div className="cx-ws-figs-note">
          <span>{state === 'loading' ? 'Reading its numbers…' : 'No numbers recorded yet'}</span>
        </div>
      );
    }
    const f = campaignFigures(analytics);
    return (
      <div className="mine">
        <div>
          <b>{fmtNum(f.calls)}</b>
          <span>Calls</span>
        </div>
        <div>
          <b>{fmtNum(f.answered)}</b>
          <span>Reached</span>
        </div>
        <div>
          <b>{fmtNum(f.left)}</b>
          <span>Left</span>
        </div>
      </div>
    );
  };

  const runningCard = (campaign: any) => {
    const id = String(campaign?._id || '');
    const join = joinById.get(id);
    if (!join) return null;
    const mode = modeOf(campaign);
    const name = String(campaign?.name || 'Untitled campaign');
    const isActionPending = campaignActionPendingId === campaign?._id;
    const activity = join.isJoined ? activityFor(campaign) : null;
    const members = Array.isArray(campaign?.members) ? campaign.members.length : 0;
    const busy = Boolean(refreshingCampaignIds[id]);
    const analytics = campaignAnalyticsMap[id];
    return (
      <div key={id} className={`cx-cc cx-ws-cc${join.isJoined ? ' is-here' : ''}`}>
        <div className="top">
          <div style={{ minWidth: 0 }}>
            <b className="cx-ws-cname" title={name}>
              {name}
            </b>
            <span>
              <ModeChip mode={mode} hi />
              {members ? ` · ${members} on its team` : ''}
            </span>
          </div>
          <StatePill state="run" />
        </div>
        <div className="what">
          {activity?.headline ? (
            <span className={`cx-ws-live ${activity.tone}`}>
              {activity.tone === 'idle' ? null : <i aria-hidden="true" />}
              {activity.headline}
            </span>
          ) : (
            runningSentence(mode, myDutyNow)
          )}
          {activity?.detail ? <small>{activity.detail}</small> : null}
          {join.note ? <small className="warn">{join.note}</small> : null}
          {autoJoinedCampaignId === campaign?._id && join.ringsHere ? (
            <small className="ok">Joined automatically — you are on duty</small>
          ) : null}
        </div>

        {myFiguresRow(id, analytics, analytics ? 'ready' : busy || !analyticsTried[id] ? 'loading' : 'none', {
          busy,
          onClick: () => refreshCampaignAnalytics(id),
        })}
        <div className="open">
          {join.isJoined ? (
            <>
              {join.action === 'ring_here' ? (
                <Btn small icon={BellRing} disabled={hasActionPending} onClick={() => handleRingThisTab(campaign)}>
                  {isActionPending ? 'Moving the ring…' : 'Ring this tab instead'}
                </Btn>
              ) : (
                <span className="cx-ws-here">
                  <Check aria-hidden="true" />
                  You are here
                </span>
              )}
              <Btn small disabled={hasActionPending} onClick={() => setLeaveRequest(campaign)}>
                {isActionPending ? 'Leaving…' : 'Leave…'}
              </Btn>
            </>
          ) : join.state === 'joined_other_campaign' ? (
            <Btn
              icon={ArrowLeftRight}
              reason={dutyRefusal}
              disabled={hasActionPending}
              title={`Leave ${heldCampaignName || 'your campaign'} and come here instead`}
              onClick={() => setJoinModeRequest({ campaign, switching: true })}
            >
              {isActionPending ? 'Switching…' : 'Switch here'}
            </Btn>
          ) : (
            <Btn
              tone="primary"
              icon={Phone}
              reason={dutyRefusal}
              disabled={hasActionPending || join.action !== 'join'}
              onClick={() => setJoinModeRequest({ campaign, switching: false })}
            >
              {join.action === 'join' ? 'Join' : join.buttonLabel}
            </Btn>
          )}
        </div>
      </div>
    );
  };

  const restingCard = (row: { campaign: any; state: string; label: string }) => {
    const campaign: any = row.campaign;
    const mode = modeOf(campaign);
    const state = campaignState(campaign?.campaignStatus, { isInbound: mode === 'Inbound' });
    const words = restingWords(state);
    const name = String(campaign?.name || 'Untitled campaign');
    const members = Array.isArray(campaign?.members) ? campaign.members.length : 0;
    return (
      <div key={String(campaign?._id || name)} className="cx-cc cx-ws-cc is-resting">
        <div className="top">
          <div style={{ minWidth: 0 }}>
            <b className="cx-ws-cname" title={name}>
              {name}
            </b>
            <span>
              <ModeChip mode={mode} hi />
              {members ? ` · ${members} on its team` : ''}
            </span>
          </div>
          <StatePill state={state} />
        </div>
        <div className="what">{words.what}</div>
        <div className="open">
          <Btn icon={Lock} reason={words.why}>
            {words.lock}
          </Btn>
        </div>
      </div>
    );
  };

  const phonePill = (
    <span className={`cx-ws-phone ${isRegistered ? 'ok' : 'warn'}`}>
      <Phone aria-hidden="true" />
      {isRegistered ? 'Your phone is connected' : 'Your phone is not connected yet'}
    </span>
  );
  const joinFoot = (
    <div className="cx-ws-jfoot">
      <button type="button" className="cx-ws-lnk" onClick={() => setParkOpen(true)}>
        <Inbox aria-hidden="true" />
        Pick up a parked call
        {parked.rows.length ? <span className="cx-ws-n2">{parked.rows.length}</span> : null}
      </button>
      {phonePill}
    </div>
  );

  const joinedMode = joinedCampaign ? modeOf(joinedCampaign) : null;
  const JoinedIcon = joinedMode ? modeIcon(joinedMode) : LayoutGrid;
  const joinedActivity = joinedCampaign ? activityFor(joinedCampaign) : null;
  const joinCard =
    joinedCampaign && joinedMode && joinedJoin ? (
      <div className="cx-card cx-ws-join on">
        <div className="cx-ws-jrow">
          <span className="cx-ws-jic">
            <JoinedIcon aria-hidden="true" />
          </span>
          <div className="cx-ws-jtx">
            <p className="cx-ws-eb">You are working on</p>
            <b title={String(joinedCampaign?.name || '')}>{joinedCampaign?.name || 'Untitled campaign'}</b>
            <span>{MODE_HOW[joinedMode]}</span>
            {joinedActivity?.headline ? (
              <span className={`cx-ws-live ${joinedActivity.tone}`}>
                {joinedActivity.tone === 'idle' ? null : <i aria-hidden="true" />}
                {joinedActivity.headline}
                {joinedActivity.detail ? ` — ${joinedActivity.detail}` : ''}
              </span>
            ) : null}
            {joinedJoin.note ? <span className="cx-ws-warnline">{joinedJoin.note}</span> : null}
          </div>
          {!myFigures.isPending && !myFigures.isError ? (
            <div className="cx-ws-jstats" title="Your own figures for this campaign today">
              <div>
                <b>{fmtNum(myFigures.byId.get(String(joinedCampaign?._id || ''))?.reached ?? 0)}</b>
                <span>Connects</span>
              </div>
              <div>
                <b>{myFigures.byId.get(String(joinedCampaign?._id || ''))?.talkText ?? '0:00'}</b>
                <span>Talk time</span>
              </div>
            </div>
          ) : null}
          <div className="cx-ws-jact">
            {joinedJoin.action === 'ring_here' ? (
              <Btn icon={BellRing} disabled={hasActionPending} onClick={() => handleRingThisTab(joinedCampaign)}>
                {campaignActionPendingId === joinedCampaign?._id ? 'Moving the ring…' : 'Ring this tab instead'}
              </Btn>
            ) : null}
            <Btn tone="primary" icon={JoinedIcon} onClick={() => openDialerFor(joinedCampaign)}>
              Continue {MODE_VERB[joinedMode]}
            </Btn>
            <Btn disabled={hasActionPending} onClick={() => setLeaveRequest(joinedCampaign)}>
              {campaignActionPendingId === joinedCampaign?._id ? 'Leaving…' : 'Leave…'}
            </Btn>
          </div>
        </div>
        {joinFoot}
      </div>
    ) : (
      <div className="cx-card cx-ws-join">
        <div className="cx-ws-jrow">
          <span className="cx-ws-jic">
            <LayoutGrid aria-hidden="true" />
          </span>
          <div className="cx-ws-jtx">
            <p className="cx-ws-eb">Not on a campaign</p>
            <b>Pick a campaign to start</b>
            <span>
              {dutyRefusal
                ? 'Go on duty first, then join one of your campaigns below.'
                : 'Join one of your campaigns below. You work one campaign at a time.'}
            </span>
          </div>
        </div>
        {joinFoot}
      </div>
    );

  const dutyLine =
    myDutyNow === 'break' || myDutyNow === 'off' ? (
      <Notice icon={myDutyNow === 'break' ? Coffee : Power}>
        <b>
          {myDutyNow === 'break'
            ? `You're on a break${myDuty?.reason ? ` — ${myDuty.reason}` : ''}.`
            : "You're off duty."}
        </b>{' '}
        No campaign calls reach you until you go back on duty — use the duty button at the top of this page.
      </Notice>
    ) : null;

  /* Closed, as the prototype has it, unless nothing is running - then the
     assigned campaigns are all there is to show. */
  const notRunningOpen = showNotRunning ?? !campaignList?.length;
  const runningShown = ((campaignList as any[]) || []).filter((campaign) => fitsTab(activeTab, campaign));
  const restShown = activeTab === 'running-campaign' ? [] : assignedNotRunning.filter((campaign: any) => fitsTab(activeTab, campaign));
  const tabCount = (tab: TabKey): number | null => {
    if (tab === 'assigned-queues') return null;
    const running = ((campaignList as any[]) || []).filter((campaign) => fitsTab(tab, campaign)).length;
    if (tab === 'running-campaign') return running;
    return running + assignedNotRunning.filter((campaign: any) => fitsTab(tab, campaign)).length;
  };
  const tabIcon = (tab: TabKey) =>
    tab === 'inbound-campaigns' ? Inbox : tab === 'outbound-campaigns' ? Phone : tab === 'running-campaign' ? Play : LayoutGrid;
  const emptyKind =
    activeTab === 'inbound-campaigns' ? 'inbound ' : activeTab === 'outbound-campaigns' ? 'outbound ' : '';

  const runningBody = isCampaignListLoading ? (
    <div className="cx-ws-loading">
      <Loader variant="blue" />
    </div>
  ) : (
    <>
      <p className="cx-ws-wnote">One of each kind · you work one at a time</p>
      {runningShown.length ? (
        <div className="cx-cards">{runningShown.map(runningCard)}</div>
      ) : (
        <div className="cx-wempty">
          <Pause aria-hidden="true" />
          <b>{`No ${emptyKind}campaign is running for you right now`}</b>
          <span>
            {restShown.length
              ? 'The campaigns you are assigned to are listed below, with the state each one is in.'
              : activeTab === 'running-campaign' && assignedNotRunning.length
                ? 'The campaigns you are assigned to are under All Campaigns, with the state each one is in.'
                : emptyKind && (campaignList?.length || assignedNotRunning.length)
                  ? `You aren't on any ${emptyKind}campaign's team.`
                  : "You aren't on any campaign's team yet. When a supervisor adds you, the campaign appears here."}
          </span>
        </div>
      )}

      {/* Assigned, but not something the agent can work yet. These were once
          hidden entirely - the list asked the server only for PROCESSING
          campaigns - so an owner who assigned himself to a campaign he had
          not started saw an empty workspace and reported it as a bug. They
          are shown plainly, with a locked button that says why. */}
      {restShown.length ? (
        <>
          <button
            type="button"
            className="cx-ws-acc"
            aria-expanded={notRunningOpen}
            onClick={() => setShowNotRunning(!notRunningOpen)}
          >
            Assigned, not running ({restShown.length})
            <ChevronDown className={notRunningOpen ? 'up' : ''} aria-hidden="true" />
          </button>
          {notRunningOpen ? (
            <div className="cx-cards cx-ws-rest">{restShown.map(restingCard)}</div>
          ) : null}
          {assignedListIsPartial ? (
            <p className="cx-ws-qnote">
              This company has more campaigns than one page holds, so an older assignment may not be listed here.
            </p>
          ) : null}
        </>
      ) : null}
    </>
  );

  const queueBody = (
    <>
      <div className="cx-ws-qtools">
        <SearchBox
          value={queueSearch}
          onChange={(value) => {
            if (value.startsWith(' ')) return;
            setQueueSearch(value);
          }}
          placeholder="Search your queues"
        />
        {isQueueLoading ? <Loader2 className="cx-ws-spin" aria-label="Loading your queues" /> : null}
      </div>
      {isQueueError ? (
        <Notice
          icon={AlertTriangle}
          tone="warn"
          action={
            <Btn small onClick={() => void refetchCallQueue()}>
              Try again
            </Btn>
          }
        >
          Your queues could not be loaded.
        </Notice>
      ) : isQueueLoading ? null : callQueueData?.length ? (
        <>
          <div className="cx-ws-qs">
            {callQueueData.map((queue: any, index: number) => (
              <WorkspaceQueueRow
                key={queue?.uuid || index}
                queue={queue}
                refetch={() => void refetchCallQueue()}
                duty={myDutyNow}
              />
            ))}
          </div>
          <p className="cx-ws-qnote">
            Turning a queue off here stops only that queue — the others keep reaching you.
          </p>
        </>
      ) : (
        <div className="cx-wempty">
          <Inbox aria-hidden="true" />
          <b>{debouncedQueueSearch ? 'No queue matches that search' : "You aren't in any queue"}</b>
          <span>Queues are set up by your supervisor.</span>
        </div>
      )}
    </>
  );

  return (
    <>
      <CxPage className="cx-ws">
        <PageHead
          eyebrow={isAgent ? 'Campaign · my work' : 'Campaign · your own calls'}
          title={isAgent ? 'My campaigns' : 'Campaign workspace'}
          desc={
            isAgent
              ? "The campaigns you're on, and what each one means for you right now."
              : "The campaigns you take calls on yourself. To run or watch a team's campaigns, use Campaigns."
          }
          /* No duty control here: the same On duty control sits in the top
             bar on every page, and the owner asked for one, not two
             (12 Oct 2026). */
        />

        {joinCard}

        {/* Every call waiting for this person right now - ringing here, on
            hold, parked, or holding in one of their queues - with the button
            that takes it where this browser can. It draws nothing when there
            is nothing waiting, and the wrapper collapses with it. */}
        <div className="cx-ws-calls">
          <DialpadWorkList className="cx-ws-worklist" />
        </div>

        <div className="cx-card cx-ws-tabs">
          <div className="cx-ws-seg" role="tablist" aria-label="Your work">
            {CAMPAIGN_TABS.map(({ key, label }) => {
              const Icon = tabIcon(key);
              const count = tabCount(key);
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === key}
                  aria-pressed={activeTab === key}
                  onClick={() => setActiveTab(key)}
                >
                  <Icon aria-hidden="true" />
                  <span className="cx-ws-segtxt">
                    <b>{label}</b>
                    {count == null || isCampaignListLoading ? null : <i>({count})</i>}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'assigned-queues'}
              aria-pressed={activeTab === 'assigned-queues'}
              onClick={() => setActiveTab('assigned-queues')}
            >
              <ListOrdered aria-hidden="true" />
              <span className="cx-ws-segtxt">
                <b>Assigned Queues</b>
              </span>
            </button>
          </div>
          <div className="cx-ws-body">
            {dutyLine}
            {activeTab === 'assigned-queues' ? queueBody : runningBody}
          </div>
        </div>

        {overseeShown.length ? (
          <>
            <div className="cx-section-h">
              <h3>Running now</h3>
              <span>
                {access.isOwner ? 'every running campaign' : 'running campaigns you can see'} · you're not on these
                teams
              </span>
            </div>
            <div className="cx-cards">
              {overseeShown.map((row: any, index: number) => {
                const id = String(row?._id || '');
                const mode = modeOf(row);
                const name = String(row?.name || 'Untitled campaign');
                const members = Array.isArray(row?.members) ? row.members.length : 0;
                const q = overseeAnalytics[index];
                return (
                  <div key={id} className="cx-cc cx-ws-cc">
                    <div className="top">
                      <div style={{ minWidth: 0 }}>
                        <b className="cx-ws-cname" title={name}>
                          {name}
                        </b>
                        <span>{`${mode} · ${members} ${members === 1 ? 'agent' : 'agents'}`}</span>
                      </div>
                      <StatePill state="run" />
                    </div>
                    <div className="what">Running now. You are not on its team, so its calls don't reach you.</div>
                    {overseeFiguresRow(q?.data, q?.isLoading ? 'loading' : 'none')}
                    <div className="open">
                      <Btn
                        icon={Eye}
                        reason={watchRefusal}
                        onClick={() =>
                          navigate(`/campaign/all-campaigns/compaign-record?campaignId=${encodeURIComponent(id)}`, {
                            state: { campaignDetails: row, campaignId: id },
                          })
                        }
                      >
                        Watch live
                      </Btn>
                      <Btn
                        tone="primary"
                        icon={Users}
                        reason={
                          !(access.isOwner || access.isSupervisor)
                            ? 'Ask a supervisor to add you to the team.'
                            : takingCallsId === id
                              ? 'Adding you…'
                              : ''
                        }
                        onClick={() => takeCallsHere(row)}
                      >
                        Take calls here
                      </Btn>
                    </div>
                  </div>
                );
              })}
            </div>
            {overseeRows.length > OVERSEE_SHOWN ? (
              <p className="cx-ws-qnote">
                {overseeRows.length - OVERSEE_SHOWN} more running — see them all in{' '}
                <button type="button" className="cx-link" onClick={() => navigate('/campaign/all-campaigns')}>
                  Campaigns
                </button>
                .
              </p>
            ) : null}
          </>
        ) : null}

        <UpdatesFeed />
      </CxPage>

      <Modal
        open={parkOpen}
        onClose={() => setParkOpen(false)}
        title="Parked calls"
        icon={Pause}
        width={680}
        foot={<Btn onClick={() => setParkOpen(false)}>Close</Btn>}
      >
        <p className="cx-ws-mlead">
          These callers are holding on the system, not on anyone's phone. Picking one up brings them straight to you on
          the Phone screen.
        </p>
        <ParkedCallsList
          rows={parked.rows}
          ready={parked.ready}
          tick={parked.tick}
          onPicked={() => setParkOpen(false)}
        />
      </Modal>

      <Dialog
        open={micPermissionDialogOpen}
        onOpenChange={(open) => {
          setMicPermissionDialogOpen(open);
          if (!open) setPendingCampaign(null);
        }}
      >
        <DialogContent
          className="mcm-ws-mic w-[calc(100vw-2rem)] max-w-[520px] gap-0 rounded-xl border border-gray-200 bg-white p-0 shadow-2xl"
          showCloseButton={false}
        >
          <div className="w-full px-5 py-4 sm:px-7 sm:py-6">
            <div className="flex items-center justify-between gap-4 border-b border-gray-200 pb-4">
              <h3 className="text-lg font-semibold text-gray-900 sm:text-xl">
                Microphone Permission Required
              </h3>
              <button
                type="button"
                aria-label="Close microphone permission dialog"
                className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-100 hover:text-gray-700"
                onClick={() => {
                  setMicPermissionDialogOpen(false);
                  setPendingCampaign(null);
                }}
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <div className="flex flex-col gap-3.5 py-5">
              <div className="flex items-center gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-ucass-active-bg text-primary">
                  <Mic className="h-5 w-5" />
                </span>
                <p className="text-sm font-semibold leading-6 text-gray-800 sm:text-base">
                  Campaign calling needs microphone access before it can start.
                </p>
              </div>

              <div className="flex items-center gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                  <Info className="h-5 w-5" />
                </span>
                <p className="text-sm font-semibold leading-6 text-gray-800 sm:text-base">
                  {micPermissionState === 'denied'
                    ? 'Microphone permission is blocked in browser site settings. Please allow microphone for this site, then continue.'
                    : 'Click Allow Microphone and accept the browser permission prompt to continue.'}
                </p>
              </div>

              {micPermissionMessage ? (
                <div className="flex items-start gap-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
                    <AlertTriangle className="h-5 w-5" />
                  </span>
                  <p className="text-sm font-semibold leading-6 text-red-700">
                    {micPermissionMessage}
                  </p>
                </div>
              ) : null}
            </div>

            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setMicPermissionDialogOpen(false);
                  setPendingCampaign(null);
                }}
                className="h-12 rounded-xl"
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => void handleMicPermissionConfirm()}
                className="h-12 rounded-xl"
              >
                {micPermissionState === 'denied' ? 'I Enabled Microphone' : 'Allow Microphone'}
                <Mic className="h-5 w-5" />
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <CampaignJoinModeDialog
        campaign={joinModeRequest?.campaign || null}
        onCancel={() => setJoinModeRequest(null)}
        onJoin={(mode) => {
          const request = joinModeRequest;
          setJoinModeRequest(null);
          if (!request) return;
          /* Remembered before the join, so the session starts in this mode
             (campaign-inbound-mode-keeper.tsx sets the Protected flag). */
          chooseInboundMode(userDetailsPayload.user_uuid, String(request.campaign?._id || ''), mode);
          if (request.switching) void handleSwitchCampaign(request.campaign);
          else void handleJoinCampaign(request.campaign);
        }}
      />
      <CampaignLeaveDialog
        campaignName={String(leaveRequest?.name || '')}
        open={Boolean(leaveRequest)}
        onCancel={() => setLeaveRequest(null)}
        onConfirm={async (change) => {
          const campaign = leaveRequest;
          setLeaveRequest(null);
          if (!campaign) return;
          await handleLeaveCampaign(campaign);
          /* The duty change follows the leave, never precedes it: a break
             written first would take the person off every queue while the
             campaign still held them. */
          if (change) setDuty(change as any);
        }}
      />
    </>
  );
};

export default MyCampaignListStandalone;
