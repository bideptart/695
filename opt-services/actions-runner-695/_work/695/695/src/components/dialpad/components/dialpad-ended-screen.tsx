import type { DialpadSession } from '@/context/dialpad-context';
import { addDncWithDetails } from '@/lib/dnc-add';
import { isServerDialed } from '@/lib/campaign-dial-mode';
import { sipContactField, automaticAvailabilityRefresh } from '@/lib/ring-contact-payload';
import { campaignLeadOfSession, sessionPartyNumber } from '../campaign-lead-identity';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
// import { cn, handleAlert } from '@/lib/utils';
import {
  addDispositionInLeadContatc,
  createEventAndTask,
  saveNoteInLeadContact,
  // queueDisposition,
} from '@/services/api';
import { WRAPUP_NOTE_MAX_LENGTH, buildWrapupNotePayload } from '@/lib/wrapup-note';
import { mayAdvanceWithoutWrapup, wrapupClockNote } from '@/lib/wrapup-presence';
import moment from 'moment';
import {
  Ban,
  CalendarClock,
  Check,
  Clock3,
  History,
  NotebookPen,
  Phone,
  PhoneOff,
  Tag,
  Trash2,
  User,
} from 'lucide-react';
import { contactLocalTime } from '@/lib/contact-local-time';
import { stageInitials } from './dialpad-campaign-stage-head';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DialpadCountdownRingTimer from './dialpad-countdown-ring-timer';
import { holdsForLabel, systemOutcomeOnTimeout, wrapupVerdict } from '@/lib/wrapup-rule';
import {
  refreshAvailabilityOnce,
  sessionDispositions,
  tickedDisposition,
  useDispositionSave,
  type DispositionItem,
} from '@/hooks/use-disposition-save';
import { useAgentDuty, useBreakReasons } from '@/hooks/use-agent-duty';
import { pickableReasons } from '@/lib/break-reasons';
import DialpadScheduleCallback from './dialpad-schedule-callback';
import {
  callbackRequirement,
  callbackZone,
  type CallbackOwner,
} from '@/lib/campaign-callback';
import DialpadSessionSummaryCard from './dialpad-session-summary-card';
import { formatDialpadDuration } from './dialpad-call-timer';
import { cn, handleAlert } from '@/lib/utils';
import { isExtensionDialTarget } from '@/lib/extension-utility';
import { getMonitoringCallLabel } from '../session-display';
import { isInsufficientInternationalCredit } from '../session-status';
import DialpadCreditNotice from './dialpad-credit-notice';
import { callerIdFromHeaders, refusedBeforeRinging, refusedCallMessage } from '@/lib/campaign-call-refused';
import { errorText } from '@/lib/request-error-redaction';

/* The prototype's do-not-call reasons, asked when the agent blocks a number. */
const DNC_REASONS = [
  'Asked not to be called',
  'Wrong number',
  'Complaint',
  'Number belongs to a child or a hospital',
  'Other',
];
/* An outcome whose name says the person must not be called again blocks the
   number whatever the box says, as the prototype's outcomes do. */
const outcomeBlocksNumber = (name: string) =>
  /do[\s-]*not[\s-]*call|don'?t\s+call|not\s+to\s+be\s+called|\bdnc\b/i.test(String(name || ''));

/* The wrap-up's seconds left, for the campaign call screen's dock sentence.
   Read from the same reference the wrap-up countdown uses; it decides
   nothing - the countdown above still ends the wrap-up. */
const WrapupClockText = ({ seconds, referenceMs }: { seconds: number; referenceMs: number }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const left = referenceMs
    ? Math.max(0, seconds - Math.floor((now - referenceMs) / 1000))
    : Math.max(0, seconds);
  return (
    <b className="cx-dial-mono">
      {String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}
    </b>
  );
};

type DialpadEndedScreenProps = {
  session: DialpadSession | null;
  onAddNotes: () => void;
  onCallAgain: () => void;
  onClose: () => void;
  /* Reach back to the side panel while wrapping up. Wrap-up is exactly when
     an agent wants the contact's details and their last few calls - to write
     the note, to book the callback, to decide the outcome - and until now the
     only way back was "Add Notes", which opens one tab of six. Optional: the
     phone console mounts this screen with no side panel to open. */
  onOpenPanelTab?: (tab: 'contact-info' | 'call-history') => void;
  /* The campaign call screen only: the same wrap-up, laid out as the owner's
     "What happened?" card. Everywhere else (the floating dialer, /phone) it
     renders exactly as before. */
  fullPage?: boolean;
};

/* The wait before the next lead is no longer a constant here. Leaving
   nextContactDelayMs unset hands the decision to dialpad-campaign-overview,
   the one reader, which resolves it from the campaign's wait_after_call, the
   company default, or the built-in number (src/lib/campaign-timers.ts). */

// const getScheduleCallbackSuccessMessage = (response: any): string => {
//   return (
//     response?.data?.data?.result?.messages ||
//     response?.data?.result?.messages ||
//     response?.data?.data?.message ||
//     response?.data?.message ||
//     'Callback scheduled successfully.'
//   );
// };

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

/** How long the no-answer strip waits before moving to the next contact.
    Long enough to read it and reach a button, short enough not to drag. */
const NO_ANSWER_STRIP_SECONDS = 10;

