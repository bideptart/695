import type { DialpadSession } from '@/context/dialpad-context';
import { FaPhone } from '@/assets/icons';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useCompanyFeatures } from '@/hooks/rbac';
import {
  ArrowRightLeft,
  CalendarClock,
  Circle,
  FileText,
  Keyboard,
  MergeIcon,
  Mic,
  MicOff,
  NotebookPen,
  PauseCircle,
  PlayCircle,
  Sparkles,
  SquareParking,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { DialpadMaxiTab } from './dialpad-maxi-side-panel';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

/* The console's add-a-person screen, lent to this overlay so Add behaves the
   same on every page as it does on /phone. Lazy, so its stylesheet is fetched
   the first time Add is pressed rather than on every page the overlay sits on. */
const AddParticipantEmbed = lazy(() => import('@/pages/phone/console/add-participant-embed'));
/* The console's Call Park panel, lent the same way for the campaign call
   screen's Park key; it parks exactly as /phone does. */
const CallParkEmbed = lazy(() => import('@/pages/phone/console/call-park-embed'));
import DialpadConferenceMembersList from './dialpad-conference-members-list';
import DialpadDTMFPanel from './dialpad-dtmf-panel';
import DialpadMergeList from './dialpad-merge-list';
import DialpadCallsInProgress from './dialpad-calls-in-progress';
import DialpadSessionSummaryCard from './dialpad-session-summary-card';
import DialpadTransferList from './dialpad-transfer-list';
import DialpadCampaignCallSheet from './dialpad-campaign-call-sheet';
import { useCampaignAutoMerge } from '../utils/campaign-auto-merge';
import { useUser } from '@/hooks/use-user';
import { isExtensionDialTarget } from '@/lib/extension-utility';
import { getHeaderFirstValue, getMonitoringCallLabel } from '../session-display';
import { isDirectIncomingCall } from '../campaign-lead-identity';

type DialpadConnectedScreenProps = {
  session: DialpadSession | null;
  onHoldToggle: () => void;
  onMuteToggle: () => void;
  onSpeakerToggle: () => void;
  onEndCall: () => void;
  isHold: boolean;
  isMuted: boolean;
  isSpeakerOn: boolean;
  onOpenMaxiTab: (tab: DialpadMaxiTab) => void;
  /** The full-page campaign call screen: the controls are drawn as the
      prototype's dock (campaign-call-screen.css). Same actions, same rules. */
  fullPage?: boolean;
};

type DockActionProps = {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  pressed?: boolean;
  /** Why it can't be used now; a non-empty reason disables it. */
  reason?: string;
  tone?: 'mute' | 'hold' | 'rec';
};

/* One key of the campaign call screen's dock. aria-disabled rather than
   `disabled`, like ConnectedAction, so the app-wide disabled-button rule does
   not paint it as a grey slab; the reason is its tooltip. */
const DockAction = ({ label, icon, onClick, pressed, reason, tone }: DockActionProps) => (
  <button
    type="button"
    className={`cx-dial-dk${pressed && tone ? ` t-${tone}` : ''}`}
    aria-pressed={pressed === undefined ? undefined : pressed}
    aria-disabled={reason ? true : undefined}
    title={reason || label}
    onClick={() => {
      if (reason) return;
      onClick();
    }}
  >
    {icon}
    <span>{label}</span>
  </button>
);

type ConnectedActionProps = {
  label: string;
  activeLabel?: string;
  active?: boolean;
  icon: ReactNode;
  activeIcon?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  activeVariant?: 'default' | 'recording';
  className?: string;
};

type SentimentScores = {
  positive: number;
  neutral: number;
  negative: number;
};


const parseHeaderBoolean = (rawValue: unknown): boolean => {
  const normalizedValue = String(rawValue || '')
    .trim()
    .toLowerCase();
  return ['true', '1', 'yes', 'y', 'on'].includes(normalizedValue);
};

const ConnectedAction = ({
  label,
  activeLabel,
  active = false,
  icon,
  activeIcon,
  onClick,
  disabled = false,
  danger = false,
  activeVariant = 'default',
  className,
}: ConnectedActionProps) => {
  const activeBase =
    activeVariant === 'recording'
      ? 'bg-[#d62839] text-white border-[#d62839] hover:bg-[#bf2738] hover:border-[#bf2738] shadow-[0_0_0_4px_rgba(220,38,38,0.14),0_8px_16px_rgba(194,35,52,0.2)]'
      : 'bg-primary text-white border-primary hover:bg-primary hover:border-primary';

  const base = disabled
    ? 'bg-[#f7f9fd] text-[#95a4b8] border-[#e2e9f4] shadow-none'
    : danger
      ? 'bg-[#dc3545] text-white border-[#dc3545] hover:bg-[#bf2738] hover:border-[#bf2738]'
      : active
        ? activeBase
        : 'bg-ucass-active-bg text-[#224162] border-ucass-active-bg hover:bg-primary hover:text-white hover:border-primary';
  const iconMotionClass =
    active && activeVariant === 'recording' ? 'animate-[pulse_1.5s_ease-in-out_infinite]' : '';
  const labelClass = danger
    ? 'text-[#cf3647]'
    : active && activeVariant === 'recording'
      ? 'text-[#c62839]'
      : 'text-[#60708c]';

  return (
    <button
      type="button"
      onClick={() => {
        if (disabled) return;
        onClick();
      }}
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      className={`${className || ''} appearance-none border-0 bg-transparent p-0 w-full max-w-[70px] justify-self-center flex justify-center disabled:cursor-not-allowed items-center flex-col max-[380px]:max-w-[62px] sm:max-w-[76px] md:max-w-[80px] lg:max-w-[86px] ${
        disabled ? 'cursor-not-allowed' : 'cursor-pointer'
      }`}
    >
      <span
        className={`flex h-11 w-11 flex-col items-center justify-center rounded-full border shadow-[0_4px_8px_rgba(33,56,90,0.08)] transition max-[380px]:h-[38px] max-[380px]:w-[38px] sm:h-12 sm:w-12 md:h-[52px] md:w-[52px] lg:h-14 lg:w-14 ${base} ${iconMotionClass}`}
      >
        <span className="max-[380px]:[&_svg]:h-4 max-[380px]:[&_svg]:w-4">
          {active && activeIcon ? activeIcon : icon}
        </span>
      </span>
      <span
        className={`mt-1 block w-full text-center text-[9px] font-semibold max-[380px]:text-[8px] sm:mt-1.5 sm:text-[10px] md:text-[10.5px] lg:text-[11px] ${labelClass}`}
      >
        {active && activeLabel ? activeLabel : label}
      </span>
    </button>
  );
};

const HIDE_AI_ASSIST = false;

const DialpadConnectedScreen = ({
  session,
  onHoldToggle,
  onMuteToggle,
  onSpeakerToggle,
  onEndCall,
  isHold,
  isMuted,
  isSpeakerOn,
  onOpenMaxiTab,
  fullPage = false,
}: DialpadConnectedScreenProps) => {
  const { user } = useUser();
  const { features } = useCompanyFeatures();
  const { sentimentData = {}, socketEventsManager } = useSocketEvents();
  const {
    sessions,
    sendDtmf,
    activeCampaign,
    activeSpeakFirstTarget,
    handleTransfer,
    patchSession,
    activeSessionId,
    expectConference,
  } = useDialpad();
  /* "Add straight in" (the campaign call screen's Add sheet) merges the new
     call when it is answered. The job is held outside this screen so it
     survives the sheet closing; this only feeds it the latest calls. */
  useCampaignAutoMerge({
    sessions,
    activeSessionId,
    socketEventsManager,
    conferenceOwner: String(
      user?.user_info?.extension || user?.sip_credentials?.extension || user?.extension || '',
    ).trim(),
    expectConference,
  });
  const advanceCallManagementAccess =
    features?.plan_features?.advance_call_management?.access || {};
  const canShowRecordingAction = Boolean(advanceCallManagementAccess.RECORDING);
  const canShowTranscriptionAction = Boolean(advanceCallManagementAccess.TRANSCRIPTION);
  const canShowAiAssistAction = HIDE_AI_ASSIST;
  // const canShowAiAssistAction = HIDE_AI_ASSIST || Boolean(features?.plan_features?.ai?.IS_SHOW);

  const [activePanel, setActivePanel] = useState<
    'transfer' | 'merge' | 'conference-members' | 'add-user' | 'dtmf' | 'callback' | 'park' | null
  >(null);
  const [recordingOverrideBySession, setRecordingOverrideBySession] = useState<
    Record<string, boolean>
  >({});

  const closeActivePanel = useCallback(() => {
    setActivePanel(null);
  }, []);

  /* Add Call and Add User both land here. The screen that opens works out for
     itself whether the call is already a conference, so the old
     'conference' | 'pre-conference' mode no longer travels with the click. */
  const openAddUserPanel = useCallback(() => {
    setActivePanel('add-user');
  }, []);

  const sessionForStatus = useMemo<DialpadSession | null>(() => {
    if (!session) return null;
    return {
      ...session,
      isOnHold: isHold,
      isMuted,
      isSpeakerOn,
    };
  }, [isHold, isMuted, isSpeakerOn, session]);

  const isRecording = Boolean(sessionForStatus?.isRecording);
  const isInboundCall = String(sessionForStatus?.direction || '').toLowerCase() === 'incoming';
  const isOutboundCall = String(sessionForStatus?.direction || '').toLowerCase() === 'outgoing';
  const queueIdFromSession = String(sessionForStatus?.queueMetaData?.id || '').trim();
  const campaignIdFromSession = String(
    sessionForStatus?.campaignMetaData?.id || sessionForStatus?.liveCallData?.campaign_uuid || '',
  ).trim();
  const forwardTypeFromHeader = String(
    Object.entries(sessionForStatus?.headers || {}).find(
      ([headerName]) => headerName.trim().toLowerCase() === 'x-forwardtype',
    )?.[1]?.[0] || '',
  )
    .trim()
    .toUpperCase();
  const liveForwardType = String(sessionForStatus?.liveCallData?.forward_type || '')
    .trim()
    .toUpperCase();
  const liveCampaignType = String(sessionForStatus?.liveCallData?.campaign_type || '')
    .trim()
    .toUpperCase();
  const shouldForceCampaignFromHeader =
    Boolean(queueIdFromSession && campaignIdFromSession) && forwardTypeFromHeader === 'CAMPAIGN';
  const isQueueCallSession = shouldForceCampaignFromHeader ? false : Boolean(queueIdFromSession);
  const isCampaignCallSession = shouldForceCampaignFromHeader
    ? true
    : Boolean(
        campaignIdFromSession ||
        forwardTypeFromHeader === 'CAMPAIGN' ||
        liveForwardType === 'CAMPAIGN' ||
        liveCampaignType,
      );
  const isCampaignOrQueueCall = isQueueCallSession || isCampaignCallSession;
  /* Transfer, Add and Merge were held back on campaign and queue calls alike.
     A campaign call now has them exactly as any other call does (12 Oct
     2026); a plain queue call keeps the old rule. */
  const isPlainQueueCall = isQueueCallSession && !isCampaignCallSession;
  const activeCampaignId = String(activeCampaign?._id || '').trim();
  const shouldUseActiveCampaignRecordingSettings =
    isCampaignCallSession &&
    Boolean(activeCampaignId) &&
    (!campaignIdFromSession || campaignIdFromSession === activeCampaignId);
  const recordHeaderValue = Object.entries(sessionForStatus?.headers || {}).find(
    ([headerName]) => headerName.trim().toLowerCase() === 'x-record',
  )?.[1]?.[0];
  const recordDynamicHeaderValue = Object.entries(sessionForStatus?.headers || {}).find(
    ([headerName]) => headerName.trim().toLowerCase() === 'x-recorddynamic',
  )?.[1]?.[0];
  const inboundRecordEnabled = parseHeaderBoolean(recordHeaderValue);
  const inboundRecordDynamicEnabled = parseHeaderBoolean(recordDynamicHeaderValue);
  const campaignAutomaticRecordingEnabled =
    shouldUseActiveCampaignRecordingSettings &&
    Boolean((activeCampaign as any)?.settings?.recording?.automatic?.enabled);
  const campaignOnDemandRecordingEnabled =
    shouldUseActiveCampaignRecordingSettings &&
    Boolean((activeCampaign as any)?.settings?.recording?.on_demand?.enabled);

  const shouldActivateRecording = user?.settings?.recording?.automatic?.enabled
    ? user?.settings?.recording?.automatic?.value === 'all'
      ? true
      : isInboundCall
        ? user?.settings?.recording?.automatic?.value === 'incoming'
        : isOutboundCall
          ? user?.settings?.recording?.automatic?.value === 'outgoing'
          : false
    : false;

  const outboundAutomaticRecordingEnabled =
    shouldActivateRecording || campaignAutomaticRecordingEnabled;
  const outboundOnDemandRecordingEnabled =
    Boolean(user?.settings?.recording?.on_demand?.enabled) || campaignOnDemandRecordingEnabled;
  const automaticRecordingEnabled = isInboundCall
    ? inboundRecordEnabled
    : isOutboundCall
      ? outboundAutomaticRecordingEnabled
      : false;
  const manualRecordingOverride =
    sessionForStatus?.id &&
    Object.prototype.hasOwnProperty.call(recordingOverrideBySession, sessionForStatus.id)
      ? recordingOverrideBySession[sessionForStatus.id]
      : null;
  const isRecordingVisible =
    manualRecordingOverride === null
      ? automaticRecordingEnabled || isRecording
      : manualRecordingOverride;
  const canToggleRecording = (automaticRecordingEnabled || Boolean(sessionForStatus?.recordingLocked))
    ? false
    : isInboundCall
      ? inboundRecordDynamicEnabled
      : isOutboundCall
        ? outboundOnDemandRecordingEnabled
        : false;
  const sessionStatus = String(sessionForStatus?.status || '').toLowerCase();
  const shouldShowRecordAction = !['connecting', 'ringing'].includes(sessionStatus);
  const isSessionConnected = ['accepted', 'confirmed'].includes(sessionStatus);
  const monitoringCallLabel = getMonitoringCallLabel(
    sessionForStatus?.remoteNumber || sessionForStatus?.extension || '',
  );
  const shouldLockConnectedActions = Boolean(monitoringCallLabel);
  const isConferenceSession = Boolean(sessionForStatus?.conferenceData);
  /* On the campaign call screen a conference's people are listed inline on
     the stage, above the customer card (dialpad-campaign-conference, 20 Oct
     2026), so neither the summary bar nor the "People on this call" sheet is
     drawn here. A direct call to the agent is not on that stage. */
  const stageListsConference = Boolean(fullPage && isConferenceSession && !isDirectIncomingCall(session));
  const sessionDialTarget = String(
    sessionForStatus?.remoteNumber || sessionForStatus?.extension || '',
  ).trim();
  const isExtensionCallSession = isExtensionDialTarget(sessionDialTarget);

  useEffect(() => {
    setRecordingOverrideBySession((previousState) => {
      const existingSessionIds = new Set(Object.keys(sessions));
      let hasChanges = false;
      const nextState: Record<string, boolean> = {};

      Object.entries(previousState).forEach(([sessionId, overrideValue]) => {
        if (!existingSessionIds.has(sessionId)) {
          hasChanges = true;
          return;
        }
        nextState[sessionId] = overrideValue;
      });

      return hasChanges ? nextState : previousState;
    });
  }, [sessions]);

  useEffect(() => {
    if (!shouldLockConnectedActions) return;
    if (!activePanel) return;
    closeActivePanel();
  }, [activePanel, closeActivePanel, shouldLockConnectedActions]);

  useEffect(() => {
    if (!['ended', 'failed'].includes(sessionStatus)) return;
    if (!activePanel) return;
    closeActivePanel();
  }, [activePanel, closeActivePanel, sessionStatus]);

  const sentimentScores = useMemo<SentimentScores | null>(() => {
    const liveCallData = sessionForStatus?.liveCallData || {};
    const callIdCandidates = [
      ...(Array.isArray(liveCallData?.sip_call_ids) ? liveCallData.sip_call_ids : []),
      liveCallData?.sip_call_id,
      liveCallData?.sipCallId,
      liveCallData?.SipCallID,
      liveCallData?.call_uuid,
      liveCallData?.callUuid,
      liveCallData?.call_id,
      liveCallData?.callId,
      liveCallData?.b_leg_uuid,
      liveCallData?.leg_uuid,
      liveCallData?.member_uuid,
      liveCallData?.uuid,
      getHeaderFirstValue(sessionForStatus?.headers, 'x-cid'),
      getHeaderFirstValue(sessionForStatus?.headers, 'call-id'),
      sessionForStatus?.id,
    ]
      .map((callId) =>
        String(callId || '')
          .trim()
          .toLowerCase(),
      )
      .filter(Boolean);
    const socketSentimentScores = callIdCandidates
      .map((callId) => sentimentData?.[callId])
      .find(Boolean);
    const rawSentimentScores =
      socketSentimentScores || sessionForStatus?.liveCallData?.sentiment_scores;
    if (!rawSentimentScores) return null;

    let parsedSentimentScores: any = rawSentimentScores;
    if (typeof rawSentimentScores === 'string') {
      try {
        parsedSentimentScores = JSON.parse(rawSentimentScores);
      } catch {
        return null;
      }
    }

    if (!parsedSentimentScores || typeof parsedSentimentScores !== 'object') return null;

    const normalizeScore = (value: unknown) => {
      const parsedValue = Number(value);
      if (!Number.isFinite(parsedValue)) return 0;
      if (parsedValue < 0) return 0;
      if (parsedValue > 100) return 100;
      return parsedValue;
    };

    return {
      positive: normalizeScore(parsedSentimentScores.positive),
      neutral: normalizeScore(parsedSentimentScores.neutral),
      negative: normalizeScore(parsedSentimentScores.negative),
    };
  }, [sentimentData, sessionForStatus]);
  const hasMultipleLiveSessions = useMemo(
    () =>
      Object.values(sessions).filter(
        (sessionItem) => !['ended', 'failed'].includes(sessionItem.status),
      ).length > 1,
    [sessions],
  );
  const shouldShowMergeAction = hasMultipleLiveSessions && !isConferenceSession;
  /* The calls list ("Calls on your line") is under the summary whenever two
     calls are up and no panel has taken its place. It names the call you are
     on, its state and its clock, so the small dialer's summary card above it
     said the same thing twice and pushed the call keys out of view. */
  const callsListOnScreen =
    shouldShowMergeAction &&
    !['transfer', 'add-user', 'merge', 'conference-members', 'dtmf'].includes(String(activePanel || ''));
  const canOpenMergePanel = useMemo(() => {
    if (!sessionForStatus?.id) return false;

    const activeSessionStatus = String(sessionForStatus?.status || '').toLowerCase();
    const isActiveSessionConnected = ['accepted', 'confirmed'].includes(activeSessionStatus);
    if (!isActiveSessionConnected) return false;

    return Object.values(sessions).some((sessionItem) => {
      if (!sessionItem?.id || sessionItem.id === sessionForStatus.id) return false;
      const sessionItemStatus = String(sessionItem.status || '').toLowerCase();
      return ['accepted', 'confirmed'].includes(sessionItemStatus);
    });
  }, [sessionForStatus?.id, sessionForStatus?.status, sessions]);
  const transferNowTarget = String(activeSpeakFirstTarget || '').trim();
  const canTransferNow = Boolean(transferNowTarget && canOpenMergePanel);
  /* The campaign call screen's dock - the same actions as the round keys
     below, with the same rules, laid out as the prototype's bar. Transfer,
     Add and Merge stay unavailable on plain queue calls, exactly as the round
     keys hide them; here they say so instead of vanishing. With a second call
     up, Transfer becomes the round keys' Transfer Now. */
  const isRingingOut = ['connecting', 'ringing', 'calling', 'progress'].includes(sessionStatus);
  const lockedReason = shouldLockConnectedActions ? 'Not available while monitoring a call' : '';
  const liveReason = !isSessionConnected ? 'Available once the call connects' : lockedReason;
  const queueOnlyReason = 'Not available on queue calls yet';
  /* A conference is not transferred: the round keys offer only Add on one,
     and /phone disables Transfer. */
  const transferReason = isPlainQueueCall
    ? queueOnlyReason
    : isConferenceSession
      ? 'A conference cannot be transferred. Add someone, or leave the call.'
      : shouldShowMergeAction
        ? 'Finish or merge the other call first'
        : liveReason;
  const transferNowReason = !canTransferNow
    ? transferNowTarget
      ? 'Both calls must be connected'
      : 'Finish or merge the other call first'
    : lockedReason;
  /* Park, as on /phone: one connected call, not a conference. The panel
     itself checks the rest (the lot, the call ID) when Park is pressed. */
  const parkReason =
    liveReason ||
    (isConferenceSession
      ? 'A conference cannot be parked. Park a caller before merging, or hang up the others first.'
      : hasMultipleLiveSessions
        ? 'Park works on one call at a time. End or merge the other call first.'
        : !socketEventsManager?.connected
          ? 'The call service is unavailable. Try Park again when it reconnects.'
          : '');
  const recordReason = liveReason || (!canToggleRecording ? (isRecordingVisible ? 'Recorded by the campaign — it can’t be paused here' : 'Recording isn’t switched on for this call') : '');
  const dialedNumber = String(sessionForStatus?.remoteNumber || sessionForStatus?.extension || '').trim();
  const dock = (
    <div className={`cx-dial-calldock${isRingingOut ? ' is-ringing' : ''}`}>
      {isRingingOut ? (
        <>
          <span className="cx-dial-dtxt">
            Ringing <b className="cx-dial-mono">{dialedNumber || 'the customer'}</b>…
          </span>
          <button type="button" className="cx-dial-dbtn end" onClick={onEndCall}>
            <FaPhone className="-rotate-[135deg] h-4 w-4" />
            Cancel
          </button>
        </>
      ) : (
        <>
          <DockAction
            label={isMuted ? 'Unmute' : 'Mute'}
            icon={isMuted ? <MicOff /> : <Mic />}
            pressed={isMuted}
            tone="mute"
            reason={liveReason}
            onClick={onMuteToggle}
          />
          {/* In a conference Hold is shown greyed with its reason, as the
              prototype draws it, instead of vanishing; it does nothing. */}
          <DockAction
            label={isHold ? 'Resume' : 'Hold'}
            icon={isHold ? <PlayCircle /> : <PauseCircle />}
            pressed={isHold}
            tone="hold"
            reason={isConferenceSession ? 'People in a conference can’t be held' : liveReason}
            onClick={onHoldToggle}
          />
          <DockAction
            label={isSpeakerOn ? 'Speaker' : 'Speaker off'}
            icon={isSpeakerOn ? <Volume2 /> : <VolumeX />}
            pressed={!isSpeakerOn}
            reason={liveReason}
            onClick={onSpeakerToggle}
          />
          {/* The prototype's keypad: tones the customer hears, for their phone
              menus and PINs - the same panel and sendDtmf the phone uses. */}
          <DockAction
            label="Keypad"
            icon={<Keyboard />}
            pressed={activePanel === 'dtmf'}
            reason={liveReason}
            onClick={() => setActivePanel(activePanel === 'dtmf' ? null : 'dtmf')}
          />
          <span className="cx-dial-dksep" aria-hidden="true" />
          {shouldShowMergeAction && !isPlainQueueCall ? (
            /* The round keys' Transfer Now: hands the first call to the
               person you asked first (a speak-first consult). */
            <DockAction
              label="Transfer now"
              icon={<ArrowRightLeft />}
              reason={transferNowReason}
              onClick={() => {
                if (!transferNowTarget) return;
                handleTransfer('transfer_now', transferNowTarget);
              }}
            />
          ) : (
            <DockAction
              label="Transfer"
              icon={<ArrowRightLeft />}
              pressed={activePanel === 'transfer'}
              reason={transferReason}
              onClick={() => setActivePanel(activePanel === 'transfer' ? null : 'transfer')}
            />
          )}
          {/* With two separate calls up, Merge takes Add's place, as the
              round keys swap Add Call for Merge and /phone holds Add back. */}
          {!(shouldShowMergeAction && !isPlainQueueCall) ? (
            <DockAction
              label="Add"
              icon={<UserPlus />}
              pressed={activePanel === 'add-user'}
              reason={isPlainQueueCall ? queueOnlyReason : liveReason}
              onClick={() => (activePanel === 'add-user' ? setActivePanel(null) : openAddUserPanel())}
            />
          ) : null}
          {/* No Merge key here: "Calls on your line" above the dock has the
              one Merge, with what it does and how it went (20 Oct 2026). */}
          <DockAction
            label="Park"
            icon={<SquareParking />}
            pressed={activePanel === 'park'}
            reason={parkReason}
            onClick={() => setActivePanel(activePanel === 'park' ? null : 'park')}
          />
          <span className="cx-dial-dksep" aria-hidden="true" />
          {shouldShowRecordAction && canShowRecordingAction ? (
            <DockAction
              label={isRecordingVisible ? (canToggleRecording ? 'Pause rec' : 'Recording') : 'Record'}
              icon={<Circle />}
              pressed={isRecordingVisible}
              tone="rec"
              reason={recordReason}
              onClick={() => {
                if (!sessionForStatus?.id) return;
                const shouldStartRecording = !isRecordingVisible;
                sendDtmf(sessionForStatus.id, shouldStartRecording ? '*2' : '*3');
                setRecordingOverrideBySession((previousState) => ({
                  ...previousState,
                  [sessionForStatus.id]: shouldStartRecording,
                }));
              }}
            />
          ) : null}
          {isCampaignOrQueueCall ? (
            /* The prototype's Callback key. The booking itself is the
               wrap-up's (it is saved with the outcome); pressing this during
               the call makes the wrap-up open with the booking already up. */
            <DockAction
              label={session?.callbackRequested ? 'Callback ✓' : 'Callback'}
              icon={<CalendarClock />}
              pressed={Boolean(session?.callbackRequested) || activePanel === 'callback'}
              reason={lockedReason}
              onClick={() => {
                if (!session?.id) return;
                /* The campaign call screen asks first, in the prototype's
                   sheet; the floating dialer has no dock and never gets here. */
                if (fullPage) {
                  setActivePanel(activePanel === 'callback' ? null : 'callback');
                  return;
                }
                patchSession(session.id, { callbackRequested: !session.callbackRequested });
              }}
            />
          ) : null}
          {/* Notes and Transcript are tabs on the right of this screen, one
              press away, so the dock keeps to the prototype's keys. */}
          <span className="cx-dial-grow" />
          <button type="button" className="cx-dial-dbtn end" onClick={onEndCall}>
            <FaPhone className="-rotate-[135deg] h-4 w-4" />
            {isConferenceSession ? 'Leave call' : 'End call'}
          </button>
        </>
      )}
    </div>
  );

  return (
    <div
      className={
        fullPage
          ? /* Transfer, Add, Merge and the people on a conference open as the
               prototype's sheet over the stage (12 Oct 2026), so nothing here
               takes the customer card's height any more: no has-panel. */
            'cx-dial-incall flex h-full min-h-0 flex-col w-full'
          : 'flex h-full min-h-0 flex-col w-full'
      }
    >
      {/* On the campaign call screen the customer card above already names
          the person and shows the call's state; the summary stays only for a
          conference, where it lists who is on the call. */}
      {(!fullPage && !callsListOnScreen) || (isConferenceSession && !stageListsConference) ? (
        <div className="mb-1 ">
          <DialpadSessionSummaryCard
            session={sessionForStatus}
            onConferenceMembersClick={
              sessionForStatus?.conferenceData
                ? () => setActivePanel('conference-members')
                : undefined
            }
          />
        </div>
      ) : null}

      {/* The campaign call screen draws these four as its sheet (below). */}
      {activePanel === 'transfer' && !fullPage ? (
        <div className="min-h-0 flex-1 overflow-hidden pr-1">
          <DialpadTransferList
            onBack={closeActivePanel}
            onOpenMerge={() => setActivePanel('merge')}
          />
        </div>
      ) : activePanel === 'add-user' && !fullPage ? (
        <div className="min-h-0 flex-1 overflow-auto pr-1">
          {/* The screen works out for itself whether this is already a
              conference, so the old pre-conference / conference mode is no
              longer passed. */}
          <Suspense fallback={<div className="p-3 text-xs text-[#6b7891]">Loading…</div>}>
            <AddParticipantEmbed session={sessionForStatus} onClose={closeActivePanel} />
          </Suspense>
        </div>
      ) : activePanel === 'merge' && !fullPage ? (
        <div className="min-h-0 flex-1 overflow-hidden pr-1">
          <DialpadMergeList session={sessionForStatus} onBack={closeActivePanel} />
        </div>
      ) : activePanel === 'conference-members' && !fullPage ? (
        <div className="min-h-0 flex-1 overflow-hidden pr-1">
          <DialpadConferenceMembersList session={sessionForStatus} onBack={closeActivePanel} />
        </div>
      ) : activePanel === 'dtmf' && !fullPage ? (
        <div className="min-h-0 flex-1 overflow-hidden pr-1">
          <DialpadDTMFPanel
            session={sessionForStatus}
            onBack={closeActivePanel}
            onSendDtmf={(value) => {
              if (!sessionForStatus?.id) return;
              sendDtmf(sessionForStatus.id, value);
            }}
          />
        </div>
      ) : (
        <div className="w-full min-h-0 flex-1 flex flex-col">
          {/* Both calls on screen, with swap, hang-up-one and merge on the row
              itself (20 Sep 2026). The small phone gets the same rows as the
              full console so the two look like one product. */}
          <div className={`px-0.5 sm:px-2 md:px-3${fullPage ? ' cx-dial-cip' : ''}`}>
            <DialpadCallsInProgress
              session={sessionForStatus}
              compact={!fullPage}
              onOpenConferenceMembers={
                stageListsConference
                  ? () =>
                      document
                        .querySelector('.cx-dial [data-conference-people]')
                        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
                  : () => setActivePanel('conference-members')
              }
            />
          </div>
          {/* The campaign call screen's keypad is the prototype's sheet: it
              floats over the stage and the dock stays where it is. */}
          {fullPage && activePanel === 'dtmf' ? (
            <div className="cx-dial-sheet" role="dialog" aria-label="Keypad">
              <DialpadDTMFPanel
                fullPage
                session={sessionForStatus}
                onBack={closeActivePanel}
                onSendDtmf={(value) => {
                  if (!sessionForStatus?.id) return;
                  sendDtmf(sessionForStatus.id, value);
                }}
              />
            </div>
          ) : null}
          {/* The prototype's "Book a callback" sheet. The booking is made in
              the wrap-up and saved with the outcome (so a dropped call cannot
              lose it); this marks the call so the wrap-up opens with it up. */}
          {fullPage && activePanel === 'callback' ? (
            <div className="cx-dial-sheet cx-dial-cbsheet" role="dialog" aria-label="Book a callback">
              <div className="cx-dial-shh">
                <CalendarClock aria-hidden="true" />
                <b>Book a callback</b>
                <button
                  type="button"
                  className="cx-dial-ib"
                  aria-label="Close"
                  onClick={closeActivePanel}
                >
                  <X />
                </button>
              </div>
              <p className="cx-dial-cbtext">
                {session?.callbackRequested
                  ? 'A callback is marked for this call. Your wrap-up opens with the booking up: pick the day and time there, and it is saved with the outcome.'
                  : 'Pick the day, the time and who calls back in your wrap-up — it is saved with the outcome, so it cannot be lost if the call drops. Mark it now and the wrap-up opens with it up.'}
              </p>
              <div className="cx-dial-shf">
                {session?.callbackRequested ? (
                  <button
                    type="button"
                    className="cx-dial-btn"
                    onClick={() => {
                      if (session?.id) patchSession(session.id, { callbackRequested: false });
                      closeActivePanel();
                    }}
                  >
                    Don’t book one
                  </button>
                ) : (
                  <button
                    type="button"
                    className="cx-dial-btn primary"
                    onClick={() => {
                      if (session?.id) patchSession(session.id, { callbackRequested: true });
                      closeActivePanel();
                    }}
                  >
                    <CalendarClock aria-hidden="true" />
                    Book it in the wrap-up
                  </button>
                )}
                <button type="button" className="cx-dial-btn" onClick={closeActivePanel}>
                  Close
                </button>
              </div>
            </div>
          ) : null}
          {/* The prototype's Transfer / Add sheet (and Merge and the people on
              a conference in the same frame): it floats over the stage above
              the dock, the customer card keeps its size, and the dock key
              that opened it stays lit; ×, Escape or that key again closes it. */}
          {fullPage &&
          (activePanel === 'transfer' ||
            activePanel === 'add-user' ||
            activePanel === 'merge' ||
            (activePanel === 'conference-members' && !stageListsConference)) ? (
            <DialpadCampaignCallSheet
              mode={activePanel}
              session={sessionForStatus}
              onClose={closeActivePanel}
            />
          ) : null}
          {/* The Call Park panel floats over the right-hand column, as it does
              on /phone, so the call and the dock stay in view. */}
          {fullPage && activePanel === 'park' ? (
            <Suspense fallback={null}>
              <CallParkEmbed
                className="cx-dial-park"
                session={sessionForStatus}
                onClose={closeActivePanel}
              />
            </Suspense>
          ) : null}
          {fullPage ? dock : null}
          <div
            /* The campaign call screen draws these as its dock (above). */
            style={fullPage ? { display: 'none' } : undefined}
            className="xl:mt-4 grid grid-cols-3 gap-x-1.5 gap-y-1.5 px-0.5 max-[380px]:gap-x-1 max-[380px]:gap-y-1 sm:gap-x-2.5 sm:gap-y-2 sm:px-2 md:gap-x-3 md:gap-y-2.5 md:px-3 md:mt-3 w-full mx-auto">
            {!isConferenceSession ? (
              <ConnectedAction
                label="Hold"
                activeLabel="Unhold"
                active={isHold}
                disabled={!isSessionConnected || shouldLockConnectedActions}
                onClick={onHoldToggle}
                icon={<PauseCircle className="h-5 w-5" />}
                activeIcon={<PlayCircle className="h-5 w-5" />}
              />
            ) : null}
            <ConnectedAction
              label="Mute"
              activeLabel="Unmute"
              active={isMuted}
              disabled={!isSessionConnected || shouldLockConnectedActions}
              onClick={onMuteToggle}
              icon={<Mic className="h-5 w-5" />}
              activeIcon={<MicOff className="h-5 w-5" />}
            />
            <ConnectedAction
              label="Speaker"
              activeLabel="Speaker Off"
              active={!isSpeakerOn}
              disabled={!isSessionConnected || shouldLockConnectedActions}
              onClick={onSpeakerToggle}
              icon={<Volume2 className="h-5 w-5" />}
              activeIcon={<VolumeX className="h-5 w-5" />}
            />
            {isConferenceSession ? (
              <ConnectedAction
                label="Add User"
                active={false}
                className={isPlainQueueCall ? 'hidden' : ''}
                disabled={!isSessionConnected || shouldLockConnectedActions}
                onClick={() => openAddUserPanel()}
                icon={<UserPlus className="h-5 w-5" />}
              />
            ) : (
              <>
                <ConnectedAction
                  label="Transfer"
                  active={false}
                  className={isPlainQueueCall || shouldShowMergeAction ? 'hidden' : ''}
                  disabled={!isSessionConnected || shouldLockConnectedActions}
                  onClick={() => setActivePanel('transfer')}
                  icon={<ArrowRightLeft className="h-5 w-5" />}
                />
                <ConnectedAction
                  label="Add Call"
                  active={false}
                  className={isPlainQueueCall || shouldShowMergeAction ? 'hidden' : ''}
                  disabled={!isSessionConnected || shouldLockConnectedActions}
                  onClick={() => openAddUserPanel()}
                  icon={<UserPlus className="h-5 w-5" />}
                />
              </>
            )}
            {!shouldShowMergeAction && shouldShowRecordAction && canShowRecordingAction ? (
              <ConnectedAction
                label="Record"
                activeLabel={canToggleRecording ? 'Record' : 'Recording'}
                active={isRecordingVisible}
                disabled={!isSessionConnected || !canToggleRecording || shouldLockConnectedActions}
                onClick={() => {
                  if (!sessionForStatus?.id) return;
                  const shouldStartRecording = !isRecordingVisible;
                  sendDtmf(sessionForStatus.id, shouldStartRecording ? '*2' : '*3');
                  setRecordingOverrideBySession((previousState) => ({
                    ...previousState,
                    [sessionForStatus.id]: shouldStartRecording,
                  }));
                }}
                icon={<Circle className="h-5 w-5" />}
                activeIcon={
                  <span className="relative flex h-4 w-4 items-center justify-center">
                    <span className="absolute inline-flex h-full w-full rounded-full bg-white  animate-ping" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white shadow-[0_0_0_4px_rgba(220,38,38,0.24)]" />
                  </span>
                }
                activeVariant="recording"
              />
            ) : null}
            {shouldShowMergeAction ? (
              <>
                <ConnectedAction
                  label="Transfer Now"
                  active={false}
                  className={isPlainQueueCall ? 'hidden' : ''}
                  disabled={!canTransferNow || shouldLockConnectedActions}
                  onClick={() => {
                    if (!transferNowTarget) return;
                    handleTransfer('transfer_now', transferNowTarget);
                  }}
                  icon={<ArrowRightLeft className="h-5 w-5" />}
                />
                {/* The calls list above these keys has the one Merge (20 Oct
                    2026); a second key here did the same thing another way. */}
                <ConnectedAction
                  label="Merge"
                  active={false}
                  className="hidden"
                  disabled={!canOpenMergePanel || shouldLockConnectedActions}
                  onClick={() => setActivePanel('merge')}
                  icon={<MergeIcon className="h-5 w-5" />}
                />
              </>
            ) : null}
            {canShowTranscriptionAction && !isConferenceSession && !isExtensionCallSession ? (
              <ConnectedAction
                label="Transcript"
                active={false}
                disabled={!isSessionConnected || shouldLockConnectedActions}
                onClick={() => onOpenMaxiTab('transcript')}
                icon={<FileText className="h-5 w-5" />}
              />
            ) : null}
            {!isExtensionCallSession ? (
              <ConnectedAction
                label="Notes"
                active={false}
                disabled={!isSessionConnected || shouldLockConnectedActions}
                onClick={() => onOpenMaxiTab('notes')}
                icon={<NotebookPen className="h-5 w-5" />}
              />
            ) : null}
            {canShowAiAssistAction ? (
              <ConnectedAction
                label="AI Assist"
                active={false}
                disabled={!isSessionConnected || shouldLockConnectedActions}
                onClick={() => onOpenMaxiTab('ai-assist')}
                icon={<Sparkles className="h-5 w-5" />}
              />
            ) : null}
            <ConnectedAction
              label="Keypad"
              active={false}
              className={isCampaignOrQueueCall ? 'hidden' : ''}
              disabled={!isSessionConnected || shouldLockConnectedActions}
              onClick={() => setActivePanel('dtmf')}
              icon={<Keyboard className="h-5 w-5" />}
            />
            <ConnectedAction
              label="Hangup"
              onClick={onEndCall}
              className="col-start-2"
              icon={
                <FaPhone className="-rotate-[135deg] h-5 w-5 max-[380px]:h-4 max-[380px]:w-4" />
              }
              danger
            />
          </div>

          {sentimentScores && (
            <div className="mt-auto rounded-2xl border border-ucass-active-bg bg-[linear-gradient(180deg,#ffffff_0%,#f8fbff_100%)] px-2 py-2 ">
              <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#5d7394] max-[380px]:text-[9px] sm:text-[11px]">
                Live sentiment
              </p>

              <div className="mt-2 grid grid-cols-3 gap-2 max-[380px]:gap-1.5 sm:mt-3 sm:gap-3">
                {[
                  { label: 'Positive', value: sentimentScores.positive, color: '#22c55e' },
                  {
                    label: 'Neutral',
                    value: sentimentScores.neutral,
                    color: 'var(--color-ucass-active)',
                  },
                  { label: 'Negative', value: sentimentScores.negative, color: '#ef4444' },
                ].map((item) => {
                  // const progressAngle = Math.round(item.value * 360);
                  const progressAngle = Math.round((item.value / 100) * 360);

                  return (
                    <div key={item.label} className="flex flex-col items-center justify-center">
                      <div
                        className="relative flex h-14 w-14 items-center justify-center rounded-full max-[380px]:h-12 max-[380px]:w-12 sm:h-16 sm:w-16"
                        style={{
                          background: `conic-gradient(${item.color} ${progressAngle}deg, #e6edf9 ${progressAngle}deg)`,
                        }}
                      >
                        <div className="flex h-[80%] w-[80%] items-center justify-center rounded-full bg-white text-[#1e3352]">
                          <span className="text-[10px] font-semibold max-[380px]:text-[9px] sm:text-[11px]">
                            {/* {item.value.toFixed(2)} */}
                            {item.value.toFixed(2)}%
                          </span>
                        </div>
                      </div>
                      <p className="mt-1 text-[10px] font-medium text-[#5f7392] max-[380px]:text-[9px] sm:text-[11px]">
                        {item.label}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default DialpadConnectedScreen;
