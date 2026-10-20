import { InboundOfferNotice, InboundRoomStats } from './dialpad-campaign-inbound-room';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { contactLocalTime } from '@/lib/contact-local-time';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { sipContactField } from '@/lib/ring-contact-payload';
import {
  getCampaignActivtyLogs,
  getCampaignDetail,
  getDispositions,
  makeCallQueueAvailable,
  validateCampaignLeadAssignment,
} from '@/services/api';
import { useQuery } from '@tanstack/react-query';
import { campaignWindow, explainEmptyOffer } from '@/lib/campaign-window';
import { hasReach, type SystemRole } from '@/lib/admin-scope';
import { describeCampaignActivity } from '@/lib/campaign-live-activity';
import { boardRowForCall, describeCampaignLine } from '@/lib/campaign-lead-owner';
import { resolveCampaignDispositions, resolveSkipReasons } from '@/lib/campaign-skip-reasons';
import { useAgentDuty } from '@/hooks/use-agent-duty';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { cn, handleAlert } from '@/lib/utils';
import {
  AlertTriangle,
  Clock3,
  Headphones,
  LoaderCircle,
  LogOut,
  PauseCircle,
  Phone,
  PhoneCall,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DialpadCampaignContactCard, {
  type CampaignContactCard,
  type CampaignSkipStatus,
} from './dialpad-campaign-contact-card';
import DialpadCountdownRingTimer from './dialpad-countdown-ring-timer';
import DialpadCallTimer from './dialpad-call-timer';
import DialpadCampaignStageHead from './dialpad-campaign-stage-head';
import DialpadCampaignWaitDock from './dialpad-campaign-wait-dock';
import DialpadCampaignCustomerCard from './dialpad-campaign-customer-card';
import { useCampaignLeadContact } from './use-campaign-lead-contact';
import { useLeadListName } from './use-lead-list-name';
import { inboundCampaignCallOfSession, isInboundLeadCall } from '@/lib/inbound-campaign-call';
import { leadCallWords } from '@/lib/inbound-lead-screen';
import { campaignLeadOfSession, leadRowFromLiveCalls, isDirectIncomingCall } from '../campaign-lead-identity';
import { getHeaderFirstValue } from '../session-display';

import { isServerDialed } from '@/lib/campaign-dial-mode';
import { dialModeOf } from '@/lib/campaign-role';
import { emitWithAck } from '@/lib/socket-ack';
import { nextOfferDelayMs, resolveCampaignTimer } from '@/lib/campaign-timers';
import { useCampaignTimers } from '@/hooks/use-campaign-timers';
import { previewSkipReason, type PreviewEndReason } from '@/lib/preview-event-reason';
import { errorText } from '@/lib/request-error-redaction';
import { firstCallerName, ownNameOf, UNKNOWN_CALLER } from '@/lib/call-party-name';
import { CallPartyName } from './use-call-party-name';
import DialpadCampaignConference from './dialpad-campaign-conference';
type DialpadScreenState = 'idle' | 'ringing' | 'connected' | 'ended';

type DialpadCampaignOverviewProps = {
  campaignContactCards: CampaignContactCard[] | null;
  dialpadScreen: DialpadScreenState;
  /* The floating dialer is a fixed 360-430px box with nothing below the
     campaign bar, so its lead card has to float above the bar to be seen at
     all. The full-page campaign dialer has a whole column to work with, and
     there that same float lands on top of the keypad and the sentiment
     gauges. Only the cramped case gets the overlay. */
  fullPage?: boolean;
};

const CAMPAIGN_OVERVIEW_ACCORDION_VALUE = 'campaign-overview';
const DEFAULT_PREVIEW_TIMER_KEY = 'campaign-preview-timer';
/* The wait after a call and the poll interval for an empty campaign are no
   longer constants here: they come from the campaign (dialerSetting.
   wait_after_call, falling back to the company default) and from the company
   (contact_retry) - see src/lib/campaign-timers.ts and Company › Campaign
   timers. The two below are UI settle delays - the moment the next card is
   allowed to appear after a skip - not timers an admin tunes, and stay put. */
/* 0 since 14 Sep 2026 (owner): after a skip the next contact is asked for at
   once - "after each contact there is a delay of 2 seconds, that should be
   0". The 1.5 s pause was rounded up to a 2-second ring on screen. */
const PROGRESSIVE_SKIP_NEXT_CONTACT_DELAY_MS = 0;
const PREVIEW_SKIP_NEXT_CONTACT_DELAY_MS = 0;
/* A live board older than this is a leftover, not the present: the engine
   pushes every few seconds while it holds a campaign and never again once
   the campaign has finished. */
const LIVE_BOARD_MAX_AGE_MS = 30000;

const isCampaignSkippingAllowed = (campaign: any) =>
  campaign?.allowSkipping === true || String(campaign?.allowSkipping).toLowerCase() === 'true';

const getCampaignPayload = (response: any) =>
  Array.isArray(response)
    ? response?.[0]?.response || response?.[0]
    : response?.response || response;

const getCampaignPayloadItems = (response: any) => {
  const payload = getCampaignPayload(response);

  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.rows)) return payload.rows;
  return payload ? [payload] : [];
};