const DialpadEndedScreen = ({
  session,
  onAddNotes,
  onCallAgain,
  onClose,
  onOpenPanelTab,
  fullPage = false,
}: DialpadEndedScreenProps) => {
  const {
    clearAllSessions,
    clearSession,
    setCampaignContactCards,
    setActiveCampaign,
    makeCall,
    patchSession,
    sipContact,
    activeCampaign,
  } = useDialpad();
  const {
    save: saveDisposition,
    isSaving: isSavingDisposition,
    answerProblems,
    callbackProblem,
  } = useDispositionSave();
  const { setDuty, canChangeOwn: canChangeOwnDuty, mine: myDuty } = useAgentDuty();
  const { reasons: breakReasons } = useBreakReasons();
  const { socketEventsManager } = useSocketEvents();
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
  const wrapupAvailabilityCallRef = useRef<string | null>(null);
  /* What the agent is typing about this call during wrap-up.
     Wrap-up shipped with outcome buttons and an "Add Notes" button that jumps
     to another tab of the maxi dialer, so from the floating dialer there was
     nowhere to type at all. The field below lives in the wrap-up panel itself
     and saves against the same lead and the same call the disposition does. */
  const [wrapupNote, setWrapupNote] = useState('');
  const [isSavingWrapupNote, setIsSavingWrapupNote] = useState(false);
  const [wrapupNoteSavedAt, setWrapupNoteSavedAt] = useState(0);
  const [wrapupNoteError, setWrapupNoteError] = useState('');
  /* The timer callback is memoised on other things, so the text it saves has
     to be reachable through a ref rather than a closure. */
  const wrapupNoteRef = useRef('');
  wrapupNoteRef.current = wrapupNote;
  const savedWrapupNoteRef = useRef('');
  const saveWrapupNoteRef = useRef<(() => Promise<boolean>) | null>(null);
  const wrapupNoteInputRef = useRef<HTMLTextAreaElement | null>(null);
  /* The outcome the agent has chosen in this panel. Mirrored onto the session
     the moment it is picked, so the Dispositions tab, the script beside it and
     the wrap-up timer all see the same choice. */
  const [selectedDispositionId, setSelectedDispositionId] = useState('');
  const [showAllDispositions, setShowAllDispositions] = useState(false);
  /* The prototype's "Put this number on do-not-call" box (campaign call
     screen): on, why, and anything that went wrong saving it. */
  const [dncOn, setDncOn] = useState(false);
  const [dncReason, setDncReason] = useState('');
  const [dncProblem, setDncProblem] = useState('');
  const [isFinishingWrapup, setIsFinishingWrapup] = useState(false);
  const [isScheduleCallbackOpen, setIsScheduleCallbackOpen] = useState(false);
  const [noAnswerCountdown, setNoAnswerCountdown] = useState<number | null>(null);
  const [isScheduling, setIsScheduling] = useState(false);
  const unansweredCampaignHandledSessionRef = useRef<string | null>(null);
  const endedCampaignWithoutWrapupHandledSessionRef = useRef<string | null>(null);
  const currentUserUuid = user?.uuid || '';
  const currentCompanyUuid = user?.company_info?.uuid || '';

  const normalizedCause = (session?.cause || '').toLowerCase();
  const isRejectedCause = normalizedCause.includes('rejected');
  const isCreditRefusal = isInsufficientInternationalCredit(session);
  const endStatus = isCreditRefusal
    ? 'No credit'
    : session?.status === 'ended'
      ? session?.eventOriginator === 'remote'
        ? 'Remote Hung Up'
        : 'Call Ended'
      : normalizedCause.includes('no answer') ||
          normalizedCause.includes('request timeout') ||
          normalizedCause.includes('expires') ||
          normalizedCause.includes('unavailable')
        ? 'No Pickup'
        : normalizedCause.includes('busy')
          ? 'Busy'
          : isRejectedCause
            ? 'Rejected'
            : 'Call Failed';

  const causeLabel = isCreditRefusal
    ? 'Insufficient international credit'
    : session?.cause || 'No reason available';
  const queueWrapupTimeSeconds = Number(
    session?.queueMetaData?.response?.settings?.wrapup_time ?? 0,
  );
  const campaignWrapupTimeSeconds = Number(
    session?.campaignMetaData?.response?.dialerSetting?.wrapup_time ?? 0,
  );
  const queueIdFromSession = String(session?.queueMetaData?.id || '').trim();
  const campaignIdFromSession = String(session?.campaignMetaData?.id || '').trim();
  const forwardTypeFromHeader = getHeaderFirstValueFromSessionHeaders(
    session?.headers,
    'x-forwardtype',
  )
    .trim()
    .toUpperCase();
  const shouldForceCampaignFromHeader =
    Boolean(queueIdFromSession && campaignIdFromSession) && forwardTypeFromHeader === 'CAMPAIGN';
  const hasQueueWrapupTimer = Number.isFinite(queueWrapupTimeSeconds) && queueWrapupTimeSeconds > 0;
  const hasCampaignWrapupTimer =
    Number.isFinite(campaignWrapupTimeSeconds) && campaignWrapupTimeSeconds > 0;
  const wrapupTimerSource = isRejectedCause
    ? null
    : shouldForceCampaignFromHeader
      ? hasCampaignWrapupTimer
        ? 'campaign'
        : null
      : hasQueueWrapupTimer
        ? 'queue'
        : hasCampaignWrapupTimer
          ? 'campaign'
          : null;
  const wrapupTimeSeconds =
    wrapupTimerSource === 'queue'
      ? queueWrapupTimeSeconds
      : wrapupTimerSource === 'campaign'
        ? campaignWrapupTimeSeconds
        : 0;
  const shouldShowWrapupTimer = Boolean(wrapupTimerSource);
  const wrapupReferenceTimestampMs =
    session?.endedAt || session?.connectedAt || session?.startedAt || 0;
  const liveForwardType = String(session?.liveCallData?.forward_type || '')
    .trim()
    .toUpperCase();
  const liveCampaignType = String(session?.liveCallData?.campaign_type || '')
    .trim()
    .toUpperCase();
  const isQueueCallFromSession = shouldForceCampaignFromHeader
    ? false
    : Boolean(
        queueIdFromSession ||
        (liveForwardType === 'QUEUE' && String(session?.liveCallData?.forward_value || '').trim()),
      );
  const isCampaignCallFromSession = shouldForceCampaignFromHeader
    ? true
    : Boolean(campaignIdFromSession || liveForwardType === 'CAMPAIGN' || liveCampaignType);
  const campaignIdForNoAnswerFetch = String(
    campaignIdFromSession || session?.liveCallData?.forward_value || '',
  ).trim();
  /* Refused by our own phone system before anything rang (3 Nov 2026: an
     agent not allowed to call other countries, Indian leads, a +1 caller ID).
     Not a no-answer: nothing was dialled and no attempt was counted, so the
     "No answer. Next contact in 8s / Retry now" strip is not shown - it said
     the customer did not pick up, and a retry can only be refused again. */
  const isRefusedBeforeRinging = Boolean(
    isCampaignCallFromSession && !isCreditRefusal && refusedBeforeRinging(session),
  );
  const refusedMessage = isRefusedBeforeRinging
    ? refusedCallMessage({
        dialled: session?.remoteNumber,
        callerId: callerIdFromHeaders(session?.extraHeaders),
      })
    : null;
  const isOutgoingNoAnswerCampaignCall = Boolean(
    !isRefusedBeforeRinging &&
    isCampaignCallFromSession &&
    String(session?.direction || '').toLowerCase() === 'outgoing' &&
    !session?.hasAnswered &&
    ['ended', 'failed'].includes(String(session?.status || '').toLowerCase()),
  );
  /* Which of the five wrap-up rules this queue chose. Every queue call used to
     hide the close button outright, so "optional" and "cannot be skipped" were
     the same product - the supervisor's choice was saved and ignored.
     
     The half that still is not honoured is "may leave early once the call is
     labelled": whether a disposition has been picked is held in the disposition
     tab, a different component, so it is passed as false here. That makes every
     mandatory mode behave exactly as it does today, and only the modes that let
     the agent go are newly obeyed. Nothing gets stricter than it was. */
  const wrapupRule = wrapupVerdict({
    /* A queue call reads the queue's rule; a campaign call reads the
       campaign's (dialerSetting.wrapup_mode, same five values). */
    mode:
      session?.queueMetaData?.response?.settings?.after_call?.wrapup_prompt ||
      session?.campaignMetaData?.response?.dialerSetting?.wrapup_mode,
    totalSeconds: wrapupTimeSeconds,
    elapsedSeconds: wrapupReferenceTimestampMs
      ? Math.max(0, Math.floor((Date.now() - Number(wrapupReferenceTimestampMs)) / 1000))
      : 0,
    /* Set by the disposition tab: either the agent saved a label, or there
       was never one to save. A mandatory wrap-up cannot hold the agent
       hostage to a choice that does not exist - see dispositionUnavailable
       on DialpadSession. Both count as "labelled" for mayLeave. */
    hasDisposition: Boolean(session?.dispositionSaved) || Boolean(session?.dispositionUnavailable),
  });

  /* The campaign wrap-up ran out with nothing saved and the rule requires a
     label: the screen stays, at 0:00, until one is saved. Close is hidden
     for the same reason the timer no longer moves on. */
  const hasDispositionForRule =
    Boolean(session?.dispositionSaved) || Boolean(session?.dispositionUnavailable);
  const isHeldForLabel = Boolean(session?.wrapupHeld) && !hasDispositionForRule;
  const shouldHideCloseButton =
    (isQueueCallFromSession || isCampaignCallFromSession) &&
    !isRejectedCause &&
    /* Both a queue and a campaign now carry a rule of their own. */
    (!wrapupRule.mayLeave || isHeldForLabel);
  const sessionDialTarget = String(session?.remoteNumber || session?.extension || '').trim();
  const isExtensionCallSession = isExtensionDialTarget(sessionDialTarget);
  const monitorCallLabel = getMonitoringCallLabel(
    session?.remoteNumber || session?.extension || '',
  );
  const isMonitoringCall = Boolean(monitorCallLabel);
  const isEndedSession = String(session?.status || '').toLowerCase() === 'ended';
  const shouldShowMonitoringCloseButton = isMonitoringCall && isEndedSession;
  const shouldShowBottomActionButtons = !isMonitoringCall;
  const shouldShowCloseButton = shouldShowMonitoringCloseButton || !shouldHideCloseButton;

  const shouldShowCallAgainButton = !isQueueCallFromSession && !isCampaignCallFromSession;
  /* Every campaign and queue call gets the notes field, in every dialling
     mode - a server-dialled call is wrapped up exactly like a preview one.
     An extension call and a monitoring leg have no lead to write against. */
  const shouldShowWrapupPanel =
    (isQueueCallFromSession || isCampaignCallFromSession) &&
    !isExtensionCallSession &&
    !isMonitoringCall;
  const wrapupNoteFieldId = `wrapup-note-${String(session?.id || 'call')}`;

  /* Who was spoken to, and on whose behalf: the header line of the panel. */
  /* On a call the dialler put through, the session's remote party is the
     campaign's own number; the lead is read off the call instead
     (campaign-lead-identity.ts). The do-not-call button below acts on this
     number, so it must be the customer's, never the campaign's. */
  const wrapupLead = campaignLeadOfSession(session);
  const wrapupContactName =
    String(
      wrapupLead.name ||
      session?.liveCallData?.contact_name ||
        `${session?.contactInfo?.name?.first || ''} ${session?.contactInfo?.name?.last || ''}`.trim() ||
        session?.remoteName ||
        '',
    ).trim() || 'This contact';
  const wrapupContactNumber = sessionPartyNumber(session);
  const wrapupServiceName = String(
    (shouldForceCampaignFromHeader || !isQueueCallFromSession
      ? session?.campaignMetaData?.response?.name || session?.liveCallData?.campaign_name
      : session?.queueMetaData?.response?.name) || '',
  ).trim();

  /* The campaign's (or queue's) own rule, hoisted so the panel can say what it
     needs rather than refusing a button without explanation. */
  const wrapupMode =
    session?.queueMetaData?.response?.settings?.after_call?.wrapup_prompt ||
    session?.campaignMetaData?.response?.dialerSetting?.wrapup_mode;
  /* Two-level outcomes: children sit right after their parent and read
     "Parent › Child", so "Not interested › Price" is one press, not a hunt
     through forty flat labels. Anything whose parent is unknown is treated
     as top level rather than hidden. */
  const wrapupDispositions: DispositionItem[] = useMemo(() => {
    const all = sessionDispositions(session);
    const byId = new Map(all.map((d) => [String(d?._id || ''), d]));
    const parents = all.filter((d) => !d?.disposition?.parent || !byId.has(String(d.disposition.parent)));
    const children = all.filter((d) => d?.disposition?.parent && byId.has(String(d.disposition.parent)));
    const ordered: DispositionItem[] = [];
    parents.forEach((parent) => {
      ordered.push(parent);
      children
        .filter((c) => String(c.disposition?.parent) === String(parent._id))
        .forEach((c) =>
          ordered.push({
            ...c,
            disposition: { ...c.disposition, name: `${parent.disposition?.name || ''} › ${c.disposition?.name || ''}` },
          }),
        );
    });
    return ordered;
  }, [session]);
  /* Six on the row, the rest behind "More": enough for the common outcomes
     without turning the panel into a wall of chips. */
  const VISIBLE_DISPOSITION_COUNT = 6;
  /* The campaign call screen shows every outcome at once, as the prototype
     does: the agent should not have to open "More" to find the right one. */
  const visibleDispositions =
    showAllDispositions || fullPage || wrapupDispositions.length <= VISIBLE_DISPOSITION_COUNT
      ? wrapupDispositions
      : wrapupDispositions.slice(0, VISIBLE_DISPOSITION_COUNT);
  const hiddenDispositionCount = wrapupDispositions.length - visibleDispositions.length;
  /* A question script's answers can point to an outcome ("Interested? Yes"
     suggests Sale). Offered in one tap, only when this call can use it and
     nothing has been picked yet; the agent still decides. */
  const scriptSuggestion = useMemo(() => {
    const name = String(session?.scriptSuggestedOutcome || '').trim().toLowerCase();
    if (!name) return null;
    const index = wrapupDispositions.findIndex(
      (item) => String(item?.disposition?.name || '').trim().toLowerCase() === name,
    );
    return index >= 0 ? { item: wrapupDispositions[index], index } : null;
  }, [session?.scriptSuggestedOutcome, wrapupDispositions]);
  const outcomeIsRequired =
    wrapupDispositions.length > 0 && !hasDispositionForRule && holdsForLabel(wrapupMode);
  const finishButtonLabel = wrapupRule.mayLeave ? 'Save' : 'Save and take the next call';
  /* Preview hands the agent the next person; the other modes give them the
     next call. Only the campaign call screen's wording reads this. */
  const isPreviewWrapup =
    String(session?.campaignMetaData?.response?.dialMethod || activeCampaign?.dialMethod || '')
      .trim()
      .toUpperCase() === 'PREVIEW';
  const canGoOnBreak = Boolean(canChangeOwnDuty) && pickableReasons(breakReasons).length > 0;
  const callDurationSeconds = useMemo(() => {
    const callStartTimeMs = Number(session?.connectedAt || session?.startedAt || 0);
    const callEndTimeMs = Number(session?.endedAt || Date.now());

    if (!callStartTimeMs || !Number.isFinite(callStartTimeMs)) return 0;
    if (!Number.isFinite(callEndTimeMs)) return 0;

    return Math.max(0, Math.floor((callEndTimeMs - callStartTimeMs) / 1000));
  }, [session?.connectedAt, session?.endedAt, session?.startedAt]);

  const getHeaderFirstValue = useCallback(
    (headerName: string): string => {
      return getHeaderFirstValueFromSessionHeaders(session?.headers, headerName);
    },
    [session?.headers],
  );

  const getCampaignNextAction = useCallback(
    (status: string) => {
      const campaignNumberId = String(
        session?.liveCallData?.campaign_number_uuid ||
          getHeaderFirstValue('x-campaignnumberuuid') ||
          '',
      ).trim();
      const contactId = String(
        session?.liveCallData?.contact_uuid || getHeaderFirstValue('x-contactuuid') || '',
      ).trim();
      const contactName = String(
        session?.liveCallData?.contact_name || session?.remoteName || '',
      ).trim();
      const contactNumber = sessionPartyNumber(session);
      const campaignId = String(
        session?.campaignMetaData?.id || session?.liveCallData?.forward_value || '',
      ).trim();

      const callStartTimeMs = Number(session?.connectedAt || session?.startedAt || 0);
      const callEndTimeMs = Number(session?.endedAt || Date.now());
      const durationSeconds = callStartTimeMs
        ? Math.max(0, Math.floor((callEndTimeMs - callStartTimeMs) / 1000))
        : 0;

      return {
        campaign_number: {
          _id: campaignNumberId || undefined,
          campaignId: campaignId || undefined,
          contactId: contactId || undefined,
          contactName: contactName || undefined,
          contactNumber: contactNumber || undefined,
        },
        status,
        duration: durationSeconds,
      };
    },
    [
      getHeaderFirstValue,
      session?.campaignMetaData?.id,
      session?.connectedAt,
      session?.endedAt,
      session?.liveCallData?.called_number,
      session?.liveCallData?.campaign_number_uuid,
      session?.liveCallData?.contact_name,
      session?.liveCallData?.contact_uuid,
      session?.liveCallData?.forward_value,
      session?.remoteName,
      session?.remoteNumber,
      session?.startedAt,
    ],
  );

  const fetchCampaignPreviewContacts = useCallback(
    async (campaignId: string, options?: { status?: string }) => {
      const normalizedCampaignId = String(campaignId || '').trim();
      if (!normalizedCampaignId) return;
      if (!socketEventsManager || !currentUserUuid || !currentCompanyUuid) return;

      const campaignDialMethod = String(
        session?.campaignMetaData?.response?.dialMethod ||
          session?.liveCallData?.campaign_type ||
          '',
      )
        .trim()
        .toUpperCase();
      const isPredictiveCampaign = isServerDialed(campaignDialMethod);

      if (isPredictiveCampaign) {
        socketEventsManager.emit(
          'campaign-system-events',
          {
            body: {
              campaignId: normalizedCampaignId,
              queue:
                session?.liveCallData?.queue || session?.campaignMetaData?.response?.queue || '',
              user_uuid: currentUserUuid,
              userDetail: userDetailsPayload,
            },
          },
          (res: any) => {
            const firstLevel = Array.isArray(res) ? res[0] : null;
            const eventPayload = Array.isArray(firstLevel) ? firstLevel[0] : firstLevel;
            const campaignStatusFromEvent = String(eventPayload?.campaignStatus || '')
              .trim()
              .toUpperCase();
            if (['COMPLETED', 'COMPLETE', 'PAUSE'].includes(campaignStatusFromEvent)) {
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
          await refreshAvailabilityOnce(
            `campaign:${String(session?.id || '')}:${normalizedCampaignId}`,
            {
              campaign_uuid: normalizedCampaignId,
              ...automaticAvailabilityRefresh(myDuty),
              ...sipContactField(sipContact),
            },
          );
        } catch (error) {
          console.error('makeCallQueueAvailable failed for predictive campaign:', errorText(error));
        }

        return;
      }

      setCampaignContactCards([]);
      setActiveCampaign((prev: any) => {
        const currentStatus = String(
          prev?.manualStatus || prev?.campaignStatus || '',
        ).toUpperCase();
        if (['COMPLETED', 'COMPLETE', 'PAUSE'].includes(currentStatus)) return prev;

        return {
          ...(prev || {}),
          manualStatus: 'PROCESSING',
          nextContactDelayMs: undefined,
          deferredNextAction: getCampaignNextAction(options?.status || ''),
        };
      });
    },
    [
      currentCompanyUuid,
      currentUserUuid,
      getCampaignNextAction,
      session?.campaignMetaData?.response?.dialMethod,
      session?.campaignMetaData?.response?.queue,
      session?.liveCallData?.campaign_type,
      session?.liveCallData?.queue,
      setActiveCampaign,
      setCampaignContactCards,
      socketEventsManager,
      userDetailsPayload,
    ],
  );

  const handleQueueWrapupTimeEnds = useCallback(async () => {
    const queueId = String(session?.queueMetaData?.id || '').trim();
    const sessionId = String(session?.id || '').trim();
    if (!queueId || !sessionId) return;

    const callKey = `queue:${sessionId}:${queueId}`;
    if (wrapupAvailabilityCallRef.current === callKey) return;

    wrapupAvailabilityCallRef.current = callKey;

    try {
      await refreshAvailabilityOnce(`queue:${sessionId}:${queueId}`, {
        queue_uuid: queueId,
        ...automaticAvailabilityRefresh(myDuty),
      });
      clearAllSessions();
    } catch (error) {
      wrapupAvailabilityCallRef.current = null;
      console.error('Failed to mark queue available after wrap-up timer end', errorText(error));
    }
  }, [clearAllSessions, session?.id, session?.queueMetaData?.id]);

  /* When the campaign wrap-up runs out (live test, 9 Sep: both predictive
     calls ended with the tick lost when the 15 s passed):
       1. a label is ticked and not saved  -> save it now, then move on as a
          Save press would (the hook clears the session and asks for the next
          contact). A save that is refused - an unfinished script, a call-back
          label with no date, a failed request - holds the screen so the tick
          is never silently dropped and never replaced;
       2. nothing is ticked and the rule is MANDATORY (no time limit at all)
          -> stay here until a label is saved; the next contact waits;
       3. nothing is ticked and the rule is one of the timed required modes
          -> record the server's own unlabelled outcome and move on, which is
          what the wizard, the company defaults screen and the review all say
          this mode does. Until 12 Sep the screen held the agent at 0:00 here,
          on the DEFAULT mode of every campaign;
       4. anything else (optional, only-when-asked) -> close and move on. */
  const handleCampaignWrapupTimeEnds = useCallback(async () => {
    const campaignId = String(session?.campaignMetaData?.id || '').trim();
    const sessionId = String(session?.id || '').trim();
    if (!campaignId || !sessionId) return;

    const callKey = `campaign:${sessionId}:${campaignId}`;
    if (wrapupAvailabilityCallRef.current === callKey) return;

    wrapupAvailabilityCallRef.current = callKey;

    const mode = session?.campaignMetaData?.response?.dialerSetting?.wrapup_mode;
    const ticked = tickedDisposition(session);
    if (ticked) {
      const saved = await saveDisposition(session, ticked);
      if (saved) return;
      /* The agent chose something and it could not be recorded. Hold, whatever
         the mode: moving on now would throw their choice away. */
      patchSession(sessionId, { wrapupHeld: true });
      return;
    }

    const labelled =
      Boolean(session?.dispositionSaved) || Boolean(session?.dispositionUnavailable);
    if (!labelled && holdsForLabel(mode)) {
      patchSession(sessionId, { wrapupHeld: true });
      return;
    }

    if (!labelled) {
      /* "No Disposition" is campaign-api's own word for an unlabelled call
         (its lead model's default, read by dispositionKind as NONE), so the
         lead settles exactly as it would have; nothing is invented and no
         outcome changes. See UNLABELLED_WRAPUP_OUTCOME. */
      /* Not posted any more (9 Oct 2026). campaign-api's
         notes-disposition/save requires a non-empty disposition._id, and
         this system outcome has none, so the request was always refused
         ("disposition._id is not allowed to be empty") and the screen fell
         through below anyway. The lead model's own default is already
         "No Disposition", so leaving it unposted settles the lead exactly as
         before - without the error in front of the agent. */
      void systemOutcomeOnTimeout(mode);
    }

    try {
      clearSession(sessionId);
      void fetchCampaignPreviewContacts(campaignId, { status: '' });
    } catch (error) {
      wrapupAvailabilityCallRef.current = null;
      console.error('Failed to fetch campaign contacts after wrap-up timer end', errorText(error));
    }
  }, [clearSession, fetchCampaignPreviewContacts, patchSession, saveDisposition, session]);

  const handleWrapupTimeEnds = useCallback(() => {
    /* A wrap-up belongs to a call that has ended. When a colleague's ended
       call is cleared while the customer's call is still up, this screen can
       stand for one render over that LIVE call; its clock, read off the
       call's start, has already run out and used to settle the lead and fetch
       the next one with the customer on hold (12 Oct 2026). */
    if (!['ended', 'failed', 'terminated'].includes(String(session?.status || '').toLowerCase())) return;
    /* Whatever was typed goes with the call, even if the clock beat the agent
       to the Save button. The wrap-up rules themselves are untouched: this
       posts the note and lets the same handlers run exactly as before. */
    void saveWrapupNoteRef.current?.();
    if (wrapupTimerSource === 'queue') {
      void handleQueueWrapupTimeEnds();
      return;
    }

    if (wrapupTimerSource === 'campaign') {
      void handleCampaignWrapupTimeEnds();
    }
  }, [handleCampaignWrapupTimeEnds, handleQueueWrapupTimeEnds, session?.status, wrapupTimerSource]);

  /**
   * Post the wrap-up note against this call.
   *
   * Same endpoint, same payload shape and same lead the Notes tab already
   * writes to, so nothing new is stored and nothing else changes. Returns
   * false when there is nothing to save or the post failed; the wrap-up
   * itself never waits on it.
   */
  const saveWrapupNote = useCallback(async (): Promise<boolean> => {
    const text = wrapupNoteRef.current.trim();
    if (!text) return false;
    if (text === savedWrapupNoteRef.current) return true;

    const payload = buildWrapupNotePayload({ session, user, text });
    if (!payload) {
      setWrapupNoteError('This call has nowhere to save a note against.');
      return false;
    }

    setIsSavingWrapupNote(true);
    setWrapupNoteError('');
    try {
      await addDispositionInLeadContatc(payload);
      savedWrapupNoteRef.current = text;
      setWrapupNoteSavedAt(Date.now());
      return true;
    } catch (error: any) {
      setWrapupNoteError(
        error?.response?.data?.error?.message || error?.message || 'The note could not be saved.',
      );
      return false;
    } finally {
      setIsSavingWrapupNote(false);
    }
  }, [session, user]);
  saveWrapupNoteRef.current = saveWrapupNote;

  /* A new call starts a fresh note and a fresh outcome. The draft survives a
     re-render because it lives in state keyed on the call, not on the panel. */
  const wrapupNoteSessionRef = useRef('');
  useEffect(() => {
    const sessionId = String(session?.id || '').trim();
    if (wrapupNoteSessionRef.current === sessionId) return;
    wrapupNoteSessionRef.current = sessionId;
    savedWrapupNoteRef.current = '';
    setWrapupNote('');
    setWrapupNoteSavedAt(0);
    setWrapupNoteError('');
    setShowAllDispositions(false);
    setSelectedDispositionId(String(session?.dispositionId || ''));
  }, [session?.id, session?.dispositionId]);

  /* Saved as the agent pauses, so a wrap-up clock that runs out mid-sentence
     cannot take the text with it. */
  useEffect(() => {
    const text = wrapupNote.trim();
    if (!text || text === savedWrapupNoteRef.current) return;
    const timer = setTimeout(() => {
      void saveWrapupNoteRef.current?.();
    }, 1500);
    return () => clearTimeout(timer);
  }, [wrapupNote]);

  /* The agent can start typing the moment the call ends, without clicking. */
  useEffect(() => {
    if (!shouldShowWrapupPanel) return;
    const field = wrapupNoteInputRef.current;
    if (!field) return;
    const active = document.activeElement;
    /* Never steal focus from something the agent is already using. */
    if (active && active !== document.body && active !== field) return;
    field.focus({ preventScroll: true });
    // Only when the panel first appears for this call.
  }, [shouldShowWrapupPanel, session?.id]);

  const handlePickDisposition = useCallback(
    (item: DispositionItem, index: number) => {
      const dispositionId = String(item?._id || `disposition-${index}`);
      setSelectedDispositionId(dispositionId);
      const sessionId = String(session?.id || '').trim();
      if (!sessionId) return;
      patchSession(sessionId, {
        dispositionName: item?.disposition?.name || '',
        dispositionId: String(item?._id || ''),
      });
    },
    [patchSession, session?.id],
  );

  /**
   * Finish wrap-up: the one button.
   *
   * Notes always go first, so nothing the agent wrote is ever at the mercy of
   * what happens next. Then the chosen outcome is saved exactly as the
   * Dispositions tab's Save always did - same hook, same request, same next
   * contact - and only if the campaign's rule does not demand one does the
   * screen simply close.
   */
  const finishWrapup = useCallback(
    async (thenBreak: boolean) => {
      if (!session || isFinishingWrapup) return;
      setIsFinishingWrapup(true);
      try {
        const chosen =
          wrapupDispositions.find(
            (item, index) => String(item?._id || `disposition-${index}`) === selectedDispositionId,
          ) || null;

        /* Do-not-call first: if the number cannot be blocked the agent is
           told and stays here, rather than the call settling without it. */
        const blocksNumber =
          fullPage &&
          Boolean(wrapupContactNumber) &&
          (dncOn || outcomeBlocksNumber(chosen?.disposition?.name || ''));
        if (blocksNumber) {
          if (!dncReason) {
            setDncProblem('Say why the number goes on do-not-call.');
            return;
          }
          setDncProblem('');
          try {
            await addDncWithDetails(
              {
                name:
                  wrapupContactName && wrapupContactName !== 'This contact'
                    ? wrapupContactName
                    : wrapupContactNumber,
                phone: wrapupContactNumber,
              },
              /* Recorded on the list as an agent's, with the agent's reason. */
              { origin: 'agent', reason: dncReason },
              { hideToastOnError: true },
            );
            handleAlert({ text: `${wrapupContactNumber} is on do-not-call now.`, type: 'success' });
          } catch (error: any) {
            /* 409: it was blocked already, which is what the agent wanted. */
            if (error?.response?.status !== 409) {
              setDncProblem(
                error?.response?.data?.error?.message ||
                  error?.response?.data?.message ||
                  'Could not put the number on do-not-call. Try again.',
              );
              return;
            }
          }
          /* The list keeps no reason, so the call's note does. */
          const dncLine = `Put on do-not-call — ${dncReason}`;
          if (!wrapupNoteRef.current.includes(dncLine)) {
            wrapupNoteRef.current = [wrapupNoteRef.current.trim(), dncLine]
              .filter(Boolean)
              .join('\n');
          }
        }

        await saveWrapupNoteRef.current?.();

        if (chosen) {
          const saved = await saveDisposition(session, chosen);
          /* The hook reports why it refused (script, callback, request) and
             holds the screen; nothing here should paper over that. */
          if (!saved) return;
        } else if (outcomeIsRequired) {
          /* Said inline beside the outcome row rather than refused silently. */
          return;
        } else {
          onClose();
        }

        if (thenBreak) {
          const reason = pickableReasons(breakReasons)[0];
          setDuty({
            action: 'break',
            ...(reason ? { reason_id: reason.id, reason: reason.name } : {}),
          } as any);
        }
      } finally {
        setIsFinishingWrapup(false);
      }
    },
    [
      breakReasons,
      dncOn,
      dncReason,
      fullPage,
      isFinishingWrapup,
      onClose,
      wrapupContactName,
      wrapupContactNumber,
      outcomeIsRequired,
      saveDisposition,
      selectedDispositionId,
      session,
      setDuty,
      wrapupDispositions,
    ],
  );

  useEffect(() => {
    if (!isExtensionCallSession) return;
    if (!isScheduleCallbackOpen) return;
    setIsScheduleCallbackOpen(false);
  }, [isExtensionCallSession, isScheduleCallbackOpen]);

  /* Callback pressed on the campaign call screen's dock during the call:
     open the booking as the wrap-up starts, once, unless one is booked. */
  const callbackRequestedOpenedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!session?.callbackRequested || session?.callbackScheduledAt) return;
    if (isExtensionCallSession || session?.dispositionSaved) return;
    const key = String(session?.id || '');
    if (callbackRequestedOpenedRef.current === key) return;
    callbackRequestedOpenedRef.current = key;
    setIsScheduleCallbackOpen(true);
  }, [
    isExtensionCallSession,
    session?.callbackRequested,
    session?.callbackScheduledAt,
    session?.dispositionSaved,
    session?.id,
  ]);

  useEffect(() => {
    const sessionId = String(session?.id || '').trim();
    if (!sessionId) return;
    if (!campaignIdForNoAnswerFetch) return;
    if (!isOutgoingNoAnswerCampaignCall) return;
    if (unansweredCampaignHandledSessionRef.current === sessionId) return;

    /* A no-answer used to jump straight to the next lead, which felt like the
       call had been swallowed. Now a short strip says what happened and gives
       the agent a moment to retry or schedule a callback before moving on. */
    unansweredCampaignHandledSessionRef.current = sessionId;
    setNoAnswerCountdown(NO_ANSWER_STRIP_SECONDS);
  }, [campaignIdForNoAnswerFetch, isOutgoingNoAnswerCampaignCall, session?.id]);

  const moveOnAfterNoAnswer = useCallback(() => {
    const sessionId = String(session?.id || '').trim();
    setNoAnswerCountdown(null);
    if (sessionId) clearSession(sessionId);
    if (campaignIdForNoAnswerFetch) {
      void fetchCampaignPreviewContacts(campaignIdForNoAnswerFetch, { status: 'NOT_DIALED' });
    }
  }, [campaignIdForNoAnswerFetch, clearSession, fetchCampaignPreviewContacts, session?.id]);

  useEffect(() => {
    if (noAnswerCountdown === null) return;
    if (noAnswerCountdown <= 0) {
      moveOnAfterNoAnswer();
      return;
    }
    const timer = setTimeout(() => setNoAnswerCountdown((value) => (value === null ? null : value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [moveOnAfterNoAnswer, noAnswerCountdown]);

  /* The agent has started the wrap-up (picked an outcome or typed a note):
     the no-answer strip stops counting, so the panel is not cleared under
     them. Until 3 Nov 2026 the 10 s ran on regardless and the next lead
     replaced the wrap-up before Done could be pressed (test case CA-PREP-10:
     "let it ring out, choose an outcome, Done"). Done / Next contact move on. */
  const wrapupStarted = Boolean(selectedDispositionId) || wrapupNote.trim().length > 0;
  useEffect(() => {
    if (!wrapupStarted) return;
    setNoAnswerCountdown((value) => (value === null ? value : null));
  }, [wrapupStarted]);

  const handleRetryNoAnswer = useCallback(() => {
    const sessionId = String(session?.id || '').trim();
    const target = String(session?.remoteNumber || '').trim();
    setNoAnswerCountdown(null);
    if (sessionId) clearSession(sessionId);
    if (!target) return;
    // Same lead, same campaign headers, so the switch treats it as the same attempt context.
    void makeCall(target, { extraHeaders: Array.isArray(session?.extraHeaders) ? session.extraHeaders : [] });
  }, [clearSession, makeCall, session?.extraHeaders, session?.id, session?.remoteNumber]);

  useEffect(() => {
    const sessionId = String(session?.id || '').trim();
    if (!sessionId) return;
    if (!campaignIdForNoAnswerFetch) return;
    if (!isCampaignCallFromSession) return;
    if (isOutgoingNoAnswerCampaignCall) return;
    if (isRejectedCause) return;
    if (!['ended', 'failed'].includes(String(session?.status || '').toLowerCase())) return;
    if (endedCampaignWithoutWrapupHandledSessionRef.current === sessionId) return;
    /* A campaign with no wrap-up SECONDS is not a campaign that wants no
       wrap-up. Until 13 Sep this branch cleared the session the instant the
       call ended, so on every campaign whose wrap-up time is zero or unset the
       panel appeared and vanished in the same frame: no outcome could be
       pressed and there was nowhere to type. It now moves straight on only
       when the agent genuinely has nothing to do here. */
    if (
      !mayAdvanceWithoutWrapup({
        hasWrapupTimer: shouldShowWrapupTimer,
        outcomeCount: wrapupDispositions.length,
        holdsForLabel: holdsForLabel(wrapupMode),
        hasUnsavedNote: Boolean(wrapupNoteRef.current.trim()),
      })
    ) {
      return;
    }

    endedCampaignWithoutWrapupHandledSessionRef.current = sessionId;
    clearSession(sessionId);
    void fetchCampaignPreviewContacts(campaignIdForNoAnswerFetch, { status: '' });
  }, [
    campaignIdForNoAnswerFetch,
    clearSession,
    fetchCampaignPreviewContacts,
    isCampaignCallFromSession,
    isOutgoingNoAnswerCampaignCall,
    isRejectedCause,
    session?.id,
    session?.status,
    shouldShowWrapupTimer,
    wrapupDispositions.length,
    wrapupMode,
  ]);

  /* Which clock the booked time should be read in: the campaign's, else the
     agent's own setting, else the browser's - and the panel says which it is
     using rather than quietly writing a zone nobody chose. */
  const callbackTimeZone = useMemo(
    () =>
      callbackZone({
        campaignZone: session?.campaignMetaData?.response?.timezone,
        userZone: user?.settings?.operational_hours?.regional?.timezone?.value,
        browserZone: (() => {
          try {
            return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
          } catch {
            return '';
          }
        })(),
      }),
    [session?.campaignMetaData?.response?.timezone, user?.settings],
  );

  /* The outcome the agent has ticked but not saved, and whether it promises a
     call back that has no time booked yet. When it does, the Schedule
     Callback panel opens itself and says why - the wrap-up cannot close
     until a time is picked (src/hooks/use-disposition-save.ts refuses it). */
  const pendingCallback = useMemo(
    () =>
      callbackRequirement({
        dispositionName: session?.dispositionName,
        callbackAt: session?.callbackScheduledAt,
      }),
    [session?.dispositionName, session?.callbackScheduledAt],
  );
  useEffect(() => {
    if (pendingCallback.satisfied) return;
    if (session?.dispositionSaved) return;
    if (isExtensionCallSession) return;
    setIsScheduleCallbackOpen(true);
  }, [
    isExtensionCallSession,
    pendingCallback.satisfied,
    session?.dispositionSaved,
    session?.id,
  ]);

  const handleSaveScheduleCallback = useCallback(
    async (selectedDateTime: Date, callbackOwner: CallbackOwner = 'ME') => {
      const queueId = String(session?.queueMetaData?.id || '').trim();
      const campaignId = String(session?.campaignMetaData?.id || '').trim();
      const forwardTypeFromHeaderForSave = getHeaderFirstValue('x-forwardtype')
        .trim()
        .toUpperCase();
      const shouldForceCampaignForSave =
        Boolean(queueId && campaignId) && forwardTypeFromHeaderForSave === 'CAMPAIGN';
      const isQueueCallSession = shouldForceCampaignForSave ? false : Boolean(queueId);
      const hasCampaignSession = shouldForceCampaignForSave ? true : Boolean(campaignId);
      const callbackScheduledDate = selectedDateTime.toISOString();
      const userName =
        `${user?.user_info?.first_name || ''} ${user?.user_info?.last_name || ''}`.trim();
      const contactPhone =
        getHeaderFirstValue('x-originalnumber') ||
        session?.remoteNumber ||
        session?.liveCallData?.called_number ||
        '';
      // const elapsedSeconds = wrapupReferenceTimestampMs
      //   ? Math.max(0, Math.floor((Date.now() - wrapupReferenceTimestampMs) / 1000))
      //   : 0;
      // const currentWrapupSnapshot = Math.max(0, Math.floor(wrapupTimeSeconds - elapsedSeconds));
      const sipCallId =
        session?.liveCallData?.sip_call_id ||
        getHeaderFirstValue('x-cid') ||
        getHeaderFirstValue('call-id') ||
        session?.id ||
        '';

      // const campaignNumberId = String(
      //   session?.liveCallData?.campaign_number_uuid ||
      //   getHeaderFirstValue('x-campaignnumberuuid') ||
      //   '',
      // ).trim();
      // const contactId = String(
      //   session?.liveCallData?.contact_uuid || getHeaderFirstValue('x-contactuuid') || '',
      // ).trim();
      // const campaignName =
      //   session?.campaignMetaData?.response?.name || session?.liveCallData?.campaign_name || '';
      // const campaignType =
      //   session?.campaignMetaData?.response?.dialMethod ||
      //   session?.liveCallData?.campaign_type ||
      //   'CAMPAIGN';
      const contactName =
        session?.liveCallData?.contact_name ||
        `${session?.contactInfo?.name?.first || ''} ${session?.contactInfo?.name?.last || ''}`.trim() ||
        session?.remoteName ||
        '';
      // const queueName = session?.queueMetaData?.response?.name || '';

      /* "Call me back" means the reminder is this agent's; "anyone on the team"
         means no personal reminder, just a lead that comes due at that time.
         Those are the two things the platform can actually do today: nothing
         on any web route writes a lead's ownerExtension, so the engine still
         offers a due callback to whoever is free. The choice is recorded on
         the task so the difference is visible and reportable. */
      const isOwnCallback = callbackOwner !== 'ANYONE';
      const eventTaskPayload = {
        name: isOwnCallback ? 'Call Back Schedule' : 'Call Back Schedule (team)',
        startTime: moment(selectedDateTime).format('YYYY-MM-DD HH:mm:ss'),
        description: isOwnCallback
          ? `${userName || 'The agent'} asked to call this contact back.`
          : 'Anyone on the team may call this contact back.',
        category: 'TASK',
        reminderMode: isOwnCallback ? ['EMAIL', 'NOTIFICATION'] : [],
        reminder: isOwnCallback,
        mode: 'CALL',
        requestStatus: 'CALLBACK_SCHEDULED',
        source: isQueueCallSession ? 'QUEUE' : hasCampaignSession ? 'LEAD' : 'CONTACT',
        sipCallId: sipCallId || null,
        didNumber: user?.user_info?.caller_id || '',
        /* The campaign's zone first, then the agent's own setting, then the
           browser's. The hard-coded Asia/Kolkata that used to sit at the end
           of this list was a guess that could be wrong for everybody. */
        timezone: callbackTimeZone.zone || 'UTC',
        members: [
          {
            extension: String(user?.user_info?.extension || '').trim(),
            email: String(user?.user_info?.email || user?.email || '').trim(),
            name: userName,
            type: String(user?.role || user?.user_info?.role || 'ADMIN').toUpperCase(),
            user_uuid: String(user?.uuid || '').trim(),
          },
        ],
        details: {
          contactName: contactName || ' ',
          contactPhone: contactPhone || '',
        },
      };

      setIsScheduling(true);
      let taskCreated = false;
      try {
        await createEventAndTask(eventTaskPayload);
        taskCreated = true;
        /* One booking used to raise two success toasts on a campaign call -
           one here and one after the lead was written. The lead is what
           matters, so only that one speaks; the reminder is reported only
           when it is the whole of the booking (a queue or plain call). */
        if (!hasCampaignSession) {
          handleAlert({
            text: isOwnCallback
              ? `Callback booked for ${moment(selectedDateTime).format('D MMM, h:mm a')}. You will be reminded.`
              : `Callback booked for ${moment(selectedDateTime).format('D MMM, h:mm a')}.`,
            type: 'success',
          });
          setIsScheduleCallbackOpen(false);
        }
      } catch (error) {
        console.error('Failed to create the callback reminder task', errorText(error));
        if (!hasCampaignSession) {
          handleAlert({
            text: 'The callback reminder could not be created. Try again, or note the time yourself.',
            type: 'error',
          });
        }
      } finally {
        setIsScheduling(false);
      }
      void taskCreated;

      /* Until now the chosen date was only logged: the lead never became a
         scheduled callback and nothing ever dialled it. The campaign service's
         note-and-disposition save sets the lead to CALLBACK_SCHEDULED with the
         date, which both the preview list and the server dialer pick up when
         it comes due. */
      if (hasCampaignSession) {
        const campaignNumberId =
          getHeaderFirstValue('x-campaignnumberuuid') ||
          String((session as any)?.liveCallData?.campaign_number_uuid || '').trim();
        const contactUuid =
          getHeaderFirstValue('x-contactuuid') ||
          String((session as any)?.liveCallData?.contact_uuid || '').trim();
        /* A label the agent has ticked but not saved rides along with the
           booking. Booking a callback closes the call, so without this the
           very outcome that DEMANDED the date - "Call Back Later" - was the
           one thrown away on the way to saving it. The validator names
           `disposition`, so one request carries both. */
        const tickedLabel = tickedDisposition(session);
        try {
          /* Only the keys the campaign service's validator names; anything
             else is a 400. */
          await saveNoteInLeadContact({
            contact_uuid: contactUuid || null,
            sipcall_id: sipCallId || null,
            phone: contactPhone || null,
            note: null,
            creator_uuid: String(user?.uuid || '').trim(),
            campaign_detail: {
              campaignId,
              campaignNumberId: campaignNumberId || null,
              campaignName: session?.campaignMetaData?.response?.name || '',
              campaignType: session?.campaignMetaData?.response?.dialMethod || '',
            },
            ...(tickedLabel
              ? {
                  disposition: {
                    disposition: tickedLabel.disposition?.name || '',
                    name: userName,
                    extension: String(user?.user_info?.extension || '').trim(),
                    uuid: String(user?.uuid || '').trim(),
                    createdAt: new Date().toISOString(),
                    _id: String(tickedLabel._id || '').trim(),
                  },
                }
              : {}),
            callback_scheduled_date: callbackScheduledDate,
            /* "Call me back" books the lead to this agent (its ownerExtension);
               "anyone on the team" leaves it to whoever is free next. The
               server has honoured this since the 13 Sep campaign-api install. */
            callback_owner: isOwnCallback ? 'ME' : 'ANYONE',
          });
          handleAlert({
            text: `Callback booked for ${moment(selectedDateTime).format('D MMM, h:mm a')}${
              tickedLabel?.disposition?.name ? `, outcome "${tickedLabel.disposition.name}"` : ''
            }. The contact will be called again then${
              isOwnCallback ? ' and you will be reminded' : ''
            }.`,
            type: 'success',
          });
          setNoAnswerCountdown(null);
          const sessionId = String(session?.id || '').trim();
          /* Recorded before the session goes, so a wrap-up still open on
             another tab knows the promise has been kept. */
          if (sessionId) {
            patchSession(sessionId, {
              callbackScheduledAt: callbackScheduledDate,
              callbackOwner: isOwnCallback ? 'ME' : 'ANYONE',
              ...(tickedLabel ? { dispositionSaved: true } : {}),
            });
          }
          if (sessionId) clearSession(sessionId);
          if (campaignId && !isServerDialed(session?.campaignMetaData?.response?.dialMethod)) {
            void fetchCampaignPreviewContacts(campaignId, { status: '' });
          }
        } catch (error: any) {
          handleAlert({
            text: `Could not schedule the callback: ${error?.response?.data?.error?.message || error?.message || 'unknown error'}`,
            type: 'error',
          });
          /* The panel stays open on a failure: the promise is not kept yet. */
          return;
        }
      } else {
        const sessionId = String(session?.id || '').trim();
        if (sessionId) {
          patchSession(sessionId, {
            callbackScheduledAt: callbackScheduledDate,
            callbackOwner: isOwnCallback ? 'ME' : 'ANYONE',
          });
        }
      }
      setIsScheduleCallbackOpen(false);
    },
    [
      getHeaderFirstValue,
      callbackTimeZone.zone,
      patchSession,
      clearSession,
      fetchCampaignPreviewContacts,
      user?.uuid,
      session?.campaignMetaData?.id,
      session?.campaignMetaData?.response?.agentDisposition,
      session?.campaignMetaData?.response?.dialMethod,
      session?.campaignMetaData?.response?.name,
      session?.queueMetaData?.id,
      session?.queueMetaData?.response?.agentDisposition,
      session?.queueMetaData?.response?.name,
      session?.contactInfo?.name?.first,
      session?.contactInfo?.name?.last,
      session?.id,
      session?.liveCallData?.called_number,
      session?.liveCallData?.campaign_name,
      session?.liveCallData?.campaign_number_uuid,
      session?.liveCallData?.campaign_type,
      session?.liveCallData?.contact_name,
      session?.liveCallData?.contact_uuid,
      session?.liveCallData?.sip_call_id,
      session?.remoteName,
      session?.remoteNumber,
      user?.user_info?.extension,
      user?.user_info?.first_name,
      user?.user_info?.last_name,
      user?.uuid,
      wrapupReferenceTimestampMs,
      wrapupTimeSeconds,
    ],
  );

  /* "This will: …" on the campaign call screen, said only from what this
     screen really does with the outcome picked: it is saved on the call, a
     callback outcome needs a booked time, and the wrap-up rule decides whether
     the next call follows. Nothing is claimed about retries or do-not-call:
     an outcome carries no such setting here. */
  const pickedOutcomeName = selectedDispositionId
    ? String(
        wrapupDispositions.find(
          (item, index) => String(item?._id || `disposition-${index}`) === selectedDispositionId,
        )?.disposition?.name || '',
      ).trim()
    : '';
  const outcomeConsequence = pickedOutcomeName
    ? [
        `save “${pickedOutcomeName}” on this call`,
        fullPage && (dncOn || outcomeBlocksNumber(pickedOutcomeName))
          ? 'put the number on do-not-call for every campaign'
          : '',
        pendingCallback.required
          ? pendingCallback.satisfied
            ? 'call them back at the booked time'
            : 'need a callback date and time first'
          : '',
        wrapupRule.mayLeave ? '' : 'then move you on to the next call',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  return (
    <div
      className={
        fullPage
          ? 'cx-dial-ended flex h-full flex-col w-full'
          : 'flex h-full  flex-col w-full justify-between xl:gap-10'
      }
    >
      <div className="mt-1 mb-2 rounded-2xl  bg-white   md:mb-4">
        {/* On the campaign call screen the wrap-up card below already names
            the person, the number and the talk time. */}
        <div className={cn('mb-2.5 sm:mb-3', fullPage && shouldShowWrapupPanel && 'cx-dial-hide')}>
          <DialpadSessionSummaryCard session={session} statusLabel={endStatus} showTimer={false} />
        </div>

        {isCreditRefusal ? (
          <DialpadCreditNotice />
        ) : (
          <div
            className={cn(
              'rounded-xl border border-red-100  px-2.5 py-1.5 text-[11px] font-medium text-red-600  bg-red-50  max-[380px]:px-2 max-[380px]:py-1.5 max-[380px]:text-[10px] sm:px-3 sm:py-2 sm:text-xs flex items-center gap-2 ',
              /* On the campaign call screen the wrap-up card says who, how
                 long and that the call ended; these three lines would push
                 "What happened?" below a short laptop screen. Hidden, not
                 removed, so nothing below them moves in the tree. */
              fullPage && shouldShowWrapupPanel && 'cx-dial-hide',
            )}
          >
            <PhoneOff className="h-3 w-3 max-[380px]:h-3 max-[380px]:w-3 sm:h-3.5 sm:w-3.5" />
            {endStatus}
          </div>
        )}

        <p
          className={cn(
            'mt-2.5 rounded-xl border border-[#e8edf6] bg-[#f9fbff] px-2.5 py-1.5 text-[11px] font-medium text-primary max-[380px]:px-2 max-[380px]:py-1.5 max-[380px]:text-[10px] sm:mt-3 sm:px-3 sm:py-2 sm:text-xs',
            fullPage && shouldShowWrapupPanel && 'cx-dial-hide',
          )}
        >
          Cause: {causeLabel}
        </p>

        <div
          className={cn(
            'mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-[#d9e5f6] bg-ucass-active-bg px-2.5 py-1.5 text-[11px] font-semibold text-[#2f4f79] max-[380px]:px-2 max-[380px]:py-1.5 max-[380px]:text-[10px] sm:px-3 sm:py-2 sm:text-xs',
            fullPage && shouldShowWrapupPanel && 'cx-dial-hide',
          )}
        >
          <span className="flex items-center gap-2">
            <Clock3 className="h-3 w-3 max-[380px]:h-3 max-[380px]:w-3 sm:h-3.5 sm:w-3.5" />
            Duration
          </span>
          <span className="font-mono">{formatDialpadDuration(callDurationSeconds)}</span>
        </div>

        {refusedMessage ? (
          <div
            role="alert"
            className="mt-2.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-900"
          >
            <p className="font-semibold">{refusedMessage.title}</p>
            <p className="mt-1">{refusedMessage.detail}</p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="rounded-lg bg-primary px-3 py-1 text-[11px] font-semibold text-white"
                onClick={moveOnAfterNoAnswer}
              >
                Next contact
              </button>
            </div>
          </div>
        ) : null}

        {noAnswerCountdown !== null ? (
          <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
            <p className="font-semibold">No answer. Next contact in {noAnswerCountdown}s.</p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="rounded-lg bg-primary px-3 py-1 text-[11px] font-semibold text-white"
                onClick={handleRetryNoAnswer}
              >
                Retry now
              </button>
              <button
                type="button"
                className="rounded-lg border border-amber-300 bg-white px-3 py-1 text-[11px] font-semibold text-amber-900"
                onClick={() => {
                  setNoAnswerCountdown(null);
                  setIsScheduleCallbackOpen(true);
                }}
              >
                Schedule callback
              </button>
              <button
                type="button"
                className="rounded-lg px-3 py-1 text-[11px] font-semibold text-amber-900 underline"
                onClick={moveOnAfterNoAnswer}
              >
                Next contact
              </button>
            </div>
          </div>
        ) : null}

        {/* ── wrap-up ──────────────────────────────────────────────────
            One panel with everything in it: who was spoken to, how long for,
            the wrap-up clock as information, a notes box the agent can type
            into straight away, the outcomes as one row of chips, the callback
            in the same place, and one clear thing to press.

            What it replaced: outcome buttons in a side tab that had to be
            clicked before anything else, notes another click behind a second
            tab, and no sign on the ended screen that notes existed at all.
            None of this changes what the server stores - only how the agent
            reaches it - and the 12 Sep wrap-up timer rules are untouched. */}
        {shouldShowWrapupPanel ? (
          <section
            className={cn(
              'mt-3 rounded-2xl border border-[#d9e5f6] bg-white p-3 text-left',
              fullPage && 'cx-dial-wrap',
            )}
          >
            <div
              className={cn(
                'flex flex-wrap items-start justify-between gap-2',
                fullPage && 'cx-dial-sh cx-dial-wraph',
              )}
            >
              {/* The campaign call screen's stage head: the person's tile. A
                  slot in both layouts, so nothing after it moves in the tree. */}
              {fullPage ? (
                <span className="cx-dial-shav" aria-hidden="true">
                  {stageInitials(wrapupContactName === 'This contact' ? '' : wrapupContactName) || (
                    <User />
                  )}
                </span>
              ) : null}
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold text-[#17385e] sm:text-sm">
                  {wrapupContactName}
                </p>
                <p className="truncate text-[11px] text-[#5a7396]">
                  {[
                    wrapupContactNumber,
                    `talked ${formatDialpadDuration(callDurationSeconds)}`,
                    wrapupServiceName,
                    fullPage && wrapupContactNumber && contactLocalTime(wrapupContactNumber)
                      ? `${contactLocalTime(wrapupContactNumber)} their time`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>

              {shouldShowWrapupTimer ? (
                <div
                  className={cn('flex shrink-0 items-center gap-2', fullPage && 'cx-dial-wrapclock')}
                  role={fullPage ? 'status' : undefined}
                >
                  <span className="text-[11px] font-medium text-[#5a7396]">Wrap-up</span>
                  <DialpadCountdownRingTimer
                    currentTimeSeconds={wrapupTimeSeconds}
                    referenceTimestampMs={wrapupReferenceTimestampMs}
                    onTimeEnds={handleWrapupTimeEnds}
                    size="compact"
                  />
                </div>
              ) : (
                /* No countdown is a decision the campaign made, not a missing
                   part of the screen. Saying so stops an agent waiting for a
                   clock that is never going to appear. */
                <span
                  className={cn(
                    'shrink-0 text-[11px] font-medium text-[#5a7396]',
                    fullPage && 'cx-dial-wrapclock is-note',
                  )}
                >
                  {wrapupClockNote(false, wrapupRule.mayLeave)}
                </span>
              )}
            </div>

            {/* Notes first, and focused: the agent can start typing the
                moment the call ends without clicking anything. Saved as they
                pause, so an expiring clock can never take the text away. */}
            <div className={cn('mt-3', fullPage && 'cx-dial-wrap-note')}>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={wrapupNoteFieldId}
                  className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5a7396] sm:text-xs"
                >
                  {fullPage ? 'Note' : 'Notes'}
                </label>
                <span className="text-[10px] font-semibold text-[#6c809e]">
                  {isSavingWrapupNote
                    ? 'Saving…'
                    : wrapupNoteSavedAt && wrapupNote.trim() === savedWrapupNoteRef.current
                      ? 'Saved'
                      : ''}
                </span>
              </div>
              <textarea
                id={wrapupNoteFieldId}
                ref={wrapupNoteInputRef}
                value={wrapupNote}
                maxLength={WRAPUP_NOTE_MAX_LENGTH}
                onChange={(event) => {
                  setWrapupNote(event.target.value);
                  if (wrapupNoteError) setWrapupNoteError('');
                }}
                onBlur={() => {
                  void saveWrapupNote();
                }}
                rows={3}
                placeholder={fullPage ? 'What happened, and what happens next' : 'What happened on this call?'}
                className="mt-1 w-full resize-y rounded-xl border border-[#d4e1f6] bg-white px-3 py-2 text-[12px] text-[#23456f] outline-none placeholder:text-[#9bb0cd] focus:border-primary sm:text-sm"
              />
              {wrapupNoteError ? (
                <p className="mt-1 text-[10px] font-medium text-red-600">{wrapupNoteError}</p>
              ) : null}
            </div>

            {/* The outcome, in plain sight rather than in front of everything
                else. More than six and the rest go behind "More", so the row
                never becomes a wall. */}
            {wrapupDispositions.length ? (
              <div className={cn('mt-3', fullPage && 'cx-dial-wrap-out')}>
                <div
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-2',
                    fullPage && 'cx-dial-wrap-outh',
                  )}
                >
                  {fullPage ? <Tag className="cx-dial-wrap-outic" aria-hidden="true" /> : null}
                  <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5a7396] sm:text-xs">
                    {fullPage ? 'What happened?' : 'Outcome'}
                  </p>
                  {fullPage ? (
                    outcomeIsRequired ? (
                      <span className="cx-dial-req">required</span>
                    ) : null
                  ) : outcomeIsRequired && !selectedDispositionId ? (
                    <span className="text-[11px] font-medium text-amber-700">
                      Pick an outcome to finish
                    </span>
                  ) : null}
                </div>
                {scriptSuggestion && !selectedDispositionId ? (
                  <p className="cx-dial-qsuggest">
                    <Check aria-hidden="true" />
                    <span>
                      From the script answers, this looks like{' '}
                      <b>{scriptSuggestion.item?.disposition?.name}</b>.{' '}
                      <button
                        type="button"
                        onClick={() => handlePickDisposition(scriptSuggestion.item, scriptSuggestion.index)}
                      >
                        Use it
                      </button>
                    </span>
                  </p>
                ) : null}
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {visibleDispositions.map((item, index) => {
                    const dispositionId = String(item?._id || `disposition-${index}`);
                    const dispositionName = item?.disposition?.name || 'Unnamed outcome';
                    const isSelected = selectedDispositionId === dispositionId;
                    return (
                      <button
                        key={dispositionId}
                        type="button"
                        onClick={() => handlePickDisposition(item, index)}
                        aria-pressed={isSelected}
                        className={`rounded-full border px-3 py-1.5 text-[12px] font-semibold transition ${
                          isSelected
                            ? 'border-primary bg-primary text-white'
                            : 'border-[#d4e1f6] bg-white text-[#2f4f79] hover:border-[#9fc3ff] hover:bg-[#f3f7ff]'
                        }`}
                      >
                        {dispositionName}
                      </button>
                    );
                  })}
                  {hiddenDispositionCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowAllDispositions(true)}
                      className="rounded-full border border-dashed border-[#d4e1f6] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#5a7396] hover:bg-[#f7fbff]"
                    >
                      More ({hiddenDispositionCount})
                    </button>
                  ) : null}
                </div>
                {fullPage && outcomeConsequence ? (
                  <p className="cx-dial-will">
                    <Check aria-hidden="true" />
                    <span>
                      <b>This will:</b> {outcomeConsequence}.
                    </span>
                  </p>
                ) : null}
                {callbackProblem ? (
                  <p className="mt-1.5 text-[11px] font-medium text-amber-700">{callbackProblem}</p>
                ) : null}
                {answerProblems.length ? (
                  <p className="mt-1.5 text-[11px] font-medium text-amber-700">
                    {`Finish the script first: ${answerProblems
                      .map((problem) => problem.label || problem.message)
                      .filter(Boolean)
                      .join(', ')}`}
                  </p>
                ) : null}
              </div>
            ) : null}

            {/* The prototype's do-not-call box: block this number for every
                campaign, with a reason. An outcome that means "never call
                again" turns it on and keeps it on. */}
            {fullPage && !isExtensionCallSession && wrapupContactNumber
              ? (() => {
                  const forced = outcomeBlocksNumber(pickedOutcomeName);
                  const on = dncOn || forced;
                  return (
                    <div className="cx-dial-wrap-dnc">
                      <div className={cn('cx-dial-dncbox', on && 'on')}>
                        <div className="cx-dial-dnch">
                          <span className="cx-dial-dncic" aria-hidden="true">
                            <Ban />
                          </span>
                          <div className="min-w-0 flex-1">
                            <b>Put this number on do-not-call</b>
                            <span>
                              {forced
                                ? `“${pickedOutcomeName}” always does this — it can’t be turned off.`
                                : 'No campaign in the company will ever ring it again.'}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="cx-dial-tog"
                            aria-pressed={on}
                            aria-label="Put this number on do-not-call"
                            disabled={forced}
                            title={forced ? 'This outcome always blocks the number' : undefined}
                            onClick={() => {
                              setDncOn((value) => !value);
                              setDncProblem('');
                            }}
                          />
                        </div>
                        {on ? (
                          <div className="cx-dial-dncbody">
                            <p className="cx-dial-dncwhyh">
                              Why <span>· required</span>
                            </p>
                            <div className="cx-dial-dncwhy">
                              {DNC_REASONS.map((reason) => (
                                <button
                                  key={reason}
                                  type="button"
                                  aria-pressed={dncReason === reason}
                                  onClick={() => {
                                    setDncReason(reason);
                                    setDncProblem('');
                                  }}
                                >
                                  {reason}
                                </button>
                              ))}
                            </div>
                            <p className="cx-dial-dncnote">
                              Blocks <b>{wrapupContactNumber}</b> for every campaign, from now on.
                              It is checked again just before every call. Only an owner or a
                              supervisor can take it off.
                            </p>
                            {dncProblem ? <p className="cx-dial-dncerr">{dncProblem}</p> : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })()
              : null}

            {/* The callback lives here too, collapsed until it is wanted. */}
            {!isExtensionCallSession ? (
              <div className={cn('mt-3', fullPage && 'cx-dial-wrap-cb')}>
                {isScheduleCallbackOpen ? (
                  <DialpadScheduleCallback
                    onSave={handleSaveScheduleCallback}
                    onCancel={() => setIsScheduleCallbackOpen(false)}
                    isLoading={isScheduling}
                    zone={callbackTimeZone}
                    requiredNote={pendingCallback.satisfied ? '' : pendingCallback.message}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsScheduleCallbackOpen(true)}
                    className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[#d4e1f6] bg-ucass-active-bg text-[12px] font-semibold text-[#2f4f79] transition"
                  >
                    <CalendarClock className="h-3.5 w-3.5" />
                    {session?.callbackScheduledAt ? 'Change the callback' : 'Schedule a callback'}
                  </button>
                )}
              </div>
            ) : null}

            {/* One clear thing to press, and a quieter second. Both save the
                notes before anything else happens. */}
            <div className={cn('mt-3 flex flex-col gap-1.5', fullPage && 'cx-dial-wrap-foot')}>
              <button
                type="button"
                disabled={isFinishingWrapup || isSavingDisposition}
                onClick={() => {
                  void finishWrapup(false);
                }}
                title={
                  fullPage && outcomeIsRequired && !selectedDispositionId
                    ? 'Pick what happened first'
                    : undefined
                }
                className={cn(
                  'flex h-10 items-center justify-center gap-2 rounded-xl bg-primary text-[13px] font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-60',
                  fullPage && 'cx-dial-wdone',
                )}
              >
                {fullPage && !(isFinishingWrapup || isSavingDisposition) ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : null}
                {isFinishingWrapup || isSavingDisposition
                  ? 'Saving…'
                  : fullPage
                    ? wrapupRule.mayLeave
                      ? 'Done'
                      : isPreviewWrapup
                        ? 'Done, next person'
                        : 'Done, ready for next call'
                    : finishButtonLabel}
              </button>
              {canGoOnBreak ? (
                <button
                  type="button"
                  disabled={isFinishingWrapup || isSavingDisposition}
                  onClick={() => {
                    void finishWrapup(true);
                  }}
                  className={cn(
                    'flex h-9 items-center justify-center gap-2 rounded-xl border border-[#d4e1f6] bg-white text-[12px] font-semibold text-[#5a7396] transition disabled:cursor-not-allowed disabled:opacity-60',
                    fullPage && 'cx-dial-wbreak',
                  )}
                >
                  Save and go on break
                </button>
              ) : null}
              {/* The prototype's dock sentence: how long is left and what
                  waits on it. Last in the tree, placed first by CSS. */}
              {fullPage ? (
                <span className="cx-dial-dtxt">
                  {shouldShowWrapupTimer ? (
                    <>
                      Wrap-up{' '}
                      <WrapupClockText
                        seconds={wrapupTimeSeconds}
                        referenceMs={wrapupReferenceTimestampMs}
                      />{' '}
                      left · {isPreviewWrapup ? 'the next person waits' : 'no new calls'}
                    </>
                  ) : (
                    wrapupClockNote(false, wrapupRule.mayLeave)
                  )}
                </span>
              ) : null}
            </div>
          </section>
        ) : null}
      </div>

      {!shouldShowBottomActionButtons && !shouldShowCloseButton ? null : (
        <div className="mt-auto grid grid-cols-1 gap-1.5 sm:gap-2">
          {shouldShowBottomActionButtons ? (
            <>
              {/* The callback and the notes now live in the wrap-up panel
                  above, where the agent is already looking. They stay here
                  for the calls that have no wrap-up panel - an ordinary
                  outside call - so nothing is lost. */}
              {!isExtensionCallSession && !shouldShowWrapupPanel ? (
                isScheduleCallbackOpen ? (
                  <DialpadScheduleCallback
                    onSave={handleSaveScheduleCallback}
                    onCancel={() => setIsScheduleCallbackOpen(false)}
                    isLoading={isScheduling}
                    zone={callbackTimeZone}
                    requiredNote={pendingCallback.satisfied ? '' : pendingCallback.message}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsScheduleCallbackOpen(true)}
                    className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#d4e1f6] bg-ucass-active-bg text-[12px] font-semibold text-[#2f4f79] transition max-[380px]:h-8 max-[380px]:text-[11px] sm:h-10 sm:gap-2 sm:text-sm"
                  >
                    <CalendarClock className="h-3.5 w-3.5 max-[380px]:h-3 max-[380px]:w-3 sm:h-4 sm:w-4" />
                    Schedule Callback
                  </button>
                )
              ) : null}

              {!isExtensionCallSession ? (
                /* While the panel is up these three are one row of quiet
                   links, not three stacked buttons competing with "Save and
                   take the next call". Three across at 480px is 150px each,
                   which holds every label below without wrapping. */
                <div
                  className={cn(
                    shouldShowWrapupPanel && onOpenPanelTab ? 'grid grid-cols-3 gap-1.5 sm:gap-2' : '',
                    /* The campaign call screen has these as tabs beside the
                       wrap-up (Contact, History, Notes) - a second set of the
                       same three under it was noise. */
                    fullPage && shouldShowWrapupPanel && 'cx-dial-hide',
                  )}
                >
                  {shouldShowWrapupPanel && onOpenPanelTab ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenPanelTab('contact-info')}
                        className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#d4e1f6] bg-white text-[12px] font-semibold text-[#5a7396] transition hover:bg-[#f7fbff] max-[380px]:h-8 max-[380px]:text-[11px] sm:h-10 sm:text-sm"
                      >
                        <User className="h-3.5 w-3.5 max-[380px]:h-3 max-[380px]:w-3 sm:h-4 sm:w-4" />
                        Contact
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenPanelTab('call-history')}
                        className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#d4e1f6] bg-white text-[12px] font-semibold text-[#5a7396] transition hover:bg-[#f7fbff] max-[380px]:h-8 max-[380px]:text-[11px] sm:h-10 sm:text-sm"
                      >
                        <History className="h-3.5 w-3.5 max-[380px]:h-3 max-[380px]:w-3 sm:h-4 sm:w-4" />
                        History
                      </button>
                    </>
                  ) : null}
                  <button
                    type="button"
                    onClick={onAddNotes}
                    className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[#d4e1f6] bg-white text-[12px] font-semibold text-[#5a7396] transition hover:bg-[#f7fbff] max-[380px]:h-8 max-[380px]:text-[11px] sm:h-10 sm:gap-2 sm:text-sm"
                  >
                    <NotebookPen className="h-3.5 w-3.5 max-[380px]:h-3 max-[380px]:w-3 sm:h-4 sm:w-4" />
                    {shouldShowWrapupPanel ? 'Earlier' : 'Add Notes'}
                  </button>
                </div>
              ) : null}

              {shouldShowCallAgainButton && session?.direction === 'outgoing' ? (
                <button
                  type="button"
                  onClick={onCallAgain}
                  className="flex h-9 items-center justify-center gap-1.5 rounded-xl bg-primary text-[12px] font-semibold text-white transition max-[380px]:h-8 max-[380px]:text-[11px] sm:h-10 sm:gap-2 sm:text-sm"
                >
                  <Phone className="h-3.5 w-3.5 max-[380px]:h-3 max-[380px]:w-3 sm:h-4 sm:w-4" />
                  Call Again
                </button>
              ) : null}
            </>
          ) : null}

          {/* The campaign call screen's wrap-up ends with its own Done and
              "Save and go on break"; the plain phone's Clear / Close bars
              under it read as a second, conflicting way out (13 Oct 2026). */}
          {!isCampaignCallFromSession && !(fullPage && shouldShowWrapupPanel) ? (
            <button
              type="button"
              onClick={clearAllSessions}
              className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 text-[12px] font-semibold text-red-600 transition hover:bg-red-100 max-[380px]:h-8 max-[380px]:text-[11px] sm:h-10 sm:gap-2 sm:text-sm"
            >
              <Trash2 className="h-3.5 w-3.5 max-[380px]:h-3 max-[380px]:w-3 sm:h-4 sm:w-4" />
              Clear All Sessions
            </button>
          ) : null}

          {shouldShowCloseButton && !(fullPage && shouldShowWrapupPanel) ? (
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 items-center justify-center gap-1.5 rounded-xl  bg-red-600 text-white text-[12px] font-semibold  transition max-[380px]:h-8 max-[380px]:text-[11px] sm:h-10 sm:gap-2 sm:text-sm"
            >
              <PhoneOff className="h-3.5 w-3.5 max-[380px]:h-3 max-[380px]:w-3 sm:h-4 sm:w-4" />
              Close
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
};

export default DialpadEndedScreen;