const getCampaignStatus = (response: any) => {
  const payload = getCampaignPayload(response);
  const items = getCampaignPayloadItems(response);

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

/* "Mon 09:00" for a release time, and nothing at all for a missing or past
   one - a card that promises a time it cannot name is worse than one that
   says only why. Matches the wording built from the lead rows. */
const describeHoldRelease = (at?: number | null) => {
  if (!Number.isFinite(at as number) || (at as number) <= Date.now()) return '';
  return new Date(at as number).toLocaleString(undefined, {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};

/* Lead statuses with nothing left to do. */
const TERMINAL_LEAD_STATUSES = new Set(['COMPLETED', 'ATTEMPT_LIMIT_EXHAUSTED', 'DNC', 'EXHAUSTED']);

const isCampaignStopStatus = (status?: string) =>
  ['COMPLETED', 'COMPLETE', 'PAUSE'].includes(String(status || '').toUpperCase());

const getLeadValidationResponse = (response: any) => {
  const responseBody = response?.data ?? response;
  const responseData = responseBody?.data ?? responseBody;
  const result = responseData?.result ?? responseBody?.result ?? response?.result;

  return {
    result,
    message:
      result?.message || responseData?.message || responseBody?.message || response?.message || '',
  };
};

const isScheduledForFuture = (contact: any) => {
  const retryDate = contact?.startExecutionDate || contact?.sipcallDetail?.[0]?.retryDate;

  return Boolean(
    contact?.requestStatus === 'SCHEDULED' &&
    retryDate &&
    new Date(retryDate).getTime() > Date.now(),
  );
};

const formatCampaignType = (value: string) => {
  return value
    .split('_')
    .join(' ')
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
};

/**
 * Which of the campaign's numbers a preview call goes out as.
 *
 * One number is the default: the same number every time, so the customer
 * recognises it and every callback lands on one rule. When the campaign is
 * set to rotate (a local presence pool), the number whose area code matches
 * the lead's is preferred, and only otherwise is one picked at random.
 */
const pickCallerId = (
  callerIds: string[] | undefined,
  rotate: boolean | undefined,
  leadNumber: string | undefined,
) => {
  if (!Array.isArray(callerIds) || callerIds.length === 0) return '';
  const validCallerIds = callerIds.map((callerId) => String(callerId || '').trim()).filter(Boolean);
  if (!validCallerIds.length) return '';
  if (!rotate || validCallerIds.length === 1) return validCallerIds[0];
  const areaCodeOf = (value: string) => {
    const digits = String(value || '').replace(/\D/g, '');
    const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
    return national.length === 10 ? national.slice(0, 3) : '';
  };
  const wanted = areaCodeOf(leadNumber || '');
  const local = wanted
    ? validCallerIds.find((callerId) => areaCodeOf(callerId) === wanted)
    : undefined;
  if (local) return local;
  const randomIndex = Math.floor(Math.random() * validCallerIds.length);
  return validCallerIds[randomIndex];
};

const DialpadCampaignOverview = ({
  campaignContactCards,
  dialpadScreen,
  fullPage = false,
}: DialpadCampaignOverviewProps) => {
  const {
    makeCall,
    setCampaignContactCards,
    openDialpad,
    closeDialpad,
    clearAllSessions,
    isDialpadOpen,
    sessions,
    activeSessionId,
    isRegistered,
    sipContact,
    activeCampaign,
    setActiveCampaign,
    startCampaignClearingTimer,
    setJoinedCampaignId,
  } = useDialpad();
  const {
    socketEventsManager,
    ongoingCampaignActivity,
    setOngoingCampaignActivity,
    liveCalls,
  } = useSocketEvents();
  const { user } = useUser();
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
  const [isSkipLoading, setIsSkipLoading] = useState(false);
  /* The lead whose Call now was pressed, from the press until its call is on
     screen (or the attempt fails). The press first asks the server whether the
     lead is still this agent's, and the countdown kept running through that
     second: on 12 Oct it ran out between the press and the ring, the "not
     dialled" it sends put the lead back in the list while the agent was
     talking to them, and a teammate was handed the same person. */
  const [placingCallCardId, setPlacingCallCardId] = useState('');
  const placingCallCardIdRef = useRef('');
  /* The calls already on screen when Call now was pressed: only a new one is
     the call the press placed. */
  const placingBaselineSessionIdsRef = useRef<string[]>([]);
  const [accordionValue, setAccordionValue] = useState('');
  const [emptyQueueTimerRunId, setEmptyQueueTimerRunId] = useState(0);
  const lastCampaignIdRef = useRef('');
  const isTryFetchingContactsPendingRef = useRef(false);
  const previewTimerSnapshotRef = useRef(0);
  const previewTimerReferenceMapRef = useRef<Record<string, number>>({});
  const contactRetryAlertShownRef = useRef(false);
  const emittedCallEventKeysRef = useRef<Set<string>>(new Set());
  const emittedWrapupEventKeysRef = useRef<Set<string>>(new Set());
  /* Preview events for the agent-day report: which lead was offered (once per
     card), and when a wrap-up began so its length can be reported when the
     session goes away. */
  const offeredPreviewCardIdsRef = useRef<Set<string>>(new Set());
  const wrapupStartedAtBySessionRef = useRef<Record<string, number>>({});
  const leadValidationCountdownTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [leadValidationAlert, setLeadValidationAlert] = useState({
    open: false,
    message: '',
    countdown: 3,
    shouldRefresh: false,
  });

  /* An administrator pausing or completing the campaign is announced to the
     whole tenant on "campaign-state-update". Take it here directly: the shared
     context only forwarded it on a route that no longer exists. */
  useEffect(() => {
    if (!socketEventsManager) return;
    const onState = (payload: any) => {
      if (!payload || typeof payload !== 'object') return;
      setOngoingCampaignActivity(payload);
    };
    socketEventsManager.on('campaign-state-update', onState);
    return () => {
      socketEventsManager.off('campaign-state-update', onState);
    };
  }, [socketEventsManager, setOngoingCampaignActivity]);

  /* The dialer already works out WHY it is not calling anybody - no contact due
     yet, nobody free, outside the hours, finished - and publishes it on
     "campaign-live-stats". Nothing was listening, so an agent waiting on a
     campaign saw a countdown that restarted for ever and no reason for it.
     Taken here so the wait can say what it is waiting for. */
  const [liveStats, setLiveStats] = useState<any>(null);
  /* The server's own word on why the last request came back empty, when the
     deployed campaign-api sends one; and when this agent last passed on a
     record, so the wait for it to come round again can be explained. */
  const [offerReason, setOfferReason] = useState('');
  /* The moment the server says those held leads are released, when it sends
     one. Kept beside the reason so the card can finish the sentence with a
     time instead of leaving the agent to guess how long "later" is. */
  const [offerHeldUntil, setOfferHeldUntil] = useState<number | null>(null);
  const lastSkipAtRef = useRef<number | null>(null);
  useEffect(() => {
    if (!socketEventsManager) return;
    const onStats = (payload: any) => {
      if (!payload || typeof payload !== 'object') return;
      /* Stamped on arrival: the board stops coming the moment the engine
         drops a finished campaign, and the last push must not be quoted as
         the present for ever after. */
      setLiveStats({ ...payload, receivedAt: Date.now() });
    };
    socketEventsManager.on('campaign-live-stats', onStats);
    return () => {
      socketEventsManager.off('campaign-live-stats', onStats);
    };
  }, [socketEventsManager]);
  /* Ticks so the board's age is re-judged while nothing else changes. */
  const [boardClock, setBoardClock] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setBoardClock((c) => c + 1), 10000);
    return () => clearInterval(id);
  }, []);

  const cards = Array.isArray(campaignContactCards) ? campaignContactCards : [];
  const totalContacts = cards.length;
  const firstCampaignCard: CampaignContactCard = cards[0] || {};
  const activeCampaignId = String(activeCampaign?._id || '').trim();
  const activeCampaignName = String(activeCampaign?.name || '').trim();
  const activeCampaignDialMethod = String(
    activeCampaign?.dialMethod || activeCampaign?.campaignType || '',
  ).trim();
  const campaignName =
    activeCampaignName || firstCampaignCard?.campaignDetail?.campaignName?.trim() || 'Campaign';
  const campaignTypeValue =
    activeCampaignDialMethod ||
    firstCampaignCard?.campaignDetail?.campaignType?.trim() ||
    'UNKNOWN';
  const normalizedCampaignType = campaignTypeValue.toUpperCase();
  /* Server-dialled modes (predictive, and progressive since SERVER_DIALS_
     PROGRESSIVE was turned on) share one runtime: go available, wait for the
     call. The agent-dialled modes hand the agent a record to dial themselves.

     These two used to be called isProgressiveDialMethod and
     isPredictiveDialMethod, and both names lied: "predictive" was true for
     progressive campaigns too, and "progressive" was permanently FALSE,
     because SERVER_DIALS_PROGRESSIVE makes `serverDialed` true for
     PROGRESSIVE. Anything keyed on the old names therefore read as the
     opposite of what it did - which is how the Skip gate and the agent's
     screen came to be wired to the wrong modes. Renamed 13 Sep 2026; the
     values are unchanged, so behaviour is identical. */
  const serverDialed = isServerDialed(normalizedCampaignType);
  /* Progressive dialled from the BROWSER: a mode that no longer exists while
     SERVER_DIALS_PROGRESSIVE is true, kept so flipping that switch back
     restores the old screen exactly. */
  const isBrowserDialedProgressive = normalizedCampaignType === 'PROGRESSIVE' && !serverDialed;
  const isPreviewDialMethod = normalizedCampaignType === 'PREVIEW';
  const isServerDialedCampaign = serverDialed;
  /** The agent dials: preview, and browser-dialled progressive. */
  const isAgentDialedCampaign = !serverDialed;
  const campaignType = formatCampaignType(campaignTypeValue);
  const normalizedContactNumber = firstCampaignCard?.contactNumber?.trim() || '';
  const campaignId = activeCampaignId || firstCampaignCard?.campaignId?.trim() || '';
  const activeSession = activeSessionId ? sessions?.[activeSessionId] : null;
  const hasAnyDialpadSession = Object.keys(sessions || {}).length > 0;
  const hasLiveDialpadSession = Object.values(sessions || {}).some((sessionItem) => {
    const sessionStatus = String(sessionItem?.status || '').toLowerCase();
    return Boolean(sessionStatus && !['ended', 'failed'].includes(sessionStatus));
  });
  const progressiveAutoDialContactKey = String(
    activeCampaign?.progressiveAutoDialContactKey || '',
  ).trim();
  const campaignIdFromSession = String(
    activeSession?.campaignMetaData?.id || activeSession?.liveCallData?.forward_value || '',
  ).trim();
  const resolvedCampaignId = campaignId || campaignIdFromSession || lastCampaignIdRef.current;
  const hasCampaignSessionForCurrentCampaign = Object.values(sessions).some((sessionItem) => {
    const sessionCampaignId = String(
      sessionItem?.campaignMetaData?.id ||
        sessionItem?.liveCallData?.campaign_uuid ||
        (String(sessionItem?.liveCallData?.forward_type || '').toUpperCase() === 'CAMPAIGN'
          ? sessionItem?.liveCallData?.forward_value
          : '') ||
        getHeaderFirstValue(sessionItem?.headers, 'x-campaignuuid') ||
        '',
    ).trim();
    return Boolean(sessionCampaignId && sessionCampaignId === resolvedCampaignId);
  });
  const currentUserUuid = user?.uuid || '';
  const currentCompanyUuid = user?.company_info?.uuid || '';

  /* One preview event to campaign-api on the existing campaign-event-logs
     socket event (eventType PREVIEW_EVENT). companyId is left empty on purpose:
     campaign-api takes the company from userDetail, and the roster handler in
     the presence service, which shares this event, then has nothing to
     broadcast. Best effort - a report row is never worth blocking a call. */
  const emitPreviewEvent = useCallback(
    (
      name: 'preview_offered' | 'preview_skipped' | 'preview_dialled' | 'wrapup_ended',
      seconds: number,
      card?: any,
      /* Only preview_skipped carries one: the countdown running out and a
         person pressing Skip used to write the identical row, so no report
         could say which of the two a day's skips were. */
      reason?: PreviewEndReason,
    ) => {
      if (!socketEventsManager || !resolvedCampaignId || !currentUserUuid) return;
      try {
        socketEventsManager.emit('campaign-event-logs', {
          campaignDetail: { campaignId: resolvedCampaignId, campaignName, companyId: '' },
          eventType: 'PREVIEW_EVENT',
          userDetail: userDetailsPayload,
          event: {
            name,
            seconds: Math.max(0, Math.round(Number(seconds) || 0)),
            at: new Date().toISOString(),
            contact_id: String(card?.contactId || '').trim(),
            campaign_number_id: String(card?._id || '').trim(),
            ...(reason ? { reason } : {}),
          },
        });
      } catch {
        /* nothing to do: the report simply misses this event */
      }
    },
    [campaignName, currentUserUuid, resolvedCampaignId, socketEventsManager, userDetailsPayload],
  );
  /* The campaign's own document: hours, zone, consent rule, retry period - and
     allowSkipping. The list the agent joined from may not carry all of them.
     It used to be fetched only while the card was EMPTY, which is precisely
     when there is no record to skip; with a record on screen the only sources
     left were the lead row (which has no allowSkipping) and the list row, so a
     campaign whose Configuration tab plainly said "Agents may skip records:
     yes" could still show no Skip button. Cached for a minute, so this is one
     request per campaign, not a poll. */
  const { data: campaignDetailForWait } = useQuery({
    queryKey: ['campaignDetailForWait', resolvedCampaignId],
    queryFn: () => getCampaignDetail({ campaignId: String(resolvedCampaignId) }),
    select: (data: any) => data?.data?.data?.result,
    enabled: Boolean(resolvedCampaignId) && !isServerDialedCampaign,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  /* Every place the answer can honestly come from, most specific first. The
     campaign document is the one that decides; `false` is only reached when
     nothing at all has been loaded yet, and then there is no card to skip. */
  const allowSkipping = isCampaignSkippingAllowed({
    allowSkipping:
      firstCampaignCard?.allowSkipping ??
      firstCampaignCard?.campaign_detail?.allowSkipping ??
      (firstCampaignCard?.campaignDetail as any)?.allowSkipping ??
      activeCampaign?.allowSkipping ??
      campaignDetailForWait?.allowSkipping ??
      false,
  });
  const configuredPreviewTimeSeconds = Number(
    activeCampaign?.dialerSetting?.preview_time ??
      firstCampaignCard?.campaign_detail?.dialerSetting?.preview_time ??
      0,
  );
  const previewTimeSeconds =
    isPreviewDialMethod && Number.isFinite(configuredPreviewTimeSeconds)
      ? Math.max(0, configuredPreviewTimeSeconds)
      : 0;
  /* The campaign's wait after a call and the company's poll interval, in ms.
     Read through the same resolver the form uses: the campaign's own number,
     else the company default, else the built-in one - so an older campaign
     with nothing stored behaves like a new one. Refs as well as values,
     because the fetch callbacks below are memoised on other things. */
  const { timers: companyTimers } = useCampaignTimers();
  const campaignDialerSetting =
    activeCampaign?.dialerSetting ?? firstCampaignCard?.campaign_detail?.dialerSetting;
  const waitAfterCallMs =
    resolveCampaignTimer('wait_after_call', campaignDialerSetting, companyTimers) * 1000;
  const contactRetryMs =
    resolveCampaignTimer('contact_retry', null, companyTimers) * 1000;
  const waitAfterCallMsRef = useRef(waitAfterCallMs);
  const contactRetryMsRef = useRef(contactRetryMs);
  waitAfterCallMsRef.current = waitAfterCallMs;
  contactRetryMsRef.current = contactRetryMs;
  const previewTimerKey =
    firstCampaignCard?._id?.trim() ||
    firstCampaignCard?.contactId?.trim() ||
    firstCampaignCard?.contactNumber?.trim() ||
    DEFAULT_PREVIEW_TIMER_KEY;
  const previewTimerReferenceTimestampMs =
    previewTimerReferenceMapRef.current[previewTimerKey] || 0;
  const predictiveAutoCollapseKey =
    firstCampaignCard?._id?.trim() ||
    firstCampaignCard?.contactId?.trim() ||
    firstCampaignCard?.contactNumber?.trim() ||
    campaignId ||
    firstCampaignCard?.contactName?.trim() ||
    'predictive-default';
  const accordionBehaviorKey = `${isServerDialedCampaign ? 'predictive' : 'standard'}:${predictiveAutoCollapseKey}`;
  const canCall = Boolean(normalizedContactNumber && isRegistered);
  /* The row the agent joined from comes off /api/campaign/member-based, whose
     $project names a fixed set of fields - and declineDispositions is not one
     of them. So the skip reasons an admin ticked never reached the dialer: the
     panel said "no skip reasons set up" over a campaign whose saved document
     held two. When the joined row has no such field the full document is
     fetched once and kept; a row that carries the field (a future projection,
     a detail-page join) is read as it is. */
  const joinedRowLacksSkipConfig =
    Boolean(resolvedCampaignId) && !Array.isArray(activeCampaign?.declineDispositions);
  const { data: campaignSkipConfig } = useQuery({
    queryKey: ['campaignSkipConfig', resolvedCampaignId],
    queryFn: () => getCampaignDetail({ campaignId: String(resolvedCampaignId) }),
    select: (data: any) => data?.data?.data?.result,
    enabled: joinedRowLacksSkipConfig,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  /* The company's disposition list, the same source the campaign wizard names
     its rows from. Same query key as the wizard, so the two share one fetch.
     It names any id the campaign's own rows cannot (an older save, a stripped
     projection) rather than dropping the button. */
  const { data: companyDispositions = [] } = useQuery({
    queryKey: ['getDispositionsList'],
    queryFn: () => getDispositions({ page: 1, limit: 200 }),
    select: (data: any) => data?.data?.data?.result?.rows || [],
    enabled: Boolean(resolvedCampaignId),
    staleTime: 60 * 60_000,
  });
  const skipReasonIds = Array.isArray(activeCampaign?.declineDispositions)
    ? activeCampaign.declineDispositions
    : campaignSkipConfig?.declineDispositions;
  const campaignDispositionRows =
    Array.isArray(activeCampaign?.agentDisposition) && activeCampaign.agentDisposition.length
      ? activeCampaign.agentDisposition
      : campaignSkipConfig?.agentDisposition;
  /* The reasons this campaign asks for on a skip: the dispositions the admin
     ticked as skip reasons, by id, named (src/lib/campaign-skip-reasons.ts). */
  const skipReasons = useMemo(
    () =>
      resolveSkipReasons({
        declineDispositions: skipReasonIds,
        campaignDispositions: campaignDispositionRows,
        companyDispositions,
      }),
    [skipReasonIds, campaignDispositionRows, companyDispositions],
  );
  /* Every disposition the campaign switched on for its agents. The skip panel
     offers these below the note so a skipped lead can still be dispositioned,
     not only the narrower set an admin also ticked as a skip reason. */
  const agentDispositions = useMemo(
    () => resolveCampaignDispositions({ campaignDispositions: campaignDispositionRows, companyDispositions }),
    [campaignDispositionRows, companyDispositions],
  );
  /* Another call - an incoming one, a transfer - has the agent's attention.
     The preview clock stands still until it is over, so the agent comes back
     to the same record with the same time left. */
  const interruptedByAnotherCall = useMemo(() => {
    const mine = normalizedContactNumber.replace(/\D/g, '');
    return Object.values(sessions || {}).some((sessionItem: any) => {
      const st = String(sessionItem?.status || '').toLowerCase();
      if (!st || ['ended', 'failed'].includes(st)) return false;
      const remote = String(sessionItem?.remoteNumber || '').replace(/\D/g, '');
      return !mine || !remote || !remote.endsWith(mine.slice(-7));
    });
  }, [sessions, normalizedContactNumber]);
  const canSkip = Boolean(
    allowSkipping &&
    socketEventsManager &&
    resolvedCampaignId &&
    currentUserUuid &&
    currentCompanyUuid,
  );
  /* Running = the campaign's own status, unless a Join or an event has said
     otherwise since (`manualStatus`). Reading only `manualStatus` meant a
     campaign joined automatically - which sets no manual status - never
     started the loop that asks for the first record, and the agent sat on
     "Standing by" with three contacts due (14 Sep). */
  const isManualProcessing =
    String(activeCampaign?.manualStatus || activeCampaign?.campaignStatus || '')
      .trim()
      .toUpperCase() === 'PROCESSING';
  const manualCampaignStatus = String(
    activeCampaign?.manualStatus || activeCampaign?.campaignStatus || '',
  )
    .trim()
    .toUpperCase();
  const isManualStopStatus = isCampaignStopStatus(manualCampaignStatus);
  const deferredNextActionFromCampaign = activeCampaign?.deferredNextAction;
  const shouldShowProcessingLoopTimer =
    totalContacts === 0 && isManualProcessing && !leadValidationAlert.open;
  const configuredNextContactDelayMs = Number(activeCampaign?.nextContactDelayMs);
  const nextContactDelayMs = Number.isFinite(configuredNextContactDelayMs)
    ? Math.max(0, configuredNextContactDelayMs)
    : waitAfterCallMs;
  /* 0 means "now": the ring fires the request the moment it mounts instead of
     showing a one-second countdown for nothing. */
  const nextContactDelaySeconds = nextContactDelayMs <= 0 ? 0 : Math.max(1, Math.ceil(nextContactDelayMs / 1000));

  /**
   * Why the campaign is not handing this agent anybody.
   *
   * Returns '' when the answer is simply "a contact is on its way", which is
   * the normal case between calls and needs no explanation. Everything else is
   * a state the agent can otherwise sit in indefinitely with a countdown
   * spinning and no idea it will never produce a call - contacts scheduled for
   * later being the one that looks most like a fault.
   */
  /**
   * The reason the engine gave for holding the leads this agent cannot see, and
   * when it releases them.
   *
   * `campaignContactCards` is the raw lead list from the API - future leads
   * included; `applyNewCampaignContacts` filters them out for dialling but they
   * are still here, carrying the engine's own `dialerHeldReason` and the
   * `startExecutionDate` it pushed them to. Nothing was reading either, so an
   * agent saw "scheduled for later" and no way to find out why or for how long.
   * Reads only what is present: no reason stored means no claim made.
   */
  const heldLeadExplanation = useMemo(() => {
    const cards = Array.isArray(campaignContactCards) ? campaignContactCards : [];
    const now = Date.now();
    /* A lead that is already done (COMPLETED, EXHAUSTED, DNC) can still carry
       the retry date it was given before its last call; it is not "scheduled
       for later" and must not keep the card waiting on it. */
    const future = cards
      .filter((card: any) => !TERMINAL_LEAD_STATUSES.has(String(card?.requestStatus || '').toUpperCase()))
      .map((card: any) => ({
        reason: String(card?.dialerHeldReason || '').trim(),
        at: card?.startExecutionDate ? new Date(card.startExecutionDate).getTime() : NaN,
      }))
      .filter((row) => Number.isFinite(row.at) && row.at > now);
    if (!future.length) return null;
    const soonest = future.reduce((best, row) => (row.at < best.at ? row : best), future[0]);
    const withReason = future.find((row) => row.reason) || soonest;
    const when = Number.isFinite(soonest.at)
      ? new Date(soonest.at).toLocaleString(undefined, {
          weekday: 'short',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';
    if (!withReason.reason && !when) return null;
    return { reason: withReason.reason, when };
  }, [campaignContactCards]);

  const statsReason = useMemo(() => {
    /* The engine's last stats push can predate the call that finished the
       campaign (the outcome webhook completes it, the board is dropped, and no
       later push arrives), so the campaign's own status is read first. */
    if (
      ['COMPLETED', 'COMPLETE'].includes(
        String(activeCampaign?.manualStatus || activeCampaign?.campaignStatus || '')
          .trim()
          .toUpperCase(),
      )
    ) {
      return 'Every contact on this campaign has been called.';
    }
    const stats = liveStats;
    if (!stats || String(stats?.campaignId || '') !== String(resolvedCampaignId || '')) return '';
    /* The board is the engine's view of THIS moment. Once the campaign has
       stopped, or the engine has not spoken for half a minute, the last push
       is history: a card that kept quoting "1 contact is scheduled for later"
       after the campaign had completed was reading exactly such a leftover. */
    if (isManualStopStatus) return '';
    const boardAgeMs = Date.now() - Number(stats?.receivedAt || 0);
    if (!Number.isFinite(boardAgeMs) || boardAgeMs > LIVE_BOARD_MAX_AGE_MS) return '';
    /* An Inbound campaign has no list to work through: its board carries no
       lead counts, which read below as "every contact has been called" and
       closed the waiting room on a campaign whose next caller could ring any
       second (17 Oct 2026). Callers arrive by phone; nothing here applies. */
    if (dialModeOf(activeCampaign?.dialMethod || activeCampaign?.campaignType) === 'Inbound') return '';
    const leads = stats?.leads || {};
    const due = Number(leads?.due) || 0;
    const future = Number(leads?.future) || 0;
    const inProgress = Number(leads?.inProgress) || 0;
    const callbacks = Number(leads?.callbacks) || 0;
    const health = String(stats?.health || '');

    if (health === 'completed' || due + future + inProgress + callbacks === 0) {
      return 'Every contact on this campaign has been called.';
    }
    if (due === 0 && future > 0) {
      /* "Scheduled for later" reads as somebody's choice, and it usually is not
         one. The commonest reason by far is the per-lead calling window holding
         a number because it is outside ITS OWN local hours - the engine writes
         that sentence onto the lead as `dialerHeldReason` and the time it will
         be released as `startExecutionDate`, and the browser already receives
         both on the future leads it filters out.
         So say what is actually happening and when it ends, rather than leaving
         an agent to watch a countdown that cannot produce a call. */
      /* Two places can explain the hold and neither is always present. The
         lead rows carry it when the browser holds any - but the server drops
         held rows from the offer, so usually it holds none. The offer reply
         carries it in exactly that case. Read whichever spoke. */
      const held = heldLeadExplanation?.reason
        ? heldLeadExplanation
        : offerReason
          ? { reason: offerReason, when: describeHoldRelease(offerHeldUntil) }
          : heldLeadExplanation;
      const count = future === 1 ? '1 contact is' : `${future} contacts are`;
      if (held?.reason) {
        return `${count} being held: ${held.reason}${held.when ? ` They become callable ${held.when}.` : ''}`;
      }
      return future === 1
        ? '1 contact is scheduled for later, so there is nothing to call yet.'
        : `${future} contacts are scheduled for later, so there is nothing to call yet.`;
    }
    if (health === 'outside_hours' || stats?.window?.open === false) {
      return 'Outside this campaign’s calling hours.';
    }
    if (health === 'waiting_for_agents') return 'Waiting for an agent to become free.';
    if (health === 'line_limit') return 'Holding at the campaign’s line limit.';
    if (health === 'paused' || health === 'not_started') return 'This campaign is not running.';
    return '';
    // boardClock re-asks the age question every few seconds; it is not read.
  }, [
    liveStats,
    resolvedCampaignId,
    heldLeadExplanation,
    offerReason,
    offerHeldUntil,
    activeCampaign,
    isManualStopStatus,
    boardClock,
  ]);

  /* Three sources, most authoritative first: what the dialer engine pushes,
     what the server said when it handed back nothing, and what can be worked
     out here from the campaign document (hours, consent rule, a fresh skip).
     A countdown that will never produce a call is worse than no countdown: it
     promises one. It keeps spinning only while a contact could still arrive. */
  const { mine: myDuty } = useAgentDuty();
  const wait = useMemo(() => {
    /* Duty gates the campaign as well as the queues: on break or off duty the
       server hands out no leads, and the countdown must not pretend otherwise. */
    if (myDuty && myDuty.duty !== 'on_duty') {
      return {
        message:
          myDuty.duty === 'on_break'
            ? `You are on break${myDuty.reason ? ` (${myDuty.reason})` : ''}. Leads are offered again when you are back on duty.`
            : 'You are off duty. Start your shift (top right) to be offered leads.',
        terminal: true,
      };
    }
    if (statsReason) return { message: statsReason, terminal: !/free|line limit/i.test(statsReason) };
    /* What the server said when it handed back nothing is a snapshot, and
       most of it changes by itself: a teammate's hold on a lead lapses, a
       lead falls due, presence catches up with the duty chip. Treating those
       as final stopped the asking for good - on 12 Oct an agent sat on
       "Nothing to call" with a lead about to come free, and a teammate took
       it. Only "everything has been worked" and the consent rule cannot
       change without somebody acting; everything else keeps asking. */
    if (offerReason)
      return { message: offerReason, terminal: /has been worked|consent/i.test(offerReason) };
    const explained = explainEmptyOffer({
      campaign: campaignDetailForWait || activeCampaign,
      lastSkipAt: lastSkipAtRef.current,
    });
    return explained || { message: '', terminal: false };
    // totalContacts re-runs this each time the card empties, so a fresh skip is seen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statsReason, offerReason, campaignDetailForWait, activeCampaign, totalContacts, myDuty]);
  const waitReason = wait.message;
  const isWaitTerminal = wait.terminal;
  /* When one campaign switch explains the whole empty screen, say which switch
     and what to do about it. An agent cannot change a campaign, so they are
     told who can; a supervisor or administrator is told where it lives. */
  const waitSetting = (wait as any).setting as
    | { name: string; step: string; fix: string; askAdmin: string }
    | undefined;
  const waitSettingHint = waitSetting
    ? hasReach((userDetailsPayload.role || null) as SystemRole)
      ? waitSetting.fix
      : waitSetting.askAdmin
    : '';

  /* What the campaign is doing THIS SECOND, from the board the card already
     receives. The supervisor had a live dial log; the agent had "Standing by /
     Waiting for call" and nothing else, so on 13 Sep the owner watched the
     dialer place, ring and connect calls while the agent screen said only
     that it was waiting. Nothing extra is fetched or polled for this.
     boardClock is read so the board's age is re-judged as time passes. */
  const campaignActivity = useMemo(
    () =>
      describeCampaignActivity({
        live: liveStats,
        campaignId: resolvedCampaignId,
        myExtension: userDetailsPayload.extension,
        mySipContact: sipContact,
        idleReason: waitReason,
      }),
    [liveStats, resolvedCampaignId, userDetailsPayload.extension, sipContact, waitReason, boardClock],
  );

  useEffect(() => {
    if (!Array.isArray(campaignContactCards) || campaignContactCards.length === 0) return;

    const callableContacts = campaignContactCards.filter(
      (contact) => !isScheduledForFuture(contact),
    );
    if (callableContacts.length === campaignContactCards.length) {
      contactRetryAlertShownRef.current = false;
      return;
    }

    if (callableContacts.length > 0) {
      contactRetryAlertShownRef.current = false;
      setCampaignContactCards(callableContacts);
      return;
    }

    const nextRetryAt = campaignContactCards.reduce((earliest: number | null, contact: any) => {
      const retryDate = contact?.startExecutionDate || contact?.sipcallDetail?.[0]?.retryDate;
      const retryTime = retryDate ? new Date(retryDate).getTime() : NaN;

      if (!Number.isFinite(retryTime) || retryTime <= Date.now()) return earliest;
      return earliest === null ? retryTime : Math.min(earliest, retryTime);
    }, null);
    const waitMs = nextOfferDelayMs({
      callableCount: 0,
      nextRetryAt,
      nowMs: Date.now(),
      waitAfterCallMs: waitAfterCallMsRef.current,
      contactRetryMs: contactRetryMsRef.current,
    });

    setCampaignContactCards([]);
    setActiveCampaign((prev: any) => ({
      ...(prev || {}),
      manualStatus: 'PROCESSING',
      nextContactDelayMs: waitMs,
    }));

    if (!contactRetryAlertShownRef.current) {
      contactRetryAlertShownRef.current = true;
      handleAlert({
        text: 'Next campaign contact is scheduled for later. The campaign will keep running and retry automatically.',
        type: 'info',
      });
    }
  }, [campaignContactCards, setActiveCampaign, setCampaignContactCards]);

  useEffect(() => {
    if (!campaignId) return;
    lastCampaignIdRef.current = campaignId;
  }, [campaignId]);

  useEffect(() => {
    if (!isManualStopStatus) return;
    if (hasCampaignSessionForCurrentCampaign) return;

    handleAlert({
      text:
        manualCampaignStatus === 'PAUSE'
          ? 'Campaign has been paused.'
          : 'Campaign has been completed. No more contacts are available.',
      type: manualCampaignStatus === 'PAUSE' ? 'info' : 'success',
    });
    socketEventsManager?.emit('campaign-event-logs', {
      campaignDetail: {
        campaignName,
        campaignId: resolvedCampaignId,
        companyId: activeCampaign?.companyId,
      },
      eventType: 'DELETE',
      userDetail: userDetailsPayload,
    });

    /* A campaign ending is not a duty change. The leave event above is what
       the engine reads; writing On Break here put the person on break on
       every queue they belong to the moment a campaign completed. */

    previewTimerReferenceMapRef.current = {};
    previewTimerSnapshotRef.current = 0;
    setEmptyQueueTimerRunId(0);
    setCampaignContactCards(null);
    setActiveCampaign(null);
    setJoinedCampaignId(null);
    closeDialpad();
  }, [
    closeDialpad,
    hasCampaignSessionForCurrentCampaign,
    activeCampaign?.companyId,
    campaignName,
    isServerDialedCampaign,
    isManualStopStatus,
    manualCampaignStatus,
    setActiveCampaign,
    setCampaignContactCards,
    setJoinedCampaignId,
  ]);

  useEffect(() => {
    previewTimerSnapshotRef.current = previewTimeSeconds;
  }, [previewTimeSeconds, previewTimerKey]);

  useEffect(() => {
    if (!previewTimerKey) return;
    if (totalContacts === 0) return;
    if (previewTimerKey === DEFAULT_PREVIEW_TIMER_KEY) return;

    if (previewTimeSeconds <= 0) {
      delete previewTimerReferenceMapRef.current[previewTimerKey];
      return;
    }

    if (!previewTimerReferenceMapRef.current[previewTimerKey]) {
      previewTimerReferenceMapRef.current[previewTimerKey] = Date.now();
    }
  }, [previewTimeSeconds, previewTimerKey, totalContacts]);

  useEffect(() => {
    setAccordionValue(isServerDialedCampaign ? '' : CAMPAIGN_OVERVIEW_ACCORDION_VALUE);
  }, [accordionBehaviorKey, isServerDialedCampaign]);

  const previousDialpadScreenRef = useRef(dialpadScreen);
  useEffect(() => {
    const previous = previousDialpadScreenRef.current;
    previousDialpadScreenRef.current = dialpadScreen;
    if (dialpadScreen === 'ended') {
      setAccordionValue('');
      return;
    }
    /* A colleague's ended call was cleared and the customer's call is still
       up (after a consult, 12 Oct 2026): their card comes back with it. */
    if (previous === 'ended' && dialpadScreen === 'connected' && !isServerDialedCampaign) {
      setAccordionValue(CAMPAIGN_OVERVIEW_ACCORDION_VALUE);
    }
  }, [dialpadScreen, isServerDialedCampaign]);

  const handleAccordionValueChange = useCallback((value: string) => {
    setAccordionValue(value);
  }, []);

  const showLeadValidationRefreshAlert = useCallback(
    (message: string) => {
      setCampaignContactCards([]);
      setLeadValidationAlert({
        open: true,
        message,
        countdown: 3,
        shouldRefresh: true,
      });
    },
    [setCampaignContactCards],
  );

  const validateLeadBeforeCall = useCallback(
    async (data: CampaignContactCard) => {
      const currentDialMethod = String(
        activeCampaign?.dialMethod || activeCampaign?.campaignType || '',
      )
        .trim()
        .toUpperCase();
      const requiresValidation = ['PROGRESSIVE', 'PREVIEW'].includes(currentDialMethod);

      if (!requiresValidation) {
        return { valid: true, shouldRefresh: false, message: '' };
      }

      if (!activeCampaignId || !data?._id) {
        return {
          valid: false,
          shouldRefresh: true,
          message:
            'This lead is no longer active on your screen. Refreshing to get the latest lead.',
        };
      }

      try {
        const response = await validateCampaignLeadAssignment({
          campaignId: activeCampaignId,
          campaignNumberId: data._id,
        });
        const { result, message } = getLeadValidationResponse(response);

        return {
          valid: result?.valid === true,
          shouldRefresh: result?.shouldRefresh === true,
          message:
            result?.message ||
            message ||
            'This lead is no longer available. Refreshing to get the latest lead.',
        };
      } catch (error: any) {
        handleAlert({
          text:
            error?.response?.data?.error?.message ||
            'Unable to validate lead assignment. Please try again.',
          type: 'error',
        });
        return { valid: false, shouldRefresh: false, message: '' };
      }
    },
    [activeCampaign?.campaignType, activeCampaign?.dialMethod, activeCampaignId],
  );

  /* Seconds the agent has looked at the current lead (the ring timer reports
     seconds LEFT; see handleSkip for why that mattered). */
  const previewSecondsUsed = useCallback(
    () =>
      previewTimeSeconds > 0
        ? Math.max(0, Math.floor(previewTimeSeconds) - Math.max(0, Math.floor(previewTimerSnapshotRef.current)))
        : 0,
    [previewTimeSeconds],
  );

  useEffect(() => {
    if (!isPreviewDialMethod) return;
    const cardId = String(firstCampaignCard?._id || '').trim();
    /* One offer per time the lead reaches the screen, not one per lead per
       session. The set was never cleared, so a lead the countdown returned
       and the pool handed back emitted its second skip or dial with no
       matching offer: 511 offers against 650 endings in the first six days,
       which made every "skipped of offered" figure wrong in the denominator.
       The set now holds only the card currently on screen, so React re-running
       this effect for the same card (a re-render, a changed campaign field)
       still does not double-count, and an empty screen forgets it so the same
       lead coming back is a new offer. */
    if (!cardId) {
      offeredPreviewCardIdsRef.current.clear();
      return;
    }
    if (offeredPreviewCardIdsRef.current.has(cardId)) return;
    offeredPreviewCardIdsRef.current.clear();
    offeredPreviewCardIdsRef.current.add(cardId);
    emitPreviewEvent('preview_offered', 0, firstCampaignCard);
  }, [emitPreviewEvent, firstCampaignCard, isPreviewDialMethod]);

  /* The placing hold ends when its job is done: the call is on screen (from
     then on the session itself stops the countdown and blocks "not dialled"),
     another lead is on screen, or nothing came of the press within 15 s - then
     the countdown carries on as before. */
  const sessionIdsKey = Object.keys(sessions || {}).sort().join('|');
  useEffect(() => {
    if (!placingCallCardId) return;
    const stop = () => {
      placingCallCardIdRef.current = '';
      setPlacingCallCardId('');
    };
    const baseline = new Set(placingBaselineSessionIdsRef.current);
    const newCallOnScreen = sessionIdsKey.split('|').some((id) => id && !baseline.has(id));
    if (newCallOnScreen || placingCallCardId !== String(firstCampaignCard?._id || '').trim()) {
      stop();
      return;
    }
    const timer = window.setTimeout(stop, 15000);
    return () => window.clearTimeout(timer);
  }, [firstCampaignCard?._id, placingCallCardId, sessionIdsKey]);

  const handleCall = useCallback(async () => {
    if (!isRegistered) return;
    if (!normalizedContactNumber) return;

    /* Hold the countdown from the press on (see placingCallCardId). */
    const placingCardId = String(firstCampaignCard?._id || '').trim();
    const stopPlacing = () => {
      placingCallCardIdRef.current = '';
      setPlacingCallCardId('');
    };
    placingBaselineSessionIdsRef.current = Object.keys(sessions || {});
    placingCallCardIdRef.current = placingCardId;
    setPlacingCallCardId(placingCardId);

    /* Preview dials from the browser, so the calling hours are held here as
       well as on the server: a call outside them is refused with the same
       popup the engine's stop produces. */
    const hoursCampaign = campaignDetailForWait || activeCampaign;
    if (hoursCampaign && !campaignWindow(hoursCampaign).open) {
      stopPlacing();
      window.dispatchEvent(new CustomEvent('mcm:campaign-hours-closed', { detail: hoursCampaign }));
      return;
    }

    const validationResult = await validateLeadBeforeCall(firstCampaignCard);
    if (!validationResult.valid) {
      stopPlacing();
      if (validationResult.shouldRefresh) {
        showLeadValidationRefreshAlert(validationResult.message);
      }
      return;
    }

    const campaignUuid = activeCampaignId || firstCampaignCard?.campaignId?.trim() || '';
    const campaignDisplayName =
      activeCampaignName || firstCampaignCard?.campaignDetail?.campaignName?.trim() || '';
    const campaignDialMethod =
      activeCampaignDialMethod || firstCampaignCard?.campaignDetail?.campaignType?.trim() || '';
    const contactName = firstCampaignCard?.contactName?.trim() || '';
    const contactUuid = firstCampaignCard?.contactId?.trim() || '';
    const campaignNumberUuid = firstCampaignCard?._id?.trim() || '';
    const randomCallerId =
      String(activeCampaign?.selectedCallerId || '').trim() ||
      pickCallerId(
        activeCampaign?.callerId,
        activeCampaign?.rotateCallerId,
        normalizedContactNumber,
      );

    const extraHeaders = [
      `X-CampaignUuid: ${campaignUuid}`,
      `X-CampaignName: ${campaignDisplayName}`,
      `X-CampaignType: ${campaignDialMethod}`,
      `X-ContactName: ${contactName}`,
      `X-ContactUuid: ${contactUuid}`,
      `X-CampaignNumberUuid: ${campaignNumberUuid}`,
      `X-CallerId: ${randomCallerId}`,
    ];

    if (isPreviewDialMethod) emitPreviewEvent('preview_dialled', previewSecondsUsed(), firstCampaignCard);
    if (!makeCall(normalizedContactNumber, { extraHeaders })) stopPlacing();
  }, [
    emitPreviewEvent,
    isPreviewDialMethod,
    previewSecondsUsed,
    activeCampaign?.callerId,
    activeCampaign?.selectedCallerId,
    activeCampaignDialMethod,
    activeCampaignId,
    activeCampaignName,
    firstCampaignCard?.campaignDetail?.campaignName,
    firstCampaignCard?.campaignDetail?.campaignType,
    firstCampaignCard?.campaignId,
    firstCampaignCard?.contactId,
    firstCampaignCard?.contactName,
    firstCampaignCard?._id,
    isRegistered,
    makeCall,
    normalizedContactNumber,
    showLeadValidationRefreshAlert,
    validateLeadBeforeCall,
    campaignDetailForWait,
    activeCampaign,
    sessions,
  ]);

  useEffect(() => {
    if (!isBrowserDialedProgressive) return;
    if (!canCall) return;
    // An ended/failed campaign session remains present during wrap-up. Treat it as
    // active workflow state so changing dialpad views cannot re-dial its lead.
    if (hasLiveDialpadSession || hasCampaignSessionForCurrentCampaign) return;

    const progressiveContactKey =
      firstCampaignCard?._id?.trim() ||
      firstCampaignCard?.contactId?.trim() ||
      normalizedContactNumber ||
      '';
    if (!progressiveContactKey) return;
    if (progressiveAutoDialContactKey === progressiveContactKey) return;

    // Keep this key in DialpadProvider-backed campaign state. The campaign overview
    // unmounts in Micro view, while refs owned by this component do not survive.
    setActiveCampaign((prev: any) => ({
      ...(prev || {}),
      progressiveAutoDialContactKey: progressiveContactKey,
    }));
    handleCall();
  }, [
    canCall,
    firstCampaignCard?._id,
    firstCampaignCard?.contactId,
    hasCampaignSessionForCurrentCampaign,
    hasLiveDialpadSession,
    handleCall,
    isBrowserDialedProgressive,
    normalizedContactNumber,
    progressiveAutoDialContactKey,
    setActiveCampaign,
  ]);

  const applyNewCampaignContacts = useCallback(
    (rows: any[] | null) => {
      // Always restart preview timer for freshly loaded lead cards.
      previewTimerReferenceMapRef.current = {};
      previewTimerSnapshotRef.current = previewTimeSeconds;
      const callableContacts = Array.isArray(rows)
        ? rows.filter((contact) => !isScheduledForFuture(contact))
        : rows;

      // A completed contact-list request represents a new progressive auto-dial
      // opportunity, even when the backend intentionally returns a retry lead.
      setActiveCampaign((prev: any) =>
        prev
          ? {
              ...prev,
              progressiveAutoDialContactKey: '',
            }
          : prev,
      );
      setCampaignContactCards(callableContacts);
    },
    [previewTimeSeconds, setActiveCampaign, setCampaignContactCards],
  );

  const triggerPredictiveCampaignFlow = useCallback(async () => {
    if (!socketEventsManager || !resolvedCampaignId || !currentUserUuid) return;

    socketEventsManager.emit(
      'campaign-system-events',
      {
        body: {
          campaignId: resolvedCampaignId,
          queue: activeCampaign?.queue || '',
          user_uuid: currentUserUuid,
          userDetail: userDetailsPayload,
        },
      },
      (res: any) => {
        const campaignStatusFromEvent = getCampaignStatus(res);
        if (isCampaignStopStatus(campaignStatusFromEvent)) {
          setCampaignContactCards([]);
          setActiveCampaign((prev: any) => ({
            ...(prev || {}),
            manualStatus: campaignStatusFromEvent,
          }));
          return;
        }
      },
    );

    try {
      await makeCallQueueAvailable({
        campaign_uuid: resolvedCampaignId,
        status: 'Available',
        state: 'Waiting',
        /* This tab's SIP identity: the queue rings this tab, not every tab
           of the login. See lib/ring-contact-payload.ts for why the key is
           omitted rather than sent empty. */
        ...sipContactField(sipContact),
      });
    } catch (error) {
      console.error('makeCallQueueAvailable failed for predictive campaign:', errorText(error));
    }
  }, [
    activeCampaign?.queue,
    currentUserUuid,
    resolvedCampaignId,
    setActiveCampaign,
    setCampaignContactCards,
    socketEventsManager,
    userDetailsPayload,
  ]);

  const handleSkip = useCallback(
    (
      status: CampaignSkipStatus = 'SKIPPED',
      options?: {
        isManual?: boolean;
        dispositionId?: string;
        dispositionName?: string;
        note?: string;
      },
    ) => {
      if (isSkipLoading) return;
      if (!socketEventsManager || !resolvedCampaignId || !currentUserUuid || !currentCompanyUuid)
        return;
      /* "Not dialled" is only ever the countdown running out. Once Call now
         was pressed for this lead, or any call is up, it is not true - and the
         server takes it at its word: the lead goes back to the list with its
         lock dropped, mid-call, for the next agent to be handed. */
      if (status === 'NOT_DIALED') {
        const cardId = String(firstCampaignCard?._id || '').trim();
        if ((cardId && placingCallCardIdRef.current === cardId) || hasLiveDialpadSession) return;
      }

      /* How long the agent looked at the record. The ring timer reports the
         seconds LEFT, and that number used to be sent as the dwell time - so a
         skip after five seconds of a thirty-second preview was recorded as
         twenty-five, and a lead that timed out was recorded as zero. */
      const durationSnapshot =
        !isBrowserDialedProgressive && previewTimeSeconds > 0
          ? Math.max(
              0,
              Math.floor(previewTimeSeconds) - Math.max(0, Math.floor(previewTimerSnapshotRef.current)),
            )
          : 0;

      setIsSkipLoading(true);
      lastSkipAtRef.current = Date.now();
      if (isPreviewDialMethod)
        emitPreviewEvent(
          'preview_skipped',
          durationSnapshot,
          firstCampaignCard,
          previewSkipReason(status),
        );
      if (options?.isManual) {
        handleAlert({ text: 'Contact Skipped', type: 'success' });
      }

      try {
        emitWithAck(
          (onAck) =>
            socketEventsManager.emit(
              'campaign-skip-lead',
              {
                body: {
                  campaignId: resolvedCampaignId,
                  campaignNumberId: firstCampaignCard?._id?.trim() || '',
                  userDetail: userDetailsPayload,
                  next_action: {
                    campaign_number: {
                      ...firstCampaignCard,
                    },
                    status,
                    duration: durationSnapshot,
                    ...(options?.dispositionId
                      ? {
                          dispositionId: options.dispositionId,
                          dispositionName: options.dispositionName,
                        }
                      : {}),
                    /* Only sent when the agent actually wrote something, so an
                       empty box does not overwrite a note left by an earlier
                       skip. */
                    ...(options?.note ? { note: options.note } : {}),
                  },
                },
              },
              onAck,
            ),
          {
            what: 'pass on this contact',
            /* The acknowledgement used to be thrown away, so a skip the server
               never received looked exactly like one it did: the card emptied,
               the lead stayed reserved, and nobody found out. */
            onAck: () => {},
            onTimeout: (message) => handleAlert({ text: message, type: 'error' }),
          },
        );

        if (isServerDialedCampaign) {
          void triggerPredictiveCampaignFlow().finally(() => {
            if (!isDialpadOpen) {
              openDialpad('maxi');
            }
            setIsSkipLoading(false);
          });
          return;
        }

        setCampaignContactCards([]);
        setActiveCampaign((prev: any) => ({
          ...(prev || {}),
          manualStatus: 'PROCESSING',
          nextContactDelayMs: isPreviewDialMethod
            ? PREVIEW_SKIP_NEXT_CONTACT_DELAY_MS
            : PROGRESSIVE_SKIP_NEXT_CONTACT_DELAY_MS,
          deferredNextAction: {
            campaign_number: {
              ...firstCampaignCard,
            },
            status,
            duration: durationSnapshot,
          },
        }));
        if (!isDialpadOpen) {
          openDialpad('maxi');
        }
        setIsSkipLoading(false);
      } catch {
        setIsSkipLoading(false);
      }
    },
    [
      currentCompanyUuid,
      currentUserUuid,
      firstCampaignCard,
      hasLiveDialpadSession,
      isDialpadOpen,
      isBrowserDialedProgressive,
      isPreviewDialMethod,
      isServerDialedCampaign,
      isSkipLoading,
      emitPreviewEvent,
      openDialpad,
      previewTimeSeconds,
      resolvedCampaignId,
      triggerPredictiveCampaignFlow,
      setCampaignContactCards,
      socketEventsManager,
      setActiveCampaign,
      userDetailsPayload,
    ],
  );

  const handlePreviewTimerValueChange = useCallback((remainingSeconds: number) => {
    previewTimerSnapshotRef.current = Math.max(0, Math.floor(remainingSeconds));
  }, []);

  const tryfetchingNewContacts = useCallback(() => {
    if (isTryFetchingContactsPendingRef.current) return;
    if (!socketEventsManager || !resolvedCampaignId || !currentUserUuid || !currentCompanyUuid)
      return;

    // Seconds spent on the record, not seconds left on the clock (see handleSkip).
    const durationSnapshot = Math.max(
      0,
      Math.floor(previewTimeSeconds || 0) - Math.floor(previewTimerSnapshotRef.current || 0),
    );
    const defaultNextActionPayload = {
      campaign_number: {
        ...firstCampaignCard,
      },
      status: '',
      duration: durationSnapshot,
    };
    const resolvedNextActionPayload =
      deferredNextActionFromCampaign !== undefined
        ? deferredNextActionFromCampaign
        : defaultNextActionPayload;

    isTryFetchingContactsPendingRef.current = true;
    try {
      if (isServerDialedCampaign) {
        void triggerPredictiveCampaignFlow().finally(() => {
          if (!isDialpadOpen) {
            openDialpad('maxi');
          }
          isTryFetchingContactsPendingRef.current = false;
        });
        return;
      }

      const previewContactListBody: Record<string, any> = {
        campaignId: resolvedCampaignId,
        user_uuid: currentUserUuid,
        company_uuid: currentCompanyUuid,
        userDetail: userDetailsPayload,
      };
      if (resolvedNextActionPayload !== null) {
        previewContactListBody.next_action = resolvedNextActionPayload;
      }

      emitWithAck(
        (onAck) =>
          socketEventsManager.emit(
            'campaign-preview-contact-list',
            {
              body: previewContactListBody,
            },
            onAck,
          ),
        {
          what: 'fetch the next contact',
          /* Without a timeout the "a fetch is in flight" flag was only ever
             cleared inside this callback, so one lost acknowledgement left the
             waiting ring restarting every cycle and never asking again. */
          onTimeout: (message) => {
            isTryFetchingContactsPendingRef.current = false;
            handleAlert({ text: message, type: 'error' });
          },
          onAck: (res: any) => {
          const campaignStatus = getCampaignStatus(res);
          if (isCampaignStopStatus(campaignStatus)) {
            setCampaignContactCards([]);
            setActiveCampaign((prev: any) => ({
              ...(prev || {}),
              manualStatus: campaignStatus,
            }));
            isTryFetchingContactsPendingRef.current = false;
            return;
          }

          const rows = getCampaignRows(res);
          const emptyOfferPayload = rows.length ? null : getCampaignPayload(res);
          setOfferReason(String(emptyOfferPayload?.reason || '').trim());
          const heldUntilMs = emptyOfferPayload?.heldUntil
            ? new Date(emptyOfferPayload.heldUntil).getTime()
            : NaN;
          setOfferHeldUntil(Number.isFinite(heldUntilMs) ? heldUntilMs : null);
          const callableContacts = rows.filter((contact: any) => !isScheduledForFuture(contact));
          const nextRetryAt = rows.reduce((earliest: number | null, contact: any) => {
            const retryDate = contact?.startExecutionDate || contact?.sipcallDetail?.[0]?.retryDate;
            const retryTime = retryDate ? new Date(retryDate).getTime() : NaN;

            if (!Number.isFinite(retryTime) || retryTime <= Date.now()) return earliest;
            return earliest === null ? retryTime : Math.min(earliest, retryTime);
          }, null);
          /* A lead in hand: the campaign's wait after a call. Nothing to
             offer: the company's check-for-leads interval, shortened to the
             next scheduled retry when that comes sooner (campaign-timers.ts). */
          const nextDelayMs = nextOfferDelayMs({
            callableCount: callableContacts.length,
            nextRetryAt,
            nowMs: Date.now(),
            waitAfterCallMs: waitAfterCallMsRef.current,
            contactRetryMs: contactRetryMsRef.current,
          });

          setActiveCampaign((prev: any) =>
            prev
              ? {
                  ...prev,
                  manualStatus: campaignStatus,
                  deferredNextAction: undefined,
                  nextContactDelayMs: nextDelayMs,
                }
              : prev,
          );
            applyNewCampaignContacts(rows);
            if (!isDialpadOpen) {
              openDialpad('maxi');
            }
            isTryFetchingContactsPendingRef.current = false;
          },
        },
      );
    } catch {
      isTryFetchingContactsPendingRef.current = false;
    }
  }, [
    currentCompanyUuid,
    currentUserUuid,
    firstCampaignCard,
    isDialpadOpen,
    isServerDialedCampaign,
    openDialpad,
    deferredNextActionFromCampaign,
    previewTimeSeconds,
    resolvedCampaignId,
    applyNewCampaignContacts,
    triggerPredictiveCampaignFlow,
    setActiveCampaign,
    setCampaignContactCards,
    socketEventsManager,
    userDetailsPayload,
  ]);

  useEffect(() => {
    if (!leadValidationAlert.open) {
      if (leadValidationCountdownTimeoutRef.current) {
        clearTimeout(leadValidationCountdownTimeoutRef.current);
        leadValidationCountdownTimeoutRef.current = null;
      }
      return;
    }

    if (leadValidationAlert.countdown <= 0) {
      const shouldRefresh = leadValidationAlert.shouldRefresh;
      setLeadValidationAlert({
        open: false,
        message: '',
        countdown: 3,
        shouldRefresh: false,
      });
      if (shouldRefresh) {
        setActiveCampaign((prev: any) => ({
          ...(prev || {}),
          manualStatus: 'PROCESSING',
          nextContactDelayMs: 0,
        }));
        tryfetchingNewContacts();
      }
      return;
    }

    leadValidationCountdownTimeoutRef.current = setTimeout(() => {
      setLeadValidationAlert((prev) => ({
        ...prev,
        countdown: Math.max(0, prev.countdown - 1),
      }));
    }, 1000);

    return () => {
      if (leadValidationCountdownTimeoutRef.current) {
        clearTimeout(leadValidationCountdownTimeoutRef.current);
        leadValidationCountdownTimeoutRef.current = null;
      }
    };
  }, [leadValidationAlert, setActiveCampaign, tryfetchingNewContacts]);

  const handleEmptyQueueTimerEnds = useCallback(() => {
    if (!shouldShowProcessingLoopTimer) return;
    tryfetchingNewContacts();
    setEmptyQueueTimerRunId((previousValue) => previousValue + 1);
  }, [shouldShowProcessingLoopTimer, tryfetchingNewContacts]);

  /* First record after an automatic join. `campaignContactCards` starts as
     null - "nobody has asked yet" - and this panel renders nothing while it
     is null (see the guard before the return). A manual Join fills it from
     the join's own answer, so the loop below it starts. An automatic join
     (the workspace, the layout's joiner, "Open dialer") sets the campaign
     and nothing else, so on 14 Sep the agent sat on "Standing by" with five
     contacts due and the server never received a single request. So: a
     running, agent-dialled campaign with an unasked list asks now, and the
     list becomes "asked and empty" so the countdown loop takes over. */
  useEffect(() => {
    if (campaignContactCards !== null) return;
    if (isServerDialedCampaign || !isManualProcessing || !resolvedCampaignId) return;
    setCampaignContactCards([]);
    tryfetchingNewContacts();
  }, [
    campaignContactCards,
    isManualProcessing,
    isServerDialedCampaign,
    resolvedCampaignId,
    setCampaignContactCards,
    tryfetchingNewContacts,
  ]);

  const handleLeaveCampaign = useCallback(async () => {
    if (hasCampaignSessionForCurrentCampaign) {
      handleAlert({
        text: 'There is an active call going on. Disposition the call first.',
        type: 'error',
      });
      return;
    }

    /* Leaving a campaign is not a break. The leave event below tells the
       engine to stop offering this person calls; their duty on every other
       queue is untouched. */
    try {
      /* nothing to write before the leave event */
    } finally {
      socketEventsManager?.emit('campaign-event-logs', {
        campaignDetail: {
          campaignName,
          campaignId: resolvedCampaignId,
          companyId: activeCampaign?.companyId,
        },
        eventType: 'DELETE',
        userDetail: userDetailsPayload,
      });
      startCampaignClearingTimer();
      previewTimerReferenceMapRef.current = {};
      previewTimerSnapshotRef.current = 0;
      isTryFetchingContactsPendingRef.current = false;
      setEmptyQueueTimerRunId(0);
      setCampaignContactCards(null);
      setActiveCampaign(null);
      setJoinedCampaignId(null);
      clearAllSessions();
      closeDialpad();
    }
  }, [
    activeCampaign?.companyId,
    campaignName,
    hasCampaignSessionForCurrentCampaign,
    clearAllSessions,
    closeDialpad,
    isServerDialedCampaign,
    resolvedCampaignId,
    setActiveCampaign,
    startCampaignClearingTimer,
    setCampaignContactCards,
    setJoinedCampaignId,
    socketEventsManager,
    userDetailsPayload,
  ]);

  useEffect(() => {
    const activityCampaignId = String(ongoingCampaignActivity?._id || '').trim();
    if (!activityCampaignId || activityCampaignId !== resolvedCampaignId) return;

    const activityStatus = String(ongoingCampaignActivity?.campaignStatus || '')
      .trim()
      .toUpperCase();
    /* A campaign completing (the engine, or the outcome webhook after the last
       connected call) is announced the same way a pause is, and the card must
       stop offering and say it is finished rather than count down for ever. */
    if (activityStatus !== 'PAUSE' && !['COMPLETED', 'COMPLETE'].includes(activityStatus)) return;

    setCampaignContactCards([]);
    setActiveCampaign((prev: any) => ({
      ...(prev || {}),
      manualStatus: activityStatus,
    }));
    setOngoingCampaignActivity(null);
  }, [
    ongoingCampaignActivity,
    resolvedCampaignId,
    setActiveCampaign,
    setCampaignContactCards,
    setOngoingCampaignActivity,
  ]);

  /* On a campaign the server dials, the lead the switch actually connects is
     not always the one on the agent's card: the card came from the reservation
     feed, the call came from the queue. When a live session for this campaign
     names a different lead, the card is rebuilt from what the call itself
     carries, so the agent is looking at the person they are talking to. */
  useEffect(() => {
    if (!isBrowserDialedProgressive && !isServerDialedCampaign) return;
    const live = Object.values(sessions || {}).find((sessionItem: any) => {
      const st = String(sessionItem?.status || '').toLowerCase();
      if (!st || ['ended', 'failed'].includes(st)) return false;
      const sessionCampaignId = String(
        sessionItem?.campaignMetaData?.id ||
          sessionItem?.liveCallData?.campaign_uuid ||
          getHeaderFirstValue(sessionItem?.headers, 'x-campaignuuid') ||
          '',
      ).trim();
      return sessionCampaignId === resolvedCampaignId;
    }) as any;
    if (!live) return;
    const connectedLeadId = String(
      live?.liveCallData?.campaign_number_uuid ||
        getHeaderFirstValue(live?.headers, 'x-campaignnumberuuid') ||
        '',
    ).trim();
    if (!connectedLeadId || connectedLeadId === String(firstCampaignCard?._id || '').trim()) return;
    const decode = (value: unknown) => {
      try { return decodeURIComponent(String(value || '')); } catch { return String(value || ''); }
    };
    setCampaignContactCards([
      {
        _id: connectedLeadId,
        campaignId: resolvedCampaignId,
        contactId: String(getHeaderFirstValue(live?.headers, 'x-contactuuid') || live?.liveCallData?.contact_uuid || '').trim(),
        contactName: decode(getHeaderFirstValue(live?.headers, 'x-contactname') || live?.liveCallData?.contact_name || live?.remoteName) || 'Unknown Contact',
        contactNumber: String(campaignLeadOfSession(live).number || live?.remoteNumber || '').trim(),
        campaignDetail: {
          campaignName: activeCampaignName || firstCampaignCard?.campaignDetail?.campaignName,
          campaignType: activeCampaignDialMethod || firstCampaignCard?.campaignDetail?.campaignType,
        },
      } as any,
    ]);
  }, [
    sessions,
    resolvedCampaignId,
    isBrowserDialedProgressive,
    isServerDialedCampaign,
    firstCampaignCard?._id,
    firstCampaignCard?.campaignDetail?.campaignName,
    firstCampaignCard?.campaignDetail?.campaignType,
    activeCampaignName,
    activeCampaignDialMethod,
    setCampaignContactCards,
  ]);

  useEffect(() => {
    if (!socketEventsManager || !resolvedCampaignId) return;

    Object.values(sessions).forEach((session) => {
      const sessionCampaignId = String(
        session?.campaignMetaData?.id ||
          session?.liveCallData?.campaign_uuid ||
          (String(session?.liveCallData?.forward_type || '').toUpperCase() === 'CAMPAIGN'
            ? session?.liveCallData?.forward_value
            : '') ||
          getHeaderFirstValue(session?.headers, 'x-campaignuuid') ||
          '',
      ).trim();
      if (sessionCampaignId !== resolvedCampaignId) return;

      const normalizedStatus = String(session?.status || '')
        .trim()
        .toLowerCase();
      const campaignNumberId = String(
        session?.liveCallData?.campaign_number_uuid ||
          getHeaderFirstValue(session?.headers, 'x-campaignnumberuuid') ||
          firstCampaignCard?._id ||
          '',
      ).trim();
      const sipcallID = String(
        session?.liveCallData?.sip_call_id ||
          getHeaderFirstValue(session?.headers, 'x-cid') ||
          getHeaderFirstValue(session?.headers, 'call-id') ||
          session?.id ||
          '',
      ).trim();

      /* "This lead is being called": campaign-api then locks the lead to this
         agent for the whole call (and RINGING marks it IN_PROCESS, so it
         leaves everyone's waiting list). Two things kept it from ever
         working (12 Oct 2026): the server reads the request from `body`, and
         this went without one - so the user could not be read and it was
         dropped; and it was sent only in the instant the call is
         'connecting', which a fast call can skip. Without the lock the lead
         read "Not called yet" mid-call and its two-minute hold lapsed, free
         for the next agent. Only for calls the browser places (Preview and
         browser-dialled Progressive); the dialler's own calls are its
         business. */
      const leadWrapType =
        isServerDialedCampaign || session?.direction === 'incoming'
          ? ''
          : normalizedStatus === 'connecting'
            ? 'CONNECTING'
            : ['ringing', 'accepted', 'confirmed'].includes(normalizedStatus)
              ? 'RINGING'
              : '';
      if (leadWrapType && campaignNumberId) {
        const eventKey = `${leadWrapType}:${campaignNumberId}:${session?.id || sipcallID}`;
        if (!emittedCallEventKeysRef.current.has(eventKey)) {
          emittedCallEventKeysRef.current.add(eventKey);
          socketEventsManager.emit('campaign-lead-wrap', {
            body: {
              type: leadWrapType,
              campaignId: resolvedCampaignId,
              campaignNumberId,
              status: leadWrapType,
              sipcallID,
              direction: session?.direction,
              phone: firstCampaignCard?.contactNumber || session?.remoteNumber,
              didNumber:
                getHeaderFirstValue(session?.headers, 'x-callerid') ||
                activeCampaign?.selectedCallerId ||
                (Array.isArray(activeCampaign?.callerId)
                  ? activeCampaign.callerId[0]
                  : activeCampaign?.callerId),
              userDetail: userDetailsPayload,
            },
          });
        }
      }

      if (['ended', 'failed'].includes(normalizedStatus)) {
        const wrapupEventKey = `${session?.id}:${session?.endedAt || ''}`;
        if (session?.id && !wrapupStartedAtBySessionRef.current[String(session.id)]) {
          wrapupStartedAtBySessionRef.current[String(session.id)] =
            Number(session?.endedAt) > 0 ? Number(session.endedAt) : Date.now();
        }
        if (emittedWrapupEventKeysRef.current.has(wrapupEventKey)) return;

        emittedWrapupEventKeysRef.current.add(wrapupEventKey);
        socketEventsManager.emit('callcenter.agent-wrapup-started', {
          type: 'agent-wrapup-started',
          agentName: `${userDetailsPayload.extension}@${userDetailsPayload.domain}`,
          status: 'Wrap-Up',
          queue: activeCampaign?.queue || '',
          wrapupDuration: activeCampaign?.dialerSetting?.wrapup_time ?? 0,
          timestamp: new Date().toISOString(),
          start_time: '',
          answered_time: '',
        });
      }
    });
  }, [
    activeCampaign?.callerId,
    activeCampaign?.selectedCallerId,
    activeCampaign?.dialerSetting?.wrapup_time,
    activeCampaign?.queue,
    firstCampaignCard?._id,
    firstCampaignCard?.contactNumber,
    isServerDialedCampaign,
    resolvedCampaignId,
    sessions,
    socketEventsManager,
    userDetailsPayload,
  ]);

  /* A wrap-up ends when its ended session is cleared (timer ran out, "Next
     contact", or the no-answer strip moved on). The seconds are reported for
     the agent-day report. */
  useEffect(() => {
    const started = wrapupStartedAtBySessionRef.current;
    Object.keys(started).forEach((sessionId) => {
      if (sessions?.[sessionId]) return;
      const seconds = Math.max(0, Math.round((Date.now() - started[sessionId]) / 1000));
      delete started[sessionId];
      emitPreviewEvent('wrapup_ended', seconds);
    });
  }, [emitPreviewEvent, sessions]);

  /* Closing or reloading the tab during a server-dialled campaign.

     This used to POST the agent's duty to On Break / Idle with a keepalive
     fetch. A reload, a link out of the page or a crash therefore changed the
     person's duty without them asking and without a history row (live test,
     9 Sep 18:20: the chip flipped to On break on a plain navigation). Duty is
     the person's own; a browser going away is not a break. The server's
     Disconnected sweep already takes a lost tab out of the queues.

     What the engine needs to know is that this person has left the campaign,
     which is what the Leave button says: the join ledger's DELETE. It goes on
     the socket that is already open; there is no HTTP leave route to fall
     back to (the gateway's /api/campaign/join/upsert reaches nothing), so it
     is best effort - the sweep is the backstop. */
  useEffect(() => {
    if (!resolvedCampaignId || !isServerDialedCampaign) return;

    let didRunUnloadCleanup = false;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!didRunUnloadCleanup) {
        didRunUnloadCleanup = true;
        try {
          socketEventsManager?.emit('campaign-event-logs', {
            campaignDetail: {
              campaignName,
              campaignId: resolvedCampaignId,
              companyId: activeCampaign?.companyId,
            },
            eventType: 'DELETE',
            userDetail: userDetailsPayload,
          });
        } catch {
          // Browser unload cleanup is best-effort.
        }
      }

      event.preventDefault();
      event.returnValue = '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload as EventListener);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload as EventListener);
    };
  }, [
    activeCampaign?.companyId,
    campaignName,
    isServerDialedCampaign,
    resolvedCampaignId,
    socketEventsManager,
    userDetailsPayload,
  ]);

  /* ── The campaign call screen (fullPage only) ─────────────────────────
     Presentation, read from what this card already holds: the lead cards,
     the engine's live board ("campaign-live-stats", received above), the
     campaign document and the agent's duty. Nothing below fetches, emits or
     times anything. The queue column is rendered AFTER the card's own
     element, so the card keeps its place in the tree on every screen size. */
  const dialMode = dialModeOf(campaignTypeValue);
  /* Preview: the campaign's leads still waiting to be called (requestStatus
     SCHEDULED), oldest first - the prototype's "Up next" list, read-only. The
     server hands each agent ONE lead at a time (campaign-api reserves it so no
     two agents preview the same person), so these are shown, not picked: each
     comes to this agent or a teammate when it is due. Quiet on failure - the
     column simply shows only the agent's own lead, as before. */
  const waitingLeads = useQuery({
    queryKey: ['campaignWaitingLeads', String(campaignId || '')],
    queryFn: () =>
      getCampaignActivtyLogs(
        {
          page: 1,
          limit: 25,
          sort: { key: 'createdAt', desc: false },
          filters: [
            { key: 'campaign_uuid', value: campaignId },
            { key: 'PendingCall', value: true },
          ],
        },
        { hideToastOnError: true },
      ),
    select: (response: any) => ({
      rows: (response?.data?.data?.result?.rows || []) as any[],
      total: Number(response?.data?.data?.result?.total) || 0,
    }),
    enabled: fullPage && dialMode === 'Preview' && Boolean(campaignId),
    refetchInterval: 30 * 1000,
    staleTime: 15 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const freshBoard =
    liveStats &&
    String(liveStats?.campaignId || '') === String(resolvedCampaignId || '') &&
    Date.now() - Number(liveStats?.receivedAt || 0) <= LIVE_BOARD_MAX_AGE_MS
      ? liveStats
      : null;
  const boardLines: any[] =
    freshBoard && Array.isArray(freshBoard?.calls?.rows)
      ? freshBoard.calls.rows.filter((row: any) => {
          const st = String(row?.status || '').toLowerCase();
          return Boolean(st) && st !== 'ended';
        })
      : [];
  /* Who this agent is on the board: their extension, or this tab's SIP
     contact when the switch named the leg rather than the person. */
  const campaignMe = { extension: userDetailsPayload.extension, sipContact };
  const notReady = Boolean(myDuty && myDuty.duty !== 'on_duty');
  const waitingTitle = notReady
    ? 'No calls until you’re ready'
    : dialMode === 'Inbound'
      ? 'Waiting for the next caller'
      : /* Progressive and Predictive alike: the dialler rings one line per
           free agent of the team, and a line belongs to nobody until a
           person answers it - so it is never "your" call before then. */
        'Dialling for your team — you’ll be connected when someone answers';

  const queueColumn = fullPage ? (() => {
    const STAGE: Record<string, [string, number]> = {
      dialing: ['dial', 20],
      ringing: ['rng', 55],
      answered: ['ok', 80],
      offering: ['ok', 90],
      talking: ['ok', 100],
    };
    /* Whose each line is, from the dialler's board: who it was dialled for,
       and who it is offered to or talking to now - "Connected to you", or
       "Connected to Neel Sahani (ext 8706)" (15 Oct 2026: every agent saw
       "Answered" and could not tell who had picked the lead up). */
    const lineRows = boardLines.map((row: any, index: number) => {
      const st = String(row?.status || '').toLowerCase();
      const owner = describeCampaignLine(row, campaignMe, freshBoard?.agents?.rows);
      const [tone, width] = STAGE[st] || ['dial', 40];
      const attempt = Number(row?.attempt) || 0;
      const maxAttempts = Number(row?.maxAttempts) || 0;
      const attemptText = attempt
        ? maxAttempts
          ? `Attempt ${attempt} of ${maxAttempts}`
          : `Attempt ${attempt}`
        : '';
      const meta = [owner.detail, attemptText].filter(Boolean).join(' · ');
      return (
        <div
          key={String(row?.key || row?.uuid || row?.callId || index)}
          className={cn('cx-dial-ln', (owner.mine || (owner.heldForMe && !owner.agent)) && 'mine', owner.forSomeoneElse && 'theirs')}
          data-line-owner={owner.mine ? 'me' : owner.forSomeoneElse ? 'other' : 'team'}
        >
          <div className="cx-dial-lnt">
            {/* Numbers stay hidden until a person answers and is put through.
                An inbound caller is different: they rang us, and the agent
                should see who is waiting (15 Oct 2026). */}
            <b>
              {String(row?.contactName || '').trim() ||
                (dialMode === 'Inbound'
                  ? String(row?.contactNumber || row?.callerNumber || row?.caller_number || row?.number || '').trim() ||
                    `Caller ${index + 1}`
                  : `Line ${index + 1}`)}
            </b>
            <span className={cn('cx-dial-stg', tone)}>
              {/* An inbound caller the switch has picked up and nobody has
                  yet: to the agent they are waiting, not "Answered". */}
              {dialMode === 'Inbound' && st === 'answered' && !owner.agent ? 'Waiting' : owner.label}
            </span>
          </div>
          <div className={cn('cx-dial-lnbar', tone)}>
            <i style={{ width: `${width}%` }} />
          </div>
          {meta ? <div className="cx-dial-lnm">{meta}</div> : null}
        </div>
      );
    });

    const leadRows = cards.map((card: any, index: number) => {
      const held = isScheduledForFuture(card);
      const left = Number(card?.remainingCallAttempts);
      const total = Number(card?.totalCallAttempts);
      return (
        <div
          key={String(card?._id || card?.contactId || index)}
          className={cn('cx-dial-ln', index === 0 && !held && 'mine', held && 'dim')}
        >
          <div className="cx-dial-lnt">
            <b>{String(card?.contactName || '').trim() || 'Unnamed lead'}</b>
            {index === 0 && !held ? <span className="cx-dial-stg rng">On screen</span> : null}
            {held ? <span className="cx-dial-stg muted">Held</span> : null}
            {/* Their local time, as the prototype's row has it - only when
                the number itself fixes the zone. */}
            {card?.contactNumber && contactLocalTime(String(card.contactNumber)) ? (
              <span className="cx-dial-lnw">{contactLocalTime(String(card.contactNumber))}</span>
            ) : null}
          </div>
          {card?.contactNumber ? (
            <div className="cx-dial-lnnum">{String(card.contactNumber)}</div>
          ) : null}
          {Number.isFinite(left) && Number.isFinite(total) && total > 0 ? (
            <div className="cx-dial-lnm">
              Attempt {Math.min(total, total - left + 1)} of {total}
              {card?.callEndTime && !Number.isNaN(new Date(card.callEndTime).getTime())
                ? ` · last called ${new Date(card.callEndTime).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`
                : total - left === 0
                  ? ' · never called'
                  : ''}
            </div>
          ) : null}
        </div>
      );
    });

    /* The rest of the campaign's waiting leads, read-only (see waitingLeads).
       The lead already on this agent's screen is left out. */
    const onScreenNumbers = new Set(
      cards.map((card: any) => String(card?.contactNumber || '').replace(/\D/g, '')).filter(Boolean),
    );
    const waitingList = (waitingLeads.data?.rows || []).filter(
      (row: any) => !onScreenNumbers.has(String(row?.contactNumber || '').replace(/\D/g, '')),
    );
    const waitingTotal = Math.max(
      0,
      (waitingLeads.data?.total || 0) - ((waitingLeads.data?.rows || []).length - waitingList.length),
    );
    const waitingRows = waitingList.map((row: any, index: number) => {
      const made = Number(row?.totalCallAttempts) || 0;
      const lastCall = row?.callEndTime ? new Date(row.callEndTime) : null;
      return (
        <div
          key={`${String(row?.contactNumber || '')}-${index}`}
          className="cx-dial-ln dim cx-dial-ln-wait"
          title="Waiting in the list - the dialler hands it to the next free agent when it is due"
        >
          <div className="cx-dial-lnt">
            <b>{String(row?.contactName || '').trim() || 'Unnamed lead'}</b>
            {row?.contactNumber && contactLocalTime(String(row.contactNumber)) ? (
              <span className="cx-dial-lnw">{contactLocalTime(String(row.contactNumber))}</span>
            ) : null}
          </div>
          {row?.contactNumber ? <div className="cx-dial-lnnum">{String(row.contactNumber)}</div> : null}
          <div className="cx-dial-lnm">
            {made
              ? `Called ${made} time${made === 1 ? '' : 's'}${
                  lastCall && !Number.isNaN(lastCall.getTime())
                    ? ` · last ${lastCall.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`
                    : ''
                }`
              : 'Not called yet'}
          </div>
        </div>
      );
    });

    const agents = freshBoard?.agents || null;
    const leads = freshBoard?.leads || null;
    const run: any = freshBoard?.run || null;
    const pctText = (value: number) => `${value >= 10 ? Math.round(value) : Math.round(value * 10) / 10}%`;
    const dialled = Number(run?.dialed) || 0;
    const connectRate = run && dialled > 0 ? pctText(((Number(run?.answeredLive) || 0) / dialled) * 100) : '';
    const abandonCap = Number((activeCampaign as any)?.dialerSetting?.target_abandon_rate);
    const abandonText =
      run && run?.abandonRate !== undefined && run?.abandonRate !== null
        ? `${pctText((Number(run.abandonRate) || 0) * 100)}${Number.isFinite(abandonCap) && abandonCap > 0 ? ` · limit ${abandonCap}%` : ''}`
        : '';
    const agentsFree = agents && Number(agents?.total) ? `${Number(agents?.idle) || 0} of ${Number(agents.total)}` : '';
    /* The prototype's box for each mode, in its order - Pacing (Predictive),
       This campaign (the others) - with what the dialler's board really
       reports, and a figure from the next line when one is missing. */
    const candidates: Array<[string, string]> =
      dialMode === 'Predictive'
        ? [
            ['Lines in use', freshBoard ? String(boardLines.length) : 'Not reported'],
            ['Per ready agent', run && Number.isFinite(Number(run?.callsPerAgent)) && run?.callsPerAgent !== undefined ? String(Math.round(Number(run.callsPerAgent) * 10) / 10) : ''],
            ['Connect rate', connectRate ? `${connectRate} · this run` : ''],
            ['Abandoned', abandonText],
            ['Agents free', agentsFree],
            ['Due now', leads ? String(Number(leads?.due) || 0) : ''],
          ]
        : dialMode === 'Progressive'
          ? [
              ['Lines for the team', freshBoard ? String(boardLines.length) : 'Not reported'],
              ['Connect rate', connectRate ? `${connectRate} · this run` : ''],
              ['Agents free', agentsFree],
              ['Due now', leads ? String(Number(leads?.due) || 0) : ''],
            ]
          : dialMode === 'Inbound'
            ? [
                ['Calls in progress', freshBoard ? String(boardLines.length) : 'Not reported'],
                ['Agents free', agentsFree],
              ]
            : [
                ['People due now', leads ? String(Number(leads?.due) || 0) : ''],
                ['Callbacks due', leads && Number(leads?.callbacks) ? String(Number(leads.callbacks)) : ''],
                ['Agents free', agentsFree],
              ];
    const cap = dialMode === 'Predictive' ? 4 : 3;
    const facts: Array<[string, string]> = candidates.filter(([, value]) => Boolean(value)).slice(0, cap);
    /* The header already says the hours; repeated here only when there is
       little else to say, so the queue keeps its room on a short screen. */
    const hours = activeCampaign ? campaignWindow(activeCampaign).reason.replace(/\.$/, '') : '';
    if (hours && facts.length < 2) facts.push(['Hours', hours]);
    /* How this run's calls ended, from the dialler's own counts (prototype:
       "Last 10 minutes" - the board counts the whole run, and says so). */
    const results: Array<[string, number]> | null =
      run && (dialMode === 'Predictive' || dialMode === 'Progressive')
        ? [
            ['answered', Number(run?.answeredLive) || 0],
            ['machines', Number(run?.machine) || 0],
            ['no answer', Number(run?.noAnswer) || 0],
            ['busy', Number(run?.busy) || 0],
          ]
        : null;

    /* The call that is this agent's, when the board has not said so itself:
       offered to them, connected to them, or in their wrap-up. */
    /* This agent's own calls, one line each, when the board has not said so
       itself: offered to them, connected to them, on hold with them, or in
       their wrap-up. With two calls up (one held) each is its own line - the
       held one used to read "Connected to you · talking now" (20 Oct 2026). */
    const mySessionRows = (() => {
      if (dialMode === 'Preview') return [];
      if (boardLines.some((row: any) => describeCampaignLine(row, campaignMe, freshBoard?.agents?.rows).mine)) return [];
      const own = (Object.values(sessions || {}) as any[]).filter((item: any) => {
        const st = String(item?.status || '').toLowerCase();
        /* A call to the agent's own number is not "your line". */
        return Boolean(st) && st !== 'failed' && !isDirectIncomingCall(item);
      });
      const myName = ownNameOf(user);
      return own.map((item: any) => {
        const st = String(item?.status || '').toLowerCase();
        const info: any = item?.contactInfo || {};
        /* The lead, not the campaign number the dialler's call comes from. */
        const ownLead = campaignLeadOfSession(item);
        const who =
          firstCallerName(
            [
              inboundCampaignCallOfSession(item).leadName,
              ownLead.name,
              item?.liveCallData?.contact_name,
              typeof info?.name === 'string' ? info.name : '',
              [info?.first_name, info?.last_name].filter(Boolean).join(' '),
            ],
            myName,
          );
        const theirNumber = ownLead.number || String(item?.remoteNumber || '').trim();
        const offered = ['incoming', 'ringing', 'connecting'].includes(st);
        const ended = st === 'ended';
        const held = !offered && !ended && Boolean(item?.isOnHold);
        /* Connected only while the switch has really put this leg through:
           an answer still waiting for the switch is "Connecting", and a lead
           the board shows talking to somebody else is theirs (15 Oct 2026). */
        const connecting = st === 'accepted' && String(item?.direction || '') === 'incoming';
        const ownRow = boardRowForCall(freshBoard?.calls?.rows, {
          sipCallId: getHeaderFirstValue(item?.headers, 'x-cid') || String(item?.liveCallData?.sip_call_id || ''),
          leadId: ownLead.leadId,
        });
        const ownOwner = ownRow ? describeCampaignLine(ownRow, campaignMe, freshBoard?.agents?.rows) : null;
        const takenElsewhere = Boolean(ownOwner && ownOwner.stage === 'talking' && ownOwner.agent && !ownOwner.mine);
        return (
          <div
            className={cn('cx-dial-ln', !takenElsewhere && 'mine', held && 'is-held')}
            key={`mine-${String(item?.id || '')}`}
            data-line-owner={takenElsewhere ? 'other' : 'me'}
          >
            <div className="cx-dial-lnt">
              <b>
                <CallPartyName session={item} fallback={who} empty={UNKNOWN_CALLER} />
              </b>
              <span className={cn('cx-dial-stg', held ? 'warn' : 'ok')}>
                {takenElsewhere
                  ? ownOwner?.label
                  : offered
                    ? 'Being offered to you'
                    : ended
                      ? 'Your wrap-up'
                      : held
                        ? 'On hold with you'
                        : connecting
                          ? 'Connecting to you'
                          : 'Connected to you'}
              </span>
            </div>
            {theirNumber ? <div className="cx-dial-lnnum">{theirNumber}</div> : null}
            <div className="cx-dial-lnm">
              {takenElsewhere
                ? 'Answered elsewhere · this line is closing'
                : offered
                  ? 'Accept it in the middle'
                  : ended
                    ? 'Answered · in wrap-up'
                    : held
                      ? 'Answered · waiting on hold'
                      : connecting
                        ? 'Answered · putting you through'
                        : 'Answered · talking now'}
            </div>
          </div>
        );
      });
    })();

    return (
      <aside className="cx-dial-q" aria-label="Campaign queue">
        <div className="cx-dial-qh">
          <span>
            {dialMode === 'Preview'
              ? 'Up next for you'
              : dialMode === 'Inbound'
                ? 'Callers waiting'
                : 'Being dialled for the team'}
          </span>
          <span>
            {dialMode === 'Preview'
              ? waitingTotal
                ? `${cards.length + waitingTotal} left`
                : cards.length
              : freshBoard
                ? boardLines.length
                : ''}
          </span>
        </div>
        <div className="cx-dial-qscroll">
          {dialMode === 'Preview' ? (
            <>
              {leadRows.length ? (
                leadRows
              ) : (
                <div className="cx-dial-qempty">
                  <b>Nobody is lined up for you yet</b>
                  <span>{waitReason || 'The next person appears here as soon as they are due.'}</span>
                </div>
              )}
              {waitingRows.length ? (
                <>
                  <div className="cx-dial-qh cx-dial-qh-sub">
                    <span>Waiting in the list</span>
                    <span>{waitingTotal}</span>
                  </div>
                  <p className="cx-dial-qhint">
                    Read-only. Each is handed to one agent at a time as it falls due — a name here may already be on a teammate&rsquo;s screen.
                  </p>
                  {waitingRows}
                  {waitingTotal > waitingRows.length ? (
                    <p className="cx-dial-qhint">
                      and {waitingTotal - waitingRows.length} more after these
                    </p>
                  ) : null}
                </>
              ) : null}
            </>
          ) : lineRows.length || mySessionRows.length ? (
            <>
              {mySessionRows}
              {lineRows}
            </>
          ) : (
            <div className="cx-dial-qempty">
              <b>{freshBoard ? 'No line is out right now' : 'Live lines are not reported'}</b>
              <span>
                {freshBoard
                  ? campaignActivity.detail || 'The dialler has no call out for this campaign.'
                  : 'The dialler has not sent its live board to this screen yet.'}
              </span>
            </div>
          )}
          {dialMode !== 'Preview' && dialMode !== 'Inbound' ? (
            <>
              <div className="cx-dial-legend" aria-hidden="true">
                <span>
                  <i className="dial" />
                  Dialling
                </span>
                <span>
                  <i className="rng" />
                  Ringing
                </span>
                <span>
                  <i className="ok" />
                  Answered
                </span>
              </div>
              <p className="cx-dial-qnote">
                One line for each free agent on the team, each dialled for one
                agent. Whoever answers goes to that agent only, and the line says
                who. Numbers are hidden until then.
              </p>
            </>
          ) : null}
        </div>
        <div className="cx-dial-qbox">
          <div className="cx-dial-qh">
            <span>{dialMode === 'Predictive' ? 'Pacing' : 'This campaign'}</span>
          </div>
          {facts.length ? (
            facts.map(([label, value]) => (
              <div key={label} className="cx-dial-kv">
                <span>{label}</span>
                <b>{value}</b>
              </div>
            ))
          ) : (
            <p className="cx-dial-qnote">No live figures for this campaign yet.</p>
          )}
        </div>
        {results ? (
          <div className="cx-dial-resbox">
            <div className="cx-dial-qh">
              <span>This run</span>
            </div>
            <div className="cx-dial-res">
              {results.map(([label, value]) => (
                <div key={label}>
                  <b>{value}</b>
                  <span>{label}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
        <button type="button" className="cx-dial-leave" onClick={handleLeaveCampaign}>
          <LogOut aria-hidden="true" />
          Leave this campaign
        </button>
      </aside>
    );
  })() : null;

  /* The stage while nobody is on it (prototype: "Ready for the next call"):
     the band with the state, the waiting picture in the middle, and the
     dock with the agent's duty keys at the bottom. */
  const stageIcon = notReady ? <PauseCircle /> : dialMode === 'Inbound' ? <Headphones /> : <Phone />;
  const stageHead = (
    <DialpadCampaignStageHead
      icon={stageIcon}
      title={notReady ? 'You’re not ready' : 'Ready for the next call'}
      sub={[campaignName, `${dialMode} dialler`]}
    />
  );
  const waitingStage = (detail: string, extra?: string) => (
    <div className="cx-dial-ov cx-dial-stage cx-dial-waitstage">
      {stageHead}
      <div className="cx-dial-wait">
        <div className={cn('cx-dial-pulse', notReady && 'off')} aria-hidden="true">
          {notReady ? <PauseCircle /> : dialMode === 'Inbound' ? <Headphones /> : <PhoneCall />}
        </div>
        <h3>{waitingTitle}</h3>
        <p>
          {notReady
            ? 'Your place in the team is kept.'
            : `Watch the lines on the left. Their details appear here the moment someone ${dialMode === 'Inbound' ? 'calls' : 'answers'}.`}
        </p>
        {detail ? <p className="cx-dial-wait-live">{detail}</p> : null}
        {extra ? <p className="cx-dial-wait-hint">{extra}</p> : null}
      </div>
      <DialpadCampaignWaitDock />
    </div>
  );

  /* A call that is up, on a campaign whose lead card is not on screen (the
     dialler placed it, or a customer rang in): the stage names the person
     from the call itself, with the call's state on the right - the
     prototype's stage head over the customer. */
  const liveSession =
    activeSession &&
    ['accepted', 'confirmed'].includes(String(activeSession?.status || '').toLowerCase()) &&
    /* A call to the agent's own number is not this campaign's customer. */
    !isDirectIncomingCall(activeSession)
      ? activeSession
      : null;
  /* Whose details the stage shows. On a merged call the active call can be
     the agent's call to a colleague; the stage is about the campaign's
     customer - the inbound-campaign call that went into the conference, even
     when its own leg is already in wrap-up (owner, 20 Oct 2026: a lead
     merged with colleague hamza user read "Unknown caller 1000"). */
  const whoSession = useMemo(() => {
    if (!liveSession?.conferenceData) return liveSession;
    const confId = String(liveSession.conferenceData?.conference_id || '').trim();
    const others = Object.values(sessions || {}).filter((s: any) => {
      if (!s?.id || s === liveSession) return false;
      const otherConf = String(s?.conferenceData?.conference_id || '').trim();
      if (otherConf && confId && otherConf !== confId) return false;
      const st = String(s?.status || '').toLowerCase();
      return Boolean(otherConf && otherConf === confId) || st === 'ended' || st === 'accepted' || st === 'confirmed';
    }) as any[];
    const isCustomerCall = (s: any) =>
      inboundCampaignCallOfSession(s).inbound || Boolean(s?.campaignMetaData) || !/^\d{1,6}$/.test(String(s?.remoteNumber || '').trim());
    const pick = others
      .filter(isCustomerCall)
      .sort((x, y) => Number(y?.endedAt || y?.connectedAt || 0) - Number(x?.endedAt || x?.connectedAt || 0))[0];
    return pick && !isCustomerCall(liveSession) ? pick : liveSession;
  }, [liveSession, sessions]);
  const liveConnectedAt = Number(liveSession?.connectedAt || 0);
  const [freshAnswer, setFreshAnswer] = useState(false);
  useEffect(() => {
    if (!liveConnectedAt) {
      setFreshAnswer(false);
      return;
    }
    const left = 6000 - (Date.now() - liveConnectedAt);
    if (left <= 0) {
      setFreshAnswer(false);
      return;
    }
    setFreshAnswer(true);
    const id = window.setTimeout(() => setFreshAnswer(false), left);
    return () => window.clearTimeout(id);
  }, [liveConnectedAt]);
  /* Who the person on this call is. On a call the dialler put through, the
     session's remote party is the CAMPAIGN's number (the switch rang the lead
     from it and bridged this agent in), so the lead is read off the call -
     its X-CampaignNumberUuid / X-ContactNumber headers, the call's live row,
     or the domain feed - and its full record asked for exactly as the
     Preview card does (campaign-lead-identity.ts, use-campaign-lead-contact). */
  const liveLeadRow = useMemo(
    () =>
      whoSession
        ? leadRowFromLiveCalls(liveCalls, {
            campaignId: String(whoSession?.campaignMetaData?.id || activeCampaign?._id || ''),
            sipContact,
            extension: String(user?.user_info?.extension || ''),
          })
        : null,
    [activeCampaign?._id, liveCalls, whoSession, sipContact, user?.user_info?.extension],
  );
  const liveLead = useMemo(
    () => campaignLeadOfSession(whoSession, liveLeadRow),
    [liveLeadRow, whoSession],
  );
  /* A lead calling INTO this Inbound campaign may be another campaign's
     lead: the switch names that lead's row (X-LeadRowUuid) and campaign
     (X-LeadCampaignUuid / -Name), and the card shows that record - who they
     are a lead of, their list, attempts and last call - rather than an empty
     "on <this campaign> · never called" (owner, 20 Oct 2026). */
  const liveInbound = useMemo(() => inboundCampaignCallOfSession(whoSession), [whoSession]);
  const liveIsLeadCall = isInboundLeadCall(liveInbound);
  const { contact: liveLeadContact, lead: liveLeadRecord } = useCampaignLeadContact(
    fullPage && liveSession ? (liveIsLeadCall && liveInbound.leadRowId) || liveLead.leadId : null,
  );
  const liveLeadList = useLeadListName(
    fullPage && liveIsLeadCall ? liveInbound.leadCampaignId || liveInbound.campaignId : null,
    liveLeadContact,
  );
  const sessionStage = (() => {
    if (!fullPage || !liveSession) return null;
    const info: any = whoSession?.contactInfo || {};
    const merged = [info?.first_name || info?.firstName || info?.name?.first, info?.last_name || info?.lastName || info?.name?.last]
      .filter(Boolean)
      .join(' ')
      .trim();
    const leadRecord: Record<string, any> | null = liveLeadRecord || null;
    const number = String(
      liveLead.number || leadRecord?.contactNumber || whoSession?.remoteNumber || '',
    ).trim();
    /* A lead by their own record first (X-LeadContactName can be the
       caller's phone-book name); never a placeholder word or the agent's
       own name; nobody named is "Unknown caller", with the number beside
       it - the same words the calls list uses (20 Oct 2026). */
    const who =
      firstCallerName(
        [
          liveIsLeadCall ? leadRecord?.contactName : '',
          liveIsLeadCall ? liveInbound.leadName : '',
          liveLead.name,
          leadRecord?.contactName,
          whoSession?.liveCallData?.contact_name,
          merged,
          typeof info?.name === 'string' ? info.name : '',
          (whoSession as any)?.remoteName,
        ],
        ownNameOf(user),
      ) || UNKNOWN_CALLER;
    const named = who !== UNKNOWN_CALLER;
    const first = named ? who.split(/\s+/)[0] : 'The customer';
    const theirTime = number ? contactLocalTime(number) : '';
    const onHold = Boolean(liveSession?.isOnHold);
    /* A merged call: the prototype's "N on this call" block sits above the
       customer card, and the state chip says Conference (20 Oct 2026). */
    const inConference = Boolean(liveSession?.conferenceData);
    /* Connected only while really bridged: an incoming answer the switch has
       not acknowledged yet is "Connecting", and a lead the dialler's board
       shows talking to another agent is theirs - this leg is closing. */
    const stageConnecting =
      String(liveSession?.status || '').toLowerCase() === 'accepted' &&
      String(liveSession?.direction || '') === 'incoming';
    const stageRow = boardRowForCall(freshBoard?.calls?.rows, {
      sipCallId:
        getHeaderFirstValue(liveSession?.headers, 'x-cid') || String(liveSession?.liveCallData?.sip_call_id || ''),
      leadId: liveLead.leadId,
    });
    const stageOwner = stageRow ? describeCampaignLine(stageRow, campaignMe, freshBoard?.agents?.rows) : null;
    const stageElsewhere = Boolean(stageOwner && stageOwner.stage === 'talking' && stageOwner.agent && !stageOwner.mine);
    return (
      <div className="cx-dial-ov cx-dial-stage cx-dial-livestage">
        <DialpadCampaignStageHead
          name={named ? who : ''}
          title={who}
          sub={[
            number && number !== who ? <span className="cx-dial-mono">{number}</span> : '',
            campaignName,
            theirTime ? `${theirTime} their time` : '',
          ]}
          right={
            <>
              {liveSession?.isRecording ? (
                <span className="cx-dial-recchip" role="status">
                  <span className="cx-dial-sdot" aria-hidden="true" />
                  Recording
                </span>
              ) : null}
              {stageElsewhere ? (
                <span className="cx-dial-state hold" role="status" title={stageOwner?.label}>
                  <span className="cx-dial-sdot" aria-hidden="true" />
                  {stageOwner?.label}
                </span>
              ) : stageConnecting ? (
                <span className="cx-dial-state hold" role="status" title="Connecting">
                  <span className="cx-dial-sdot" aria-hidden="true" />
                  Connecting…
                </span>
              ) : (
                <span className={cn('cx-dial-state', onHold ? 'hold' : 'live')} role="status" title={onHold ? 'On hold' : inConference ? 'Conference' : 'Connected'}>
                  <span className="cx-dial-sdot" aria-hidden="true" />
                  {onHold ? 'On hold' : inConference ? 'Conference' : null}
                  <DialpadCallTimer connectedAt={liveSession?.connectedAt} />
                </span>
              )}
            </>
          }
        />
        <div className="cx-dial-sbody">
          {/* The first seconds of a call the dialler put through: the agent
              heard the zip tone, and the customer is already there. */}
          {freshAnswer && serverDialed ? (
            <div className="cx-dial-ban ok" role="status">
              <Phone aria-hidden="true" />
              <span>
                {dialMode === 'Predictive'
                  ? `Connected — ${first} is already on the line. Say hello now.`
                  : `You heard the tone — ${first} just answered.`}
              </span>
            </div>
          ) : null}
          {inConference && liveSession ? (
            <DialpadCampaignConference session={liveSession} customerName={who} customerNumber={number} />
          ) : null}
          {/* The same customer card a Preview call shows: the person, their
              company, the chips, the lead's stored record and "Last time". */}
          <DialpadCampaignCustomerCard
            lead={
              leadRecord || {
                contactName: who,
                contactNumber: number,
                ...(liveLead.leadId ? { _id: liveLead.leadId } : {}),
              }
            }
            contact={liveLeadContact}
            contactName={who}
            contactNumber={number}
            campaignName={campaignName}
            inCall
            inbound={dialMode === 'Inbound'}
            leadOf={liveIsLeadCall ? leadCallWords(liveInbound, campaignName).leadOf : ''}
            listName={liveIsLeadCall ? liveLeadList : ''}
          />
        </div>
      </div>
    );
  })();

  if (isServerDialedCampaign && dialpadScreen === 'idle' && !hasAnyDialpadSession) {
    if (fullPage) {
      return (
        <>
          {waitingStage(
            [campaignActivity.headline, campaignActivity.detail].filter(Boolean).join(' — ') ||
              (notReady
                ? waitReason
                : 'Their details appear here the moment someone answers.'),
          )}
          {queueColumn}
        </>
      );
    }
    return (
      <div className="relative mb-2 mt-1">
        <div className="rounded-xl border border-ucass-active-bg bg-gradient-to-r from-[#f8fbff] to-[#f1f7ff] p-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="relative h-11 w-11 shrink-0">
              <span className="absolute inset-0 animate-ping rounded-full bg-primary/20" />
              <span className="absolute inset-1 flex items-center justify-center rounded-full bg-primary text-white shadow-sm">
                <PhoneCall className="h-4 w-4" />
              </span>
            </div>

            <div className="min-w-0 flex-1 text-left">
              {/* The campaign's own state, in the agent's words: "Calling
                  <contact>…", "Ringing…", "Offering you a call". When the
                  engine's board is not there to say, this falls back to the
                  wording that was always here rather than inventing one. */}
              <p className="text-[12px] font-semibold text-[#183960] sm:text-sm">
                {campaignActivity.headline || 'Waiting for call'}
              </p>
              <p className="mt-0.5 text-[10px] leading-snug text-[#6a7f9e] sm:text-xs">
                {campaignActivity.detail ||
                  (campaignActivity.headline ? '' : 'Connecting you to the next campaign contact.')}
              </p>
              <div className="mt-1.5 flex min-w-0 items-center gap-1.5">
                <span className="truncate text-[10px] font-medium text-[#5a7396]">
                  {campaignName}
                </span>
                <span className="rounded-full border border-ucass-active-bg bg-ucass-active-bg px-2 py-0.5 text-[9px] font-semibold tracking-[0.04em] text-[#1f4f8f]">
                  {campaignType}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <LoaderCircle className="h-4 w-4 animate-spin text-primary" />
              <button
                type="button"
                onClick={handleLeaveCampaign}
                className="rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-700 transition hover:bg-rose-100"
              >
                Leave
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (isServerDialedCampaign) {
    return fullPage ? (
      <>
        {sessionStage}
        {queueColumn}
      </>
    ) : null;
  }

  if (campaignContactCards === null) {
    return fullPage ? (
      <>
        {dialpadScreen === 'idle' && !hasAnyDialpadSession
          ? waitingStage('The campaign brings you each person. The next one appears here as soon as it is ready.')
          : sessionStage}
        {queueColumn}
      </>
    ) : null;
  }

  const leadValidationDialog = (
    <Dialog open={leadValidationAlert.open}>
      <DialogContent
        className="z-[1401] w-[calc(100vw-2rem)] max-w-[430px] gap-0 rounded-xl border border-gray-200 bg-white p-0 shadow-2xl"
        overlayClassName="z-[1400]"
        showCloseButton={false}
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <div className="flex flex-col items-center gap-4 px-6 py-7 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <AlertTriangle className="h-6 w-6" />
          </span>
          <div className="space-y-2">
            <h3 className="text-lg font-semibold text-gray-900">Campaign lead updated</h3>
            <p className="text-sm leading-6 text-gray-600">{leadValidationAlert.message}</p>
            <p className="text-sm font-semibold text-primary">
              Fetching a new lead in {leadValidationAlert.countdown}s...
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );

  if (totalContacts === 0) {
    if (fullPage) {
      return (
        <>
          {/* During a call or its wrap-up the wait is not shown: the call is
              what is on screen. The countdown stays mounted either way (it is
              hidden, not removed), exactly as on the floating dialer. */}
          <div className={cn('cx-dial-ov cx-dial-stage cx-dial-waitstage', hasAnyDialpadSession && 'is-quiet')}>
            {stageHead}
            <div className="cx-dial-wait">
              {dialMode === 'Inbound' ? <InboundOfferNotice /> : null}
              <div
                className={cn('cx-dial-pulse', (notReady || isWaitTerminal) && 'off')}
                aria-hidden="true"
              >
                {notReady || isWaitTerminal ? <PauseCircle /> : dialMode === 'Inbound' ? <Headphones /> : <PhoneCall />}
              </div>
              <h3>
                {notReady
                  ? waitingTitle
                  : isWaitTerminal
                    ? 'Nothing to call right now.'
                    : dialMode === 'Inbound'
                      ? 'Waiting for the next caller'
                      : 'Waiting for another contact.'}
              </h3>
              {waitReason ? (
                <p>{waitReason}</p>
              ) : (
                <p>
                  {notReady
                    ? 'Your place in the team is kept.'
                    : dialMode === 'Inbound'
                      ? 'Their details appear here the moment someone calls.'
                      : 'The next person appears on the left the moment they are due.'}
                </p>
              )}
              {waitSettingHint ? <p className="cx-dial-wait-hint">{waitSettingHint}</p> : null}
              {dialMode === 'Inbound' && !notReady && !isWaitTerminal ? <InboundRoomStats board={freshBoard} /> : null}
              {/* An inbound caller arrives by phone, not on request: there is
                  no "next person" to ask the server for (17 Oct 2026). */}
              {shouldShowProcessingLoopTimer && !isWaitTerminal && dialMode !== 'Inbound' ? (
                <div className="cx-dial-wait-timer">
                  <DialpadCountdownRingTimer
                    key={`empty-queue-timer-${resolvedCampaignId || 'default'}-${emptyQueueTimerRunId}`}
                    currentTimeSeconds={nextContactDelaySeconds}
                    onTimeEnds={handleEmptyQueueTimerEnds}
                    size="compact"
                  />
                  <span>Asking for the next person when this runs out</span>
                </div>
              ) : null}
              {leadValidationDialog}
            </div>
            <DialpadCampaignWaitDock
              onTakeNow={
                /* Preview only: the agent asks for their next person a little
                   early. An inbound caller arrives by phone, not on request. */
                dialMode === 'Preview' &&
                shouldShowProcessingLoopTimer &&
                !isWaitTerminal &&
                !hasAnyDialpadSession
                  ? handleEmptyQueueTimerEnds
                  : null
              }
              takeNowLabel="Ask for the next person now"
            />
          </div>
          {sessionStage}
          {queueColumn}
        </>
      );
    }
    return (
      <div className="relative mb-2 mt-1 overflow-hidden rounded-2xl border border-ucass-active-bg bg-[radial-gradient(circle_at_20%_20%,rgba(177,211,255,0.35),transparent_48%),radial-gradient(circle_at_85%_80%,rgba(143,196,255,0.22),transparent_48%),linear-gradient(135deg,#f7fbff,#eef5ff)] px-3 py-3">
        <div className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-ucass-active-bg/70 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-7 -left-6 h-20 w-20 rounded-full bg-ucass-active-bg/70 blur-2xl" />

        <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-col items-start gap-2 text-left">
            <div className="inline-flex w-fit items-center gap-1.5 rounded-full border border-ucass-active-bg bg-white/85 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-primary">
              <Clock3 className="h-3.5 w-3.5" />
              Campaign Queue
            </div>

            <p className="text-[12px] font-semibold leading-snug text-[#183960] sm:text-sm">
              {isWaitTerminal ? 'Nothing to call right now.' : 'Waiting for another contact.'}
            </p>
            {waitReason ? (
              <p className="text-[11px] leading-snug text-[#43648f] sm:text-xs">{waitReason}</p>
            ) : null}
            {waitSettingHint ? (
              <p className="text-[11px] font-medium leading-snug text-[#183960] sm:text-xs">
                {waitSettingHint}
              </p>
            ) : null}
          </div>

          {shouldShowProcessingLoopTimer && !isWaitTerminal ? (
            <div className="self-center sm:self-auto">
              <DialpadCountdownRingTimer
                key={`empty-queue-timer-${resolvedCampaignId || 'default'}-${emptyQueueTimerRunId}`}
                currentTimeSeconds={nextContactDelaySeconds}
                onTimeEnds={handleEmptyQueueTimerEnds}
              />
            </div>
          ) : null}
        </div>
        {leadValidationDialog}
      </div>
    );
  }

  const cardBranch = (
    <div className={fullPage ? 'cx-dial-ov cx-dial-pv' : 'relative mb-2 mt-1'}>
      <Accordion
        type="single"
        collapsible
        value={accordionValue}
        onValueChange={handleAccordionValueChange}
      >
        <AccordionItem value={CAMPAIGN_OVERVIEW_ACCORDION_VALUE} className="relative border-0">
          <AccordionContent
            className={cn(
              '!pb-0 !pt-0',
              fullPage
                ? 'mb-2'
                : 'absolute bottom-[calc(100%+0.5rem)] left-0 right-0 z-20',
            )}
          >
            <DialpadCampaignContactCard
              firstCampaignCard={firstCampaignCard}
              onCall={handleCall}
              onSkip={handleSkip}
              canCall={canCall}
              canSkip={canSkip}
              /* The agent dials only in the agent-dialled modes; a
                 server-dialled campaign has nothing here to dial or to skip.
                 These three used to be keyed on isProgressiveDialMethod,
                 which was permanently false - see the rename note above. */
              showCallButton={
                isAgentDialedCampaign || Boolean((firstCampaignCard as any)?.previewOnly)
              }
              isSkipLoading={isSkipLoading}
              allowSkipping={isAgentDialedCampaign && allowSkipping}
              previewTimeSeconds={isAgentDialedCampaign ? previewTimeSeconds : 0}
              timerReferenceTimestampMs={
                isAgentDialedCampaign ? previewTimerReferenceTimestampMs : undefined
              }
              timerKey={previewTimerKey}
              onTimerValueChange={handlePreviewTimerValueChange}
              skipReasons={skipReasons}
              agentDispositions={agentDispositions}
              pauseTimer={
                interruptedByAnotherCall ||
                Boolean(placingCallCardId && placingCallCardId === String(firstCampaignCard?._id || '').trim())
              }
              fullPage={fullPage}
            />
          </AccordionContent>

          <AccordionTrigger
            variant="default"
            className="rounded-xl border border-ucass-active-bg bg-gradient-to-r from-[#f8fbff] to-[#f1f7ff] px-3 py-2 hover:no-underline"
          >
            <div className="flex w-full min-w-0 items-center justify-between gap-2 text-left">
              <p className="truncate text-[12px] font-semibold text-[#183960]">{campaignName}</p>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="rounded-full border border-ucass-active-bg bg-ucass-active-bg px-2 py-0.5 text-[10px] font-semibold tracking-[0.04em] text-[#1f4f8f]">
                  {campaignType}
                </span>
                <button
                  type="button"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    handleLeaveCampaign();
                  }}
                  className="rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 transition hover:bg-rose-100"
                >
                  Leave
                </button>
              </div>
            </div>
          </AccordionTrigger>
        </AccordionItem>
      </Accordion>
    </div>
  );

  /* The card first, the queue column after it: the card's place in the tree
     is the same on the floating dialer and on the full page. */
  return fullPage ? (
    <>
      {cardBranch}
      {queueColumn}
    </>
  ) : (
    cardBranch
  );
};

export default DialpadCampaignOverview;
