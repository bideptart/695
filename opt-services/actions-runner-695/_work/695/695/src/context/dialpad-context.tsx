import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  callQueueInfo,
  getCampaignDetail,
  getContactInfoV1,
  makeCallQueueAvailable,
} from '@/services/api';
import { useUser } from '@/hooks/use-user';
import { toCountryCode } from '@/lib/home-country';
import { toE164DialTarget } from '@/lib/outgoing-dial-number';
import type { CountryCode } from 'libphonenumber-js/max';
import { INCOMING_UNANSWERED_EVENT } from '@/lib/agent-duty';
import { conferenceMatchesSession } from '@/lib/conference-association';
import { isServerDialed } from '@/lib/campaign-dial-mode';
import { sameSipContact, writeCampaignRingContact } from '@/lib/campaign-join-state';
import { decideRingRefresh } from '@/lib/ring-contact-refresh';
import { sipContactField } from '@/lib/ring-contact-payload';
import { attributeCampaignCall, attributionNote, saysCampaign } from '@/lib/campaign-call-identity';
import { inboundCampaignCallOf } from '@/lib/inbound-campaign-call';
import { holdsRingingPopup } from '@/lib/inbound-lead-screen';
import { campaignLeadOfSession, isCampaignCallSession } from '@/components/dialpad/campaign-lead-identity';
import { endedLegPlan } from '@/lib/campaign-lead-owner';
import { INBOUND_OFFER_ENDED_EVENT, type InboundOfferEndedDetail, type OfferEnd } from '@/lib/inbound-offer-log';
import { getEnv, handleAlert, makeAISocketConnection, SESSION_NAME } from '@/lib/utils';
import {
  SESSION_ENDED_EVENT,
  carryOutSoftphonePlan,
  reportLiveCalls,
  sessionHasEnded,
  sessionIsOverHere,
  softphoneWhenSessionEnds,
} from '@/lib/session-end';
import { queueIdFromHeaders } from '@/lib/queue-session';
import JsSIP from 'jssip';
import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { Mic } from 'lucide-react';
import { getHeaderFirstValue } from '@/components/dialpad/session-display';
import { toNullableString } from '@/components/notes';
import {
  microphoneConstraint,
  readWebRtcAudioDevicePreferences,
  setAudioOutputDevice,
  WEBRTC_AUDIO_DEVICE_EVENT,
} from '@/lib/webrtc-audio-devices';
import { notificationSoundVolume } from '@/lib/notification-prefs';
import { errorText } from '@/lib/request-error-redaction';

/* A skip in progress: everything the side panel needs to ask the agent why,
   plus the way back to the card that started it. onConfirm is the card's own
   skip handler, so the decision about what a skip DOES stays where it already
   lives instead of being reimplemented in the panel. */
export type CampaignSkipRequest = {
  campaignNumberId: string;
  contactName: string;
  contactNumber: string;
  contactId?: string;
  campaignId?: string;
  campaignName?: string;
  campaignType?: string;
  reasons: { _id: string; name: string }[];
  /* Every disposition the campaign switched on for its agents, offered below
     the note so a skipped lead can still be dispositioned. */
  dispositions?: { _id: string; name: string }[];
  onConfirm: (choice: { dispositionId: string; dispositionName: string; note: string }) => void;
};

export type DialpadModalSize = 'micro' | 'mini' | 'maxi';
export type DialpadMakeCallOptions = {
  size?: DialpadModalSize;
  extraHeaders?: string[];
  forceRefreshContactInfo?: boolean;
};
export type DialpadTransferType = 'speak_first' | 'transfer_now';
export type DialpadUaStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'registered'
  | 'unregistered'
  | 'registrationFailed'
  | 'disconnected'
  | 'stopped';

type SipCredentials = {
  turn_username?: string;
  turn_password?: string;
  stun_url?: string;
  turn_url?: string;
  turn_urls?: string[];
  wss_url: string;
  extension: string;
  password: string;
  domain: string;
  caller_id?: string | null;
};

type SessionDirection = 'incoming' | 'outgoing';
type SessionEventOriginator = 'local' | 'remote' | 'system';

type SessionRemoteMetaData = {
  username?: string;
  email?: string;
  extension?: string;
};

type SpeakFirstTransferState = {
  mainSessionId: string;
  consultSessionId?: string;
  target: string;
  startedAt: number;
};

export type DialpadTranscriptionStatus = 'stop' | 'start' | 'resume';

export type DialpadTranscriptMessage = {
  id: string | number;
  speaker?: string;
  speakerIndex?: number | null;
  speakerDetails?: any;
  msg: string;
  sipCallId?: string;
  requestId?: string;
  start_time?: string;
  answered_time?: string;
  mode?: string;
  /** BCP-47 tag the ASR reports for this turn, when it reports one. */
  language?: string;
};

export type DialpadSessionHeaders = Record<string, string[]>;

export type DialpadQueueMetaData = {
  id: string;
  response?: any | null;
};

export type DialpadCampaignMetaData = {
  id: string;
  script?: string | null;
  response?: any | null;
};

export type DialpadSessionAiInfo = {
  AiAgentId: string;
  AiToken: string;
  AiChat: any[];
};

/**
 * The cause carried on a SIP `Reason` header, as a status code.
 *
 * A call can fail in two shapes and the browser sees a different thing in each.
 * If the far end answers our INVITE with a failure, JsSIP fires `failed` and the
 * response carries `status_code`. If the switch instead clears an established or
 * early dialog with a BYE or CANCEL, JsSIP fires `ended` and there is no status
 * code anywhere - the reason rides on a header instead:
 *
 *   Reason: Q.850;cause=88;text="INCOMPATIBLE_DESTINATION"
 *   Reason: SIP;cause=486;text="Busy Here"
 *
 * Both are read. Q.850 causes and SIP codes do not share a numbering scheme, so
 * which protocol said it is kept alongside the number rather than merged.
 */
const readReasonHeader = (message: any): { code?: number; text?: string; protocol?: string } => {
  try {
    const raw = message?.getHeader?.('Reason');
    if (!raw) return {};
    const protocol = String(raw).split(';')[0]?.trim();
    const code = Number(String(raw).match(/cause=(\d+)/)?.[1]);
    const text = String(raw).match(/text="([^"]*)"/)?.[1];
    return {
      ...(Number.isFinite(code) ? { code } : {}),
      ...(text ? { text } : {}),
      ...(protocol ? { protocol } : {}),
    };
  } catch {
    return {};
  }
};

/* How a campaign offer that rang here ended, for the campaign screen's
   notice and Missed figure (src/hooks/use-inbound-offer-log.ts). */
const announceOfferEnded = (sessionId: string, kind: OfferEnd) => {
  if (typeof window === 'undefined') return;
  const detail: InboundOfferEndedDetail = { sessionId, kind };
  window.dispatchEvent(new CustomEvent(INBOUND_OFFER_ENDED_EVENT, { detail }));
};

export type DialpadSession = {
  id: string;
  direction: SessionDirection;
  status: string;
  isOnHold: boolean;
  isMuted: boolean;
  isSpeakerOn: boolean;
  isRecording: boolean;
  recordingLocked?: boolean;
  recordingPending?: 'start' | 'stop' | null;
  /** Undefined until checked, null when confirmed, otherwise why switch state is unknown. */
  recordingStatusError?: string | null;
  hasAnswered: boolean;
  /** The agent saved a disposition for this call (wrap-up rules read it). */
  dispositionSaved?: boolean;
  /** The disposition the agent has picked so far, by name; a script page can
      branch on it (src/lib/script-pages.ts). Set on pick, before the save. */
  dispositionName?: string;
  /** The same pick by id, so the campaign wrap-up timer can save it when it
      runs out (src/hooks/use-disposition-save.ts). Set on pick, before the save. */
  dispositionId?: string;
  /** The campaign wrap-up timer ran out with no label saved and the
      campaign's rule requires one: the ended screen stays, at 0:00, until a
      label is saved. The next contact waits. */
  wrapupHeld?: boolean;
  /** The disposition tab resolved to zero choices for this call - there is
      nothing to label, so a mandatory wrap-up cannot demand one. */
  dispositionUnavailable?: boolean;
  /** The callback this agent booked on this call, as an ISO instant. An
      outcome that promises another call ("Call Back Later") cannot be saved
      without one, or the lead is simply retried by the campaign's ordinary
      rule and the promise is lost (src/lib/campaign-callback.ts). */
  callbackScheduledAt?: string | null;
  /** The agent pressed Callback during the call (the campaign call screen's
      dock): the wrap-up opens with the callback booking already open. */
  callbackRequested?: boolean;
  /** Who the booked callback belongs to: the agent who booked it, or anyone
      on the team. Recorded on the reminder task. */
  callbackOwner?: 'ME' | 'ANYONE';
  /** What the agent has filled into the script's questions on this call
      (src/lib/script-inputs.ts), keyed by the question's key. Saved with the
      disposition; on a campaign call written onto the lead as well. */
  scriptAnswers?: Record<string, string | number | boolean | null>;
  /** The questions the script asks, so the save can validate the answers
      without re-reading the script. */
  scriptInputs?: any[];
  /** The call script open on this call, so the saved disposition names it
      and the script answers report can find every call of a script. */
  scriptId?: string;
  /** A question script's answers point to this outcome (by name); the
      wrap-up offers it as "this looks like…". */
  scriptSuggestedOutcome?: string | null;
  username?: string;
  email?: string;
  extension?: string;
  remoteName: string;
  remoteNumber: string;
  startedAt: number;
  connectedAt?: number;
  /* When the switch acknowledged this browser's answer (JsSIP `confirmed`,
     the ACK). On a call that rang here `connectedAt` is set when the 200 OK
     is SENT, so only this says the agent was really put through. */
  confirmedAt?: number;
  endedAt?: number;
  cause?: string;
  /* The SIP response that actually ended the call, kept because JsSIP's `cause`
     is far coarser than the wire. Production sees twenty distinct codes here -
     410, 480, 484, 486, 487, 500, 503, 603 and more - and every one of them
     collapsed into a single "Call Failed" before these were recorded. */
  sipStatusCode?: number;
  sipReasonPhrase?: string;
  // The Reason header's text on its own, since sipReasonPhrase prefers the response phrase.
  sipReasonHeaderText?: string;
  /* Set when the failure arrived on a Reason header rather than a response. */
  q850Cause?: number;
  q850Protocol?: string;
  /* The two progress signals are recorded separately because they mean
     different things and can both happen on one call.
       180 Ringing          - the far end is genuinely alerting somebody
       183 Session Progress - early media: a carrier tone or announcement, and
                              no promise that any phone is ringing
     Measured on the live switch, the common orders are `183 180 200` (45 calls),
     `180 200` (41) and `183 200` (71). Because 183 frequently precedes a real
     180, a single sticky "early media" flag would report "Connecting" for the
     67 calls that go on to alert - downgrading a true ringing state. So 180 is
     tracked on its own and always wins. */
  hasAlerting?: boolean;
  hadEarlyMedia?: boolean;
  eventOriginator?: SessionEventOriginator;
  headers: DialpadSessionHeaders;
  extraHeaders: string[];
  queueMetaData?: DialpadQueueMetaData | null;
  campaignMetaData?: DialpadCampaignMetaData | null;
  contactInfo?: any | null;
  liveCallData?: any | null;
  conferenceData?: any | null;
  AiInfo?: DialpadSessionAiInfo | null;
  transcriptionHasStarted: DialpadTranscriptionStatus;
  transcriptionMessages: DialpadTranscriptMessage[];
};

interface DialpadContextType {
  isDialpadOpen: boolean;
  setIsDialpadOpen: Dispatch<SetStateAction<boolean>>;
  openDialpad: (size?: DialpadModalSize) => void;
  closeDialpad: () => void;
  toggleDialpad: (size?: DialpadModalSize) => void;
  modalSize: DialpadModalSize;
  setModalSize: Dispatch<SetStateAction<DialpadModalSize>>;
  sipCredentials: SipCredentials | null;
  uaStatus: DialpadUaStatus;
  isRegistered: boolean;
  /* This tab's SIP contact identity (`sip:<token>@<token>.invalid`), set once the
     phone is registered. A campaign join sends it so the switch rings this tab
     only, not every tab the login has open. */
  sipContact: string;
  lastError: string | null;
  campaignContactCards: any[] | null;
  setCampaignContactCards: Dispatch<SetStateAction<any[] | null>>;
  /* A skip the agent has started but not finished. The lead card raises it and
     the side panel answers it, which is why it lives here rather than in either
     of them: they are siblings, not parent and child. Null means no skip is in
     progress and the panel shows its ordinary tabs. */
  campaignSkipRequest: CampaignSkipRequest | null;
  setCampaignSkipRequest: Dispatch<SetStateAction<CampaignSkipRequest | null>>;
  joinedCampaignId: string | null;
  setJoinedCampaignId: Dispatch<SetStateAction<string | null>>;
  activeCampaign: any | null;
  setActiveCampaign: Dispatch<SetStateAction<any | null>>;
  campaignClearingSecondsLeft: number;
  startCampaignClearingTimer: () => void;
  activeQueueData: any | null;
  setActiveQueueData: Dispatch<SetStateAction<any | null>>;
  sessions: Record<string, DialpadSession>;
  activeSessionId: string | null;
  setActiveSessionId: Dispatch<SetStateAction<string | null>>;
  connectSip: () => void;
  disconnectSip: () => void;
  registerUa: () => void;
  unregisterUa: () => void;
  makeCall: (target: string, options?: DialpadMakeCallOptions) => boolean;
  answerCall: (sessionId: string) => void;
  endCall: (sessionId: string) => void;
  muteCall: (sessionId: string) => void;
  unmuteCall: (sessionId: string) => void;
  holdCall: (sessionId: string) => void;
  unholdCall: (sessionId: string) => void;
  toggleSpeakerCall: (sessionId: string) => void;
  switchActiveSession: (sessionId: string) => void;
  clearSession: (sessionId: string) => void;
  clearAllSessions: () => void;
  activeSpeakFirstTarget: string | null;
  cancelSpeakFirstTransfer: () => boolean;
  /** Returns true only when the consult call or REFER request was started. */
  handleTransfer: (type: DialpadTransferType, number: string) => boolean;
  handleTranscription: (
    session: DialpadSession | null,
    transcriptionType: DialpadTranscriptionStatus,
    transcriptMessage?: Partial<DialpadTranscriptMessage> | null,
  ) => void;
  getMatchedLiveCallBySession: (
    liveCallsArray: any[],
    session: DialpadSession | null,
  ) => any | null;
  ensureSessionContactInfo: (session: DialpadSession | null) => Promise<any | null>;
  refreshSessionContactInfo: (sessionId: string, contactInfo: any) => void;
  updateConferenceDataBySipCallIds: (conferenceData: any) => void;
  // The calls a merge was just sent for, so the switch's first update can find them.
  expectConference: (sessionIds: string[]) => void;
  toggleRecordingCall: (sessionId: string) => void;
  sendDtmf: (sessionId: string, tone: string) => void;
  patchSessionAiInfo: (sessionId: string, aiInfo: DialpadSessionAiInfo | null) => void;
  /** Small facts a tab learns about a call (e.g. that it has been labelled). */
  patchSession: (sessionId: string, patch: Partial<DialpadSession>) => void;
  dialpadAiSocket: any | null;
  requestDialpadAiSocketAuth: (token: string) => void;
  getSessionPeerConnection: (sessionId: string) => RTCPeerConnection | null;
}

const EMPTY_FN = () => void 0;
const EMPTY_FALSE_FN = () => false;
const EMPTY_NULL_FN = () => null;
const EMPTY_NULL_ASYNC_FN = async () => null;
const TERMINAL_SESSION_STATUSES = new Set(['ended', 'failed']);

const isLiveSessionStatus = (status?: string) =>
  !TERMINAL_SESSION_STATUSES.has(String(status || '').toLowerCase());

export const DialpadContext = createContext<DialpadContextType>({
  isDialpadOpen: false,
  setIsDialpadOpen: EMPTY_FN,
  openDialpad: EMPTY_FN,
  closeDialpad: EMPTY_FN,
  toggleDialpad: EMPTY_FN,
  modalSize: 'mini',
  setModalSize: EMPTY_FN,
  sipCredentials: null,
  uaStatus: 'idle',
  isRegistered: false,
  sipContact: '',
  lastError: null,
  campaignContactCards: null,
  setCampaignContactCards: EMPTY_FN,
  campaignSkipRequest: null,
  setCampaignSkipRequest: EMPTY_FN,
  joinedCampaignId: null,
  setJoinedCampaignId: EMPTY_FN,
  activeCampaign: null,
  setActiveCampaign: EMPTY_FN,
  campaignClearingSecondsLeft: 0,
  startCampaignClearingTimer: EMPTY_FN,
  activeQueueData: null,
  setActiveQueueData: EMPTY_FN,
  sessions: {},
  activeSessionId: null,
  setActiveSessionId: EMPTY_FN,
  connectSip: EMPTY_FN,
  disconnectSip: EMPTY_FN,
  registerUa: EMPTY_FN,
  unregisterUa: EMPTY_FN,
  makeCall: EMPTY_FALSE_FN,
  answerCall: EMPTY_FN,
  endCall: EMPTY_FN,
  muteCall: EMPTY_FN,
  unmuteCall: EMPTY_FN,
  holdCall: EMPTY_FN,
  unholdCall: EMPTY_FN,
  toggleSpeakerCall: EMPTY_FN,
  switchActiveSession: EMPTY_FN,
  clearSession: EMPTY_FN,
  clearAllSessions: EMPTY_FN,
  activeSpeakFirstTarget: null,
  cancelSpeakFirstTransfer: EMPTY_FALSE_FN,
  handleTransfer: EMPTY_FALSE_FN,
  handleTranscription: EMPTY_FN,
  getMatchedLiveCallBySession: EMPTY_NULL_FN,
  ensureSessionContactInfo: EMPTY_NULL_ASYNC_FN,
  refreshSessionContactInfo: EMPTY_FN,
  updateConferenceDataBySipCallIds: EMPTY_FN,
  expectConference: EMPTY_FN,
  toggleRecordingCall: EMPTY_FN,
  sendDtmf: EMPTY_FN,
  patchSessionAiInfo: EMPTY_FN,
  patchSession: EMPTY_FN,
  dialpadAiSocket: null,
  requestDialpadAiSocketAuth: EMPTY_FN,
  getSessionPeerConnection: EMPTY_NULL_FN,
});

const normalizeDialTarget = (target: string) => target?.replace(/\s+/g, '')?.trim();
/* The switch is handed a fully qualified number, so a national one is read in
   the account's own country first. See lib/outgoing-dial-number.ts for why a
   bare "+" prepend sent US and Indian calls to Switzerland and Iran. */
const normalizeOutgoingDialTarget = (target: string, homeCountry?: CountryCode | null) =>
  toE164DialTarget(normalizeDialTarget(target), homeCountry);
const SELF_CALL_ERROR_MESSAGE = 'You cannot call yourself';
const DUPLICATE_CALL_ERROR_MESSAGE = 'Call already running for this number or extension';
const STRICT_SWITCH_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const trustedChannelUuidsFromSession = (session: any): string[] =>
  Array.from(
    new Set(
      [
        session?.liveCallData?.call_uuid,
        session?.liveCallData?.b_leg_uuid,
        session?.liveCallData?.leg_uuid,
      ]
        .map((value) => String(value || '').trim())
        .filter((value) => STRICT_SWITCH_UUID.test(value)),
    ),
  );
const shouldRequestServerHangupAfterFailure = (
  event: any,
  sessionState?: DialpadSession,
): boolean => {
  if (sessionState?.conferenceData || event?.originator === 'local') return false;

  const terminalDetails = [
    event?.cause,
    event?.message?.reason_phrase,
    event?.message?.getHeader?.('Reason'),
  ].map((value) => String(value || '').trim()).filter(Boolean).join(' ');
  return !/(normal(?:[\s_-]+call)?[\s_-]+clearing|merge|transfer|replaced)/i.test(
    terminalDetails,
  );
};
const normalizeSelfCallTarget = (target?: string) => {
  const normalizedTarget = normalizeDialTarget(target || '');
  if (!normalizedTarget) return '';

  const targetUserPart = normalizedTarget.replace(/^sip:/i, '').split('@')[0];
  return targetUserPart.replace(/_web$/i, '');
};
const getDialTargetVariants = (target?: string, homeCountry?: CountryCode | null): string[] => {
  const normalizedTarget = normalizeDialTarget(target || '');
  if (!normalizedTarget) return [];

  const variants = new Set<string>();
  const pushVariant = (value?: string) => {
    const normalizedValue = normalizeDialTarget(value || '');
    if (!normalizedValue) return;
    variants.add(normalizedValue.toLowerCase());
  };

  pushVariant(normalizedTarget);
  pushVariant(normalizeOutgoingDialTarget(normalizedTarget, homeCountry));

  const selfTarget = normalizeSelfCallTarget(normalizedTarget);
  pushVariant(selfTarget);
  pushVariant(normalizeOutgoingDialTarget(selfTarget, homeCountry));

  return Array.from(variants);
};
const getContactInfoLookupKeysForTarget = (
  target?: string,
  homeCountry?: CountryCode | null,
): string[] => {
  const lookupValues = new Set<string>();

  getDialTargetVariants(target, homeCountry).forEach((variant) => {
    const normalizedVariant = normalizeDialTarget(variant);
    if (!normalizedVariant) return;

    lookupValues.add(normalizedVariant);

    const withoutPlus = normalizedVariant.replace(/^\+/, '');
    if (withoutPlus) {
      lookupValues.add(withoutPlus);
      lookupValues.add(`+${withoutPlus}`);
    }
  });

  return Array.from(lookupValues).map((lookupValue) => {
    const lookupType = lookupValue.length <= 4 ? 'extension' : 'phone';
    return `${lookupType}:${lookupValue}`;
  });
};
const getSessionAudioElementId = (sessionId: string) => `dialpad-session-audio-${sessionId}`;
const INCOMING_RINGTONE_AUDIO_ID = 'dialpad-incoming-ringtone';
const INCOMING_RINGTONE_SOURCE = '/tones/incoming-call.ogg';
const AI_AUTH_EMIT_DELAY_MS = 350;
const DEFAULT_STUN_URL = 'stun:stun.l.google.com:19302';
const ICE_CANDIDATE_READY_DEBOUNCE_MS = 3000;
const RECORDING_STATUS_RETRY_MS = 5000;
type DialpadMediaPermissionName = 'microphone' | 'camera';

type DialpadMandatoryPermissionPrompt = {
  permissionName: DialpadMediaPermissionName;
  constraints: MediaStreamConstraints;
  prePromptTitle: string;
  prePromptMessage: string;
  allowActionLabel: string;
  blockedTitle: string;
  blockedMessage: string;
};

type DialpadPermissionPopupState = {
  title: string;
  description: string;
  actionLabel: string;
  pendingPermissions?: DialpadMediaPermissionName[];
};

const DIALPAD_MANDATORY_PERMISSION_PROMPTS: DialpadMandatoryPermissionPrompt[] = [
  {
    permissionName: 'microphone',
    constraints: { audio: true, video: false },
    prePromptTitle: 'Microphone Access Required',
    prePromptMessage:
      'Microphone permission is required for phone calls. Please click "Allow" in the next browser popup.',
    allowActionLabel: 'Allow Microphone',
    blockedTitle: 'Microphone Access Blocked',
    blockedMessage:
      'Microphone permission is required for phone calls. Please allow microphone access from browser site settings and reload the page.',
  },
];

const sanitizeMetaValue = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

const isLiveCallEqual = (currentLiveCall: any, nextLiveCall: any): boolean => {
  if (!currentLiveCall && !nextLiveCall) return true;
  if (!currentLiveCall || !nextLiveCall) return false;

  try {
    return JSON.stringify(currentLiveCall) === JSON.stringify(nextLiveCall);
  } catch {
    return currentLiveCall?.sip_call_id === nextLiveCall?.sip_call_id;
  }
};

const getHeaderValueFromHeaders = (
  headers: DialpadSessionHeaders | null | undefined,
  headerName: string,
): string => {
  if (!headers) return '';

  const normalizedHeaderName = headerName.trim().toLowerCase();
  const directHeaderValues = headers[normalizedHeaderName];
  if (Array.isArray(directHeaderValues) && directHeaderValues[0]) {
    return String(directHeaderValues[0]).trim();
  }

  const matchingHeader = Object.entries(headers).find(
    ([key]) => key.trim().toLowerCase() === normalizedHeaderName,
  );
  if (!matchingHeader) return '';

  const [, values] = matchingHeader;
  if (!Array.isArray(values) || !values[0]) return '';
  return String(values[0]).trim();
};

const getSessionHeaderValue = (session: DialpadSession | null, headerName: string): string => {
  return getHeaderValueFromHeaders(session?.headers, headerName);
};

const isCampaignOrQueueSession = (session: DialpadSession | null | undefined): boolean => {
  if (!session) return false;

  const queueId = String(session.queueMetaData?.id || '').trim();
  const campaignId = String(session.campaignMetaData?.id || '').trim();
  const forwardTypeFromHeader = getSessionHeaderValue(session, 'x-forwardtype').toUpperCase();
  /* The agent's leg carries the queue id as X-ForwardValue, not X-Queue -
     see queue-session.ts. Reading only X-Queue found nothing on the one leg
     the agent is actually on. */
  const queueIdFromHeader = queueIdFromHeaders((name) => getSessionHeaderValue(session, name));
  const campaignIdFromHeader = getSessionHeaderValue(session, 'x-campaignuuid');
  const liveForwardType = String(session.liveCallData?.forward_type || '')
    .trim()
    .toUpperCase();
  const liveCampaignType = String(session.liveCallData?.campaign_type || '')
    .trim()
    .toUpperCase();
  const liveCallType = String(session.liveCallData?.call_type || '')
    .trim()
    .toUpperCase();

  const isQueueCall = Boolean(
    queueId ||
    queueIdFromHeader ||
    forwardTypeFromHeader === 'QUEUE' ||
    liveForwardType === 'QUEUE' ||
    liveCallType === 'QUEUE',
  );
  const isCampaignCall = Boolean(
    campaignId ||
    campaignIdFromHeader ||
    forwardTypeFromHeader === 'CAMPAIGN' ||
    liveForwardType === 'CAMPAIGN' ||
    liveCampaignType ||
    liveCallType === 'CAMPAIGN',
  );

  return isQueueCall || isCampaignCall;
};

const appendHeaderValue = (
  target: DialpadSessionHeaders,
  rawName: string,
  rawValue: string | null | undefined,
) => {
  const name = rawName?.trim()?.toLowerCase();
  const value = rawValue?.trim();
  if (!name || !value) return;

  if (!target[name]) {
    target[name] = [value];
    return;
  }

  if (!target[name].includes(value)) {
    target[name].push(value);
  }
};

const extractHeadersFromRequestObject = (request: any): DialpadSessionHeaders => {
  const headers: DialpadSessionHeaders = {};
  const requestHeaders = request?.headers;
  if (!requestHeaders || typeof requestHeaders !== 'object') return headers;

  Object.entries(requestHeaders).forEach(([headerName, headerEntries]) => {
    if (!Array.isArray(headerEntries)) return;

    headerEntries.forEach((headerEntry: any) => {
      if (typeof headerEntry === 'string') {
        appendHeaderValue(headers, headerName, headerEntry);
        return;
      }

      if (typeof headerEntry?.raw === 'string') {
        appendHeaderValue(headers, headerName, headerEntry.raw);
        return;
      }

      if (typeof headerEntry?.value === 'string') {
        appendHeaderValue(headers, headerName, headerEntry.value);
        return;
      }

      if (typeof headerEntry?.toString === 'function') {
        const renderedValue = `${headerEntry.toString()}`;
        appendHeaderValue(headers, headerName, renderedValue);
      }
    });
  });

  return headers;
};

const extractHeadersFromRequestString = (request: any): DialpadSessionHeaders => {
  const headers: DialpadSessionHeaders = {};
  if (typeof request?.toString !== 'function') return headers;

  const rawMessage = `${request.toString()}`;
  if (!rawMessage) return headers;

  const [headerSection = ''] = rawMessage.split(/\r?\n\r?\n/);
  const headerLines = headerSection.split(/\r?\n/).slice(1);

  let currentHeaderName = '';
  let currentHeaderValue = '';

  const flushCurrentHeader = () => {
    appendHeaderValue(headers, currentHeaderName, currentHeaderValue);
    currentHeaderName = '';
    currentHeaderValue = '';
  };

  headerLines.forEach((line) => {
    if (!line) return;

    if (/^\s/.test(line) && currentHeaderName) {
      currentHeaderValue = `${currentHeaderValue} ${line.trim()}`.trim();
      return;
    }

    flushCurrentHeader();
    const separatorIndex = line.indexOf(':');
    if (separatorIndex <= 0) return;

    currentHeaderName = line.slice(0, separatorIndex).trim();
    currentHeaderValue = line.slice(separatorIndex + 1).trim();
  });

  flushCurrentHeader();
  return headers;
};

const mergeHeaderMaps = (...headerMaps: DialpadSessionHeaders[]): DialpadSessionHeaders => {
  const mergedHeaders: DialpadSessionHeaders = {};

  headerMaps.forEach((headerMap) => {
    Object.entries(headerMap || {}).forEach(([headerName, headerValues]) => {
      if (!Array.isArray(headerValues)) return;
      headerValues.forEach((headerValue) => {
        appendHeaderValue(mergedHeaders, headerName, headerValue);
      });
    });
  });

  return mergedHeaders;
};

const extractSessionHeaders = (request: any): DialpadSessionHeaders =>
  mergeHeaderMaps(
    extractHeadersFromRequestObject(request),
    extractHeadersFromRequestString(request),
  );

const extractSessionExtraHeaders = (request: any, fallbackExtraHeaders: string[]): string[] => {
  const rawRequestExtraHeaders = request?.extraHeaders;
  const requestExtraHeaders = Array.isArray(rawRequestExtraHeaders)
    ? rawRequestExtraHeaders.filter(
        (header: unknown): header is string =>
          typeof header === 'string' && header.trim().length > 0,
      )
    : [];

  const allExtraHeaders = [...requestExtraHeaders, ...fallbackExtraHeaders];
  return allExtraHeaders.filter(
    (headerValue, index) => allExtraHeaders.indexOf(headerValue) === index,
  );
};

const parseRemoteMetaDataHeader = (request: any): SessionRemoteMetaData => {
  const headerValue =
    request?.getHeader?.('remoteMetaData') ||
    request?.getHeader?.('remotemetadata') ||
    request?.getHeader?.('X-remoteMetaData') ||
    request?.getHeader?.('x-remotemetadata') ||
    '';

  if (!headerValue || typeof headerValue !== 'string') return {};

  const candidates: string[] = [headerValue];
  try {
    candidates.unshift(decodeURIComponent(headerValue));
  } catch {
    // Keep raw header candidate if decode fails.
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (!parsed || typeof parsed !== 'object') continue;

      return {
        username: sanitizeMetaValue((parsed as SessionRemoteMetaData)?.username),
        email: sanitizeMetaValue((parsed as SessionRemoteMetaData)?.email),
        extension: sanitizeMetaValue((parsed as SessionRemoteMetaData)?.extension),
      };
    } catch {
      // Keep trying fallback candidates.
    }
  }

  return {};
};

export const buildWebRtcPeerConfiguration = (credentials: SipCredentials): RTCConfiguration => {
  const { stun_url, turn_url, turn_urls, turn_username, turn_password } = credentials;
  const stunUrl = stun_url || DEFAULT_STUN_URL;
  const turnUsername = turn_username || '';
  const turnPassword = turn_password || '';
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [];

  if (stunUrl) {
    iceServers.push({ urls: stunUrl });
  }

  // Every relay address the API offers, not just the first. A browser on a
  // network that blocks outbound UDP gathers no relay candidate from a UDP-only
  // list, and the call then dies about fifteen seconds in - it dials, it rings,
  // and the carrier gives up because no audio ever reached it. The TCP and TLS
  // entries exist for that case. Older API builds send only turn_url, so fall
  // back to it rather than losing the relay entirely.
  const relayUrls = (turn_urls?.length ? turn_urls : [turn_url])
    .map((url) => `${url || ''}`.trim())
    .filter((url) => url.length > 0);

  const hasRelay = relayUrls.length > 0 && Boolean(turnPassword);

  if (hasRelay) {
    iceServers.push({
      urls: relayUrls,
      username: turnUsername,
      credential: turnPassword,
    });
  }

  // FreeSWITCH does not run real ICE connectivity checks - it just picks
  // candidate index 0 and hopes. Left to gather every candidate type, the
  // browser's own virtual adapters (Docker/WSL/VPN) routinely win that slot
  // over the real network path, so FS ends up stuck sending STUN to an
  // address that was never reachable. Restricting gathering to relay-only
  // candidates means every candidate offered is one on our own TURN server
  // that FS can always reach, so index 0 is never a dead address.
  //
  // Only when a relay is actually configured: with none, 'relay' would leave
  // the call zero usable candidates - a hard failure - which is worse than
  // today's one-way-audio bug. Falls back to the permissive default so a
  // response missing TURN credentials still gets a call, even a flaky one.
  return hasRelay ? { iceServers, iceTransportPolicy: 'relay' as const } : { iceServers };
};

const CAMPAIGN_CLEARING_TIMER_SECONDS = 30;

/* One stable browser-phone Contact shared by every Unified tab in this browser
   profile. The focused-tab owner below ensures only one tab registers it. When
   ownership moves, REGISTER updates the same Contact instead of leaving several
   competing contacts that FreeSWITCH may route to a background tab. Keeping the
   URI stable also means a campaign's stored ring_contact remains valid after a
   tab hand-off. The old per-tab token is adopted on first load so an existing
   campaign does not suddenly get a different target during this rollout. */
const SIP_LEGACY_TAB_TOKEN_KEY = 'mcm_sip_tab';
const SIP_BROWSER_CONTACT_TOKEN_KEY = 'mcm_sip_browser_contact_v1';
const SIP_OWNER_TAB_ID_KEY = 'mcm_sip_owner_tab_v1';
const SIP_TAB_OWNER_KEY_PREFIX = 'mcm_sip_owner_v1';
const SIP_TAB_OWNER_TTL_MS = 7000;
const SIP_TAB_OWNER_HEARTBEAT_MS = 2000;

type SipTabOwner = {
  tabId: string;
  expiresAt: number;
  busy?: boolean;
  campaign?: boolean;
};

const newSipToken = (): string =>
  Math.random().toString(36).slice(2, 12).padEnd(8, '0').replace(/[^a-z0-9]/g, '0');

const sipOwnerTabId = (): string => {
  let token = '';
  try {
    token = window.sessionStorage.getItem(SIP_OWNER_TAB_ID_KEY) || '';
  } catch {
    token = '';
  }
  if (!/^[a-z0-9]{8,12}$/.test(token)) {
    token = newSipToken();
    try {
      window.sessionStorage.setItem(SIP_OWNER_TAB_ID_KEY, token);
    } catch {
      /* no storage (private mode): the token still lives for this page load */
    }
  }
  return token;
};

const sipBrowserContactToken = (): string => {
  let token = '';
  try {
    token = window.localStorage.getItem(SIP_BROWSER_CONTACT_TOKEN_KEY) || '';
    if (!/^[a-z0-9]{8,12}$/.test(token)) {
      const legacy = window.sessionStorage.getItem(SIP_LEGACY_TAB_TOKEN_KEY) || '';
      token = /^[a-z0-9]{8,12}$/.test(legacy) ? legacy : newSipToken();
      window.localStorage.setItem(SIP_BROWSER_CONTACT_TOKEN_KEY, token);
    }
  } catch {
    token = newSipToken();
  }
  return token;
};

const tabContactUri = (): string => {
  const token = sipBrowserContactToken();
  return `sip:${token}@${token}.invalid;transport=ws`;
};

export const DialpadProvider = ({ children }: { children: ReactNode }) => {
  const [isDialpadOpen, setIsDialpadOpen] = useState(false);
  const [modalSize, setModalSize] = useState<DialpadModalSize>('mini');
  const [uaStatus, setUaStatus] = useState<DialpadUaStatus>('idle');
  const [isRegistered, setIsRegistered] = useState(false);
  const [sipContact, setSipContact] = useState('');
  const [lastError, setLastError] = useState<string | null>(null);
  const [campaignContactCards, setCampaignContactCards] = useState<any[] | null>(null);
  const [campaignSkipRequest, setCampaignSkipRequest] = useState<CampaignSkipRequest | null>(null);
  const [joinedCampaignId, setJoinedCampaignId] = useState<string | null>(null);
  const [activeCampaign, setActiveCampaign] = useState<any | null>(null);
  /* The incoming-call handler is memoised on the SIP stack, not on the
     campaign, so it cannot read either of the two above through a closure.
     These refs carry the join across to it: a server-dialled campaign leg
     arrives without a campaign id and has to be attributed to the campaign
     this tab joined (see src/lib/campaign-call-identity.ts). */
  const joinedCampaignIdRef = useRef<string | null>(null);
  joinedCampaignIdRef.current = joinedCampaignId;
  const joinedCampaignDialMethodRef = useRef<string>('');
  joinedCampaignDialMethodRef.current = String(
    activeCampaign?.dialMethod || activeCampaign?.campaignType || '',
  );
  const [campaignClearingSecondsLeft, setCampaignClearingSecondsLeft] = useState(0);
  const [activeQueueData, setActiveQueueData] = useState<any | null>(null);
  const [sessions, setSessions] = useState<Record<string, DialpadSession>>({});
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeSpeakFirstTarget, setActiveSpeakFirstTarget] = useState<string | null>(null);
  const [permissionPopup, setPermissionPopup] = useState<DialpadPermissionPopupState | null>(null);
  const [dialpadAiSocket, setDialpadAiSocket] = useState<any>(null);
  /* Only one tab owns the browser phone for an extension. Without this, every
     open Unified tab registers a different Contact and FreeSWITCH can send a
     direct inbound call to a background tab while the tab the agent is looking
     at has no session (the ringtone is heard, but there is no Answer button).
     The most recently focused tab owns the registration; a live call or a
     server-dialled campaign keeps its current owner until it is safe to move. */
  const [isSipTabOwner, setIsSipTabOwner] = useState(false);

  const uaRef = useRef<any>(null);
  const sessionRef = useRef<Record<string, any>>({});
  const recordingStatusCheckedRef = useRef<Set<string>>(new Set());
  const recordingStatusRetryTimeoutRef = useRef<
    Record<string, ReturnType<typeof setTimeout>>
  >({});
  const isStartingRef = useRef(false);
  const credentialKeyRef = useRef<string | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const sessionsStateRef = useRef<Record<string, DialpadSession>>({});
  const hasLiveSessionRef = useRef(false);
  const sessionAudioRef = useRef<Record<string, HTMLAudioElement>>({});
  const peerConnectionCleanupRef = useRef<Record<string, () => void>>({});
  const speakerStateRef = useRef<Record<string, boolean>>({});
  const answeredSessionIdsRef = useRef<Set<string>>(new Set());
  /* Legs the switch acknowledged (JsSIP `confirmed`), by id: read when a leg
     ends, where the sessions state may not have caught up yet. */
  const confirmedAtRef = useRef<Record<string, number>>({});
  const incomingRingtoneRef = useRef<HTMLAudioElement | null>(null);
  const selectedAudioInputRef = useRef(readWebRtcAudioDevicePreferences().inputId);
  const incomingRingingSessionIdsRef = useRef<Set<string>>(new Set());
  const speakFirstTransferRef = useRef<SpeakFirstTransferState | null>(null);
  const serverHangupRequestedRef = useRef<Set<string>>(new Set());
  const permissionPopupResolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const queueMetaDataCacheRef = useRef<Record<string, any>>({});
  const queueMetaDataRequestRef = useRef<Record<string, Promise<any> | null>>({});
  const campaignMetaDataCacheRef = useRef<Record<string, any>>({});
  const campaignMetaDataRequestRef = useRef<Record<string, Promise<any> | null>>({});
  const sessionContactInfoCacheRef = useRef<Record<string, any | null>>({});
  const sessionContactInfoRequestRef = useRef<Record<string, Promise<any | null> | null>>({});
  const sessionContactInfoCacheBustRef = useRef<Record<string, number>>({});
  const dialpadAiSocketRef = useRef<any>(null);
  const aiAuthTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const campaignClearingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const aiConnectAuthHandlerRef = useRef<(() => void) | null>(null);
  const aiLastAuthMetaRef = useRef<{ token: string; socketId: string; at: number } | null>(null);
  const { user, loader } = useUser();

  /* The account's own country, used to read a number dialled the national way.
     Same field the caller-ID flag and the toll-fraud gates already read. */
  const homeCountry = useMemo(
    () => toCountryCode(user?.countryInfo?.alpha2code),
    [user?.countryInfo?.alpha2code],
  );
  /* Read at call time, not closure time: the callbacks below are memoised with
     empty dependency lists, and the country is null until the user loads. */
  const homeCountryRef = useRef<CountryCode | null>(null);
  useEffect(() => {
    homeCountryRef.current = homeCountry;
  }, [homeCountry]);

  const clearCampaignClearingTimer = useCallback((resetSeconds = true) => {
    if (campaignClearingIntervalRef.current) {
      clearInterval(campaignClearingIntervalRef.current);
      campaignClearingIntervalRef.current = null;
    }

    if (resetSeconds) {
      setCampaignClearingSecondsLeft(0);
    }
  }, []);

  const startCampaignClearingTimer = useCallback(() => {
    clearCampaignClearingTimer(false);
    setCampaignClearingSecondsLeft(CAMPAIGN_CLEARING_TIMER_SECONDS);

    campaignClearingIntervalRef.current = setInterval(() => {
      setCampaignClearingSecondsLeft((prevSeconds) => {
        if (prevSeconds <= 1) {
          if (campaignClearingIntervalRef.current) {
            clearInterval(campaignClearingIntervalRef.current);
            campaignClearingIntervalRef.current = null;
          }
          return 0;
        }

        return prevSeconds - 1;
      });
    }, 1000);
  }, [clearCampaignClearingTimer]);

  /**
   * Keep the campaign's stored ring target alive across re-registrations.
   *
   * Every navigation restarts the phone, and the switch stores a new contact
   * for the new registration. The join, though, was written once: the agent's
   * row still names the contact that existed when they pressed Join, so the
   * queue script rings an address that no longer answers and the customer -
   * who has already been made to say hello - is dropped. That is the condition
   * behind the 12 Sep blocker, and on 13 Sep the picker was still holding
   * `sip:iqljqp0cd3@…` while the live registrations were three other tokens.
   *
   * So: while joined to a server-dialled campaign, watch this tab's contact
   * and re-send it the moment it changes. Nothing else about the join is
   * touched, and the resend is skipped while a call is up, because the status
   * it carries (Available / Waiting) is not true of an agent mid-call; the
   * change is remembered and sent when the line is clear.
   *
   * The decision itself lives in lib/ring-contact-refresh.ts, as a pure
   * function - see its header for the 30 Sep bug this fixes (a fresh mount's
   * empty ref was read as "the server already agrees", which is exactly the
   * one case that cannot be known, and left every reload of an
   * already-joined tab silently stuck on the dead pre-reload contact).
   */
  const joinedRingContactRef = useRef<string>('');
  const pendingRingRefreshRef = useRef(false);
  useEffect(() => {
    const hasLiveCall = Object.values(sessions || {}).some(
      (session: any) =>
        Boolean(session?.status) &&
        !['ended', 'failed'].includes(String(session.status).toLowerCase()),
    );
    const decision = decideRingRefresh({
      campaignId: String(joinedCampaignId || '').trim(),
      isServerDialledCampaign: isServerDialed(activeCampaign?.dialMethod),
      isRegistered,
      sipContact: String(sipContact || ''),
      rememberedContact: joinedRingContactRef.current,
      pendingRefresh: pendingRingRefreshRef.current,
      hasLiveCall,
    });

    if (decision.type === 'clear') {
      joinedRingContactRef.current = '';
      pendingRingRefreshRef.current = false;
      return;
    }
    if (decision.type === 'skip') return;
    if (decision.type === 'defer') {
      /* Remembered, not dropped: sent as soon as the call is over. */
      pendingRingRefreshRef.current = true;
      return;
    }

    const campaignId = String(joinedCampaignId || '').trim();
    const { previousContact } = decision;
    joinedRingContactRef.current = sipContact;
    pendingRingRefreshRef.current = false;
    /* One line per change, not per tick. */
    console.log(
      !previousContact
        ? `[campaign] publishing this tab's ring contact ${sipContact} on first sight of the join this session`
        : sameSipContact(previousContact, sipContact)
          ? `[campaign] re-sending the campaign ring contact ${sipContact} now the line is clear`
          : `[campaign] softphone re-registered; moving the campaign ring from ${previousContact} to ${sipContact}`,
    );
    void makeCallQueueAvailable({
      campaign_uuid: campaignId,
      status: 'Available',
      state: 'Waiting',
      ...sipContactField(sipContact),
    })
      .then(() => {
        writeCampaignRingContact(campaignId, sipContact);
      })
      .catch((error: any) => {
        /* Put it back so the next tick tries again rather than believing a
           refresh that never landed. */
        joinedRingContactRef.current = previousContact;
        pendingRingRefreshRef.current = true;
        console.error('[campaign] could not refresh the campaign ring contact', errorText(error));
      });
  }, [activeCampaign?.dialMethod, isRegistered, joinedCampaignId, sessions, sipContact]);

  const sipCredentials = useMemo<SipCredentials | null>(() => {
    const credentials = user?.sip_credentials;
    if (
      !credentials?.wss_url ||
      !credentials?.extension ||
      !credentials?.domain ||
      !credentials?.password
    ) {
      return null;
    }

    return {
      turn_username: credentials.turn_username,
      turn_password: credentials.turn_password,
      stun_url: credentials.stun_url,
      turn_url: credentials.turn_url,
      turn_urls: credentials.turn_urls,
      wss_url: credentials.wss_url,
      extension: credentials.extension,
      password: credentials.password,
      domain: credentials.domain,
      caller_id: credentials.caller_id,
    };
  }, [user?.sip_credentials]);

  const outboundDisplayName = useMemo(() => {
    const firstName = sanitizeMetaValue(user?.user_info?.first_name);
    const lastName = sanitizeMetaValue(user?.user_info?.last_name);
    const fullName = `${firstName || ''} ${lastName || ''}`.trim();
    return fullName || sanitizeMetaValue(user?.user_info?.email) || 'Unknown User';
  }, [user?.user_info?.email, user?.user_info?.first_name, user?.user_info?.last_name]);

  const outboundUserName = useMemo(
    () =>
      sanitizeMetaValue(user?.user_info?.extension) || sanitizeMetaValue(sipCredentials?.extension),
    [sipCredentials?.extension, user?.user_info?.extension],
  );

  const sessionMetaDataHeader = useMemo(() => {
    const username = outboundDisplayName;
    const email = sanitizeMetaValue(user?.user_info?.email) || sanitizeMetaValue(user?.email);
    const extension = outboundUserName;

    const payload: SessionRemoteMetaData = { username, email, extension };
    return `remoteMetaData: ${encodeURIComponent(JSON.stringify(payload))}`;
  }, [outboundDisplayName, outboundUserName, user?.email, user?.user_info?.email]);

  const patchSession = useCallback((sessionId: string, patch: Partial<DialpadSession>) => {
    setSessions((prev) => {
      if (!prev[sessionId]) return prev;
      return {
        ...prev,
        [sessionId]: {
          ...prev[sessionId],
          ...patch,
        },
      };
    });
  }, []);

  const patchSessionAiInfo = useCallback(
    (sessionId: string, aiInfo: DialpadSessionAiInfo | null) => {
      if (!sessionId) return;
      patchSession(sessionId, { AiInfo: aiInfo });
    },
    [patchSession],
  );

  const invalidateSessionContactInfoCache = useCallback((target?: string) => {
    getContactInfoLookupKeysForTarget(target, homeCountryRef.current).forEach((lookupKey) => {
      sessionContactInfoCacheBustRef.current[lookupKey] =
        (sessionContactInfoCacheBustRef.current[lookupKey] || 0) + 1;
      delete sessionContactInfoCacheRef.current[lookupKey];
      delete sessionContactInfoRequestRef.current[lookupKey];
    });
  }, []);

  const requestDialpadAiSocketAuth = useCallback((tokenValue: string) => {
    const socket = dialpadAiSocketRef.current;
    const token = String(tokenValue || '').trim();
    if (!socket || !token) return;

    const maybeSkipDuplicate = () => {
      const lastAuthMeta = aiLastAuthMetaRef.current;
      const socketId = String(socket.id || '');
      const now = Date.now();
      return Boolean(
        lastAuthMeta &&
        lastAuthMeta.token === token &&
        lastAuthMeta.socketId === socketId &&
        now - lastAuthMeta.at < 1200,
      );
    };

    const emitAuth = () => {
      if (!socket.connected) return;
      if (maybeSkipDuplicate()) return;
      socket.emit('auth', token);
      aiLastAuthMetaRef.current = {
        token,
        socketId: String(socket.id || ''),
        at: Date.now(),
      };
      console.log('[DialpadContext] socket.emit("auth")', {
        tokenLength: token.length,
      });
    };

    if (aiAuthTimeoutRef.current) {
      clearTimeout(aiAuthTimeoutRef.current);
      aiAuthTimeoutRef.current = null;
    }

    if (socket.connected) {
      aiAuthTimeoutRef.current = setTimeout(() => {
        emitAuth();
      }, AI_AUTH_EMIT_DELAY_MS);
      return;
    }

    if (aiConnectAuthHandlerRef.current) {
      socket.off('connect', aiConnectAuthHandlerRef.current);
    }

    const handleConnectForAuth = () => {
      aiConnectAuthHandlerRef.current = null;
      aiAuthTimeoutRef.current = setTimeout(() => {
        emitAuth();
      }, AI_AUTH_EMIT_DELAY_MS);
    };

    aiConnectAuthHandlerRef.current = handleConnectForAuth;
    socket.on('connect', handleConnectForAuth);
    socket.connect();
  }, []);

  const openDialpad = useCallback((size: DialpadModalSize = 'mini') => {
    setIsDialpadOpen(true);
    setModalSize(size);
  }, []);

  const closeDialpad = useCallback(() => {
    setIsDialpadOpen(false);
  }, []);

  const toggleDialpad = useCallback((size?: DialpadModalSize) => {
    setIsDialpadOpen((prev) => {
      const next = !prev;
      if (next && size) {
        setModalSize(size);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);

  useEffect(() => {
    sessionsStateRef.current = sessions;
  }, [sessions]);

  const hasLiveSession = useMemo(
    () => Object.values(sessions).some((session) => isLiveSessionStatus(session.status)),
    [sessions],
  );

  useEffect(() => {
    hasLiveSessionRef.current = hasLiveSession;
  }, [hasLiveSession]);

  useEffect(() => {
    const socket = makeAISocketConnection();
    if (!socket) return;

    dialpadAiSocketRef.current = socket;
    setDialpadAiSocket(socket);

    return () => {
      if (aiAuthTimeoutRef.current) {
        clearTimeout(aiAuthTimeoutRef.current);
        aiAuthTimeoutRef.current = null;
      }
      if (aiConnectAuthHandlerRef.current) {
        socket.off('connect', aiConnectAuthHandlerRef.current);
        aiConnectAuthHandlerRef.current = null;
      }
      socket.disconnect();
      if (dialpadAiSocketRef.current === socket) {
        dialpadAiSocketRef.current = null;
      }
      aiLastAuthMetaRef.current = null;
      setDialpadAiSocket((prev: any) => (prev === socket ? null : prev));
    };
  }, []);

  const resolvePermissionPopup = useCallback((confirmed: boolean) => {
    setPermissionPopup(null);
    if (!permissionPopupResolverRef.current) return;
    permissionPopupResolverRef.current(confirmed);
    permissionPopupResolverRef.current = null;
  }, []);

  const showPermissionPopup = useCallback((popupState: DialpadPermissionPopupState) => {
    return new Promise<boolean>((resolve) => {
      if (permissionPopupResolverRef.current) {
        permissionPopupResolverRef.current(false);
      }
      permissionPopupResolverRef.current = resolve;
      setPermissionPopup(popupState);
    });
  }, []);

  const fetchQueueMetaDataById = useCallback(async (queueId: string, sessionId?: string) => {
    const normalizedQueueId = `${queueId || ''}`.trim();
    if (!normalizedQueueId) return null;

    const applyQueueMetaDataToSessions = (queueResult: any) => {
      setSessions((prev) => {
        let hasChanges = false;
        const nextSessions: Record<string, DialpadSession> = { ...prev };

        Object.entries(prev).forEach(([currentSessionId, currentSession]) => {
          if (sessionId && currentSessionId !== sessionId) return;

          const currentQueueId = `${currentSession?.queueMetaData?.id || ''}`.trim();
          if (currentQueueId !== normalizedQueueId) return;

          hasChanges = true;
          nextSessions[currentSessionId] = {
            ...currentSession,
            queueMetaData: {
              id: normalizedQueueId,
              response: queueResult,
            },
          };
        });

        return hasChanges ? nextSessions : prev;
      });
    };

    const cachedQueueResult = queueMetaDataCacheRef.current[normalizedQueueId];
    if (cachedQueueResult) {
      applyQueueMetaDataToSessions(cachedQueueResult);
      return cachedQueueResult;
    }

    if (!queueMetaDataRequestRef.current[normalizedQueueId]) {
      queueMetaDataRequestRef.current[normalizedQueueId] = callQueueInfo({
        uuid: normalizedQueueId,
      })
        .then((queueResponse) => {
          const queueResult =
            queueResponse?.data?.data?.result ?? queueResponse?.data?.result ?? null;
          queueMetaDataCacheRef.current[normalizedQueueId] = queueResult;
          return queueResult;
        })
        .finally(() => {
          queueMetaDataRequestRef.current[normalizedQueueId] = null;
        });
    }

    try {
      const queueResult = await queueMetaDataRequestRef.current[normalizedQueueId];
      applyQueueMetaDataToSessions(queueResult);
      return queueResult;
    } catch (error: any) {
      setLastError(error?.message || 'Unable to fetch queue info');
      return null;
    }
  }, []);

  const fetchCampaignMetaDataById = useCallback(async (campaignId: string, sessionId?: string) => {
    const normalizedCampaignId = `${campaignId || ''}`.trim();
    if (!normalizedCampaignId) return null;

    const applyCampaignMetaDataToSessions = (campaignResult: any) => {
      setSessions((prev) => {
        let hasChanges = false;
        const nextSessions: Record<string, DialpadSession> = { ...prev };

        Object.entries(prev).forEach(([currentSessionId, currentSession]) => {
          if (sessionId && currentSessionId !== sessionId) return;

          const currentCampaignId = `${currentSession?.campaignMetaData?.id || ''}`.trim();
          if (currentCampaignId !== normalizedCampaignId) return;

          hasChanges = true;
          nextSessions[currentSessionId] = {
            ...currentSession,
            campaignMetaData: {
              id: normalizedCampaignId,
              response: campaignResult,
            },
          };
        });

        return hasChanges ? nextSessions : prev;
      });
    };

    const cachedCampaignResult = campaignMetaDataCacheRef.current[normalizedCampaignId];
    if (cachedCampaignResult) {
      applyCampaignMetaDataToSessions(cachedCampaignResult);
      return cachedCampaignResult;
    }

    if (!campaignMetaDataRequestRef.current[normalizedCampaignId]) {
      campaignMetaDataRequestRef.current[normalizedCampaignId] = getCampaignDetail({
        campaignId: normalizedCampaignId,
      })
        .then((campaignResponse) => {
          const campaignResult =
            campaignResponse?.data?.data?.result ?? campaignResponse?.data?.result ?? null;
          campaignMetaDataCacheRef.current[normalizedCampaignId] = campaignResult;
          return campaignResult;
        })
        .finally(() => {
          campaignMetaDataRequestRef.current[normalizedCampaignId] = null;
        });
    }

    try {
      const campaignResult = await campaignMetaDataRequestRef.current[normalizedCampaignId];
      applyCampaignMetaDataToSessions(campaignResult);
      return campaignResult;
    } catch (error: any) {
      setLastError(error?.message || 'Unable to fetch campaign info');
      return null;
    }
  }, []);

  const ensureSessionContactInfo = useCallback(
    async (session: DialpadSession | null) => {
      if (!session?.id) return null;

      const currentSession = sessions[session.id];
      const resolvedSession = currentSession || session;
      if (resolvedSession?.contactInfo !== undefined) {
        return resolvedSession.contactInfo ?? null;
      }

      /* A call the dialler put through arrives FROM the campaign's number,
         so looking that up named whoever owns the campaign's number ("Saved
         as Loopback Test IVR", 13 Oct 2026). The lead's own number, read off
         the call, is the person on the line. */
      const leadLookupNumber =
        resolvedSession?.direction === 'incoming'
          ? campaignLeadOfSession(resolvedSession).number
          : '';
      const lookupNumber =
        toNullableString(normalizeDialTarget(leadLookupNumber)) ??
        toNullableString(getHeaderFirstValue(resolvedSession?.headers, 'x-originalnumber')) ??
        normalizeDialTarget(resolvedSession?.remoteNumber || '') ??
        normalizeDialTarget(resolvedSession?.extension || '');

      if (!lookupNumber) {
        patchSession(session.id, { contactInfo: null });
        return null;
      }

      const isExtensionLookup = lookupNumber.length <= 4;
      const lookupType = isExtensionLookup ? 'extension' : 'phone';
      const lookupKey = `${lookupType}:${lookupNumber}`;
      const rawLookupValue =
        leadLookupNumber ||
        getHeaderFirstValue(resolvedSession?.headers, 'x-originalnumber') ||
        lookupNumber;
      // SIP delivers the remote number as plain digits (no leading "+"), but
      // contacts are stored/matched E.164-style — the create-contact form
      // already prefixes "+" before saving. Looking up without the same
      // prefix caused real contacts to read as "not in contacts" here while
      // still tripping the backend's duplicate-phone check on save.
      const payload = isExtensionLookup
        ? { type: 'extension', extension: rawLookupValue }
        : { type: 'phone', phone: rawLookupValue.startsWith('+') ? rawLookupValue : `+${rawLookupValue}` };

      if (Object.prototype.hasOwnProperty.call(sessionContactInfoCacheRef.current, lookupKey)) {
        const cachedContactInfo = sessionContactInfoCacheRef.current[lookupKey];
        patchSession(session.id, { contactInfo: cachedContactInfo });
        return cachedContactInfo;
      }

      if (isExtensionLookup && isCampaignOrQueueSession(resolvedSession)) {
        patchSession(session.id, { contactInfo: null });
        return null;
      }

      if (!sessionContactInfoRequestRef.current[lookupKey]) {
        const cacheBustVersion = sessionContactInfoCacheBustRef.current[lookupKey] || 0;
        const contactInfoRequest = getContactInfoV1(payload)
          .then((response) => {
            const responseData = response?.data?.data;
            const contactInfo = responseData?.result ?? responseData ?? null;
            if ((sessionContactInfoCacheBustRef.current[lookupKey] || 0) === cacheBustVersion) {
              sessionContactInfoCacheRef.current[lookupKey] = contactInfo;
            }
            return contactInfo;
          })
          .catch(() => {
            if ((sessionContactInfoCacheBustRef.current[lookupKey] || 0) === cacheBustVersion) {
              sessionContactInfoCacheRef.current[lookupKey] = null;
            }
            return null;
          })
          .finally(() => {
            if (sessionContactInfoRequestRef.current[lookupKey] === contactInfoRequest) {
              sessionContactInfoRequestRef.current[lookupKey] = null;
            }
          });
        sessionContactInfoRequestRef.current[lookupKey] = contactInfoRequest;
      }

      const contactInfo = await sessionContactInfoRequestRef.current[lookupKey];
      patchSession(session.id, { contactInfo });
      return contactInfo;
    },
    [patchSession, sessions],
  );

  // ensureSessionContactInfo caches lookups (including "no contact found") and
  // never re-fetches once a session has a contactInfo value — so saving a
  // contact mid-call needs to push the fresh result in directly rather than
  // asking ensureSessionContactInfo to look it up again.
  const refreshSessionContactInfo = useCallback(
    (sessionId: string, contactInfo: any) => {
      const session = sessions[sessionId];
      const leadLookupNumber =
        session?.direction === 'incoming' ? campaignLeadOfSession(session).number : '';
      const lookupNumber =
        toNullableString(normalizeDialTarget(leadLookupNumber)) ??
        toNullableString(getHeaderFirstValue(session?.headers, 'x-originalnumber')) ??
        normalizeDialTarget(session?.remoteNumber || '') ??
        normalizeDialTarget(session?.extension || '');

      if (lookupNumber) {
        const isExtensionLookup = lookupNumber.length <= 4;
        const lookupKey = `${isExtensionLookup ? 'extension' : 'phone'}:${lookupNumber}`;
        sessionContactInfoCacheRef.current[lookupKey] = contactInfo;
        sessionContactInfoCacheBustRef.current[lookupKey] =
          (sessionContactInfoCacheBustRef.current[lookupKey] || 0) + 1;
      }

      patchSession(sessionId, { contactInfo });
    },
    [patchSession, sessions],
  );

  const stopMediaStream = useCallback((stream: MediaStream | null | undefined) => {
    if (!stream) return;
    stream.getTracks().forEach((track) => {
      track.stop();
    });
  }, []);

  const queryMediaPermissionState = useCallback(
    async (permissionName: DialpadMediaPermissionName): Promise<PermissionState | null> => {
      if (typeof navigator === 'undefined' || !navigator.permissions?.query) return null;

      try {
        const status = await navigator.permissions.query({
          name: permissionName as PermissionName,
        });
        return status.state;
      } catch {
        return null;
      }
    },
    [],
  );

  const ensureMandatoryMicrophonePermission = useCallback(async () => {
    if (typeof window === 'undefined') return;
    if (!navigator?.mediaDevices?.getUserMedia) return;

    const pendingPermissions: DialpadMandatoryPermissionPrompt[] = [];
    for (const prompt of DIALPAD_MANDATORY_PERMISSION_PROMPTS) {
      const state = await queryMediaPermissionState(prompt.permissionName);
      if (state !== 'granted') {
        pendingPermissions.push(prompt);
      }
    }

    if (pendingPermissions.length === 0) return;

    const isAllBlocked = await (async () => {
      for (const p of pendingPermissions) {
        const state = await queryMediaPermissionState(p.permissionName);
        if (state !== 'denied') return false;
      }
      return true;
    })();

    if (isAllBlocked) {
      await showPermissionPopup({
        title: 'Permissions Blocked',
        description:
          'Microphone access is blocked. Please allow it in your browser settings to make calls.',
        actionLabel: 'I Understand',
      });
      return;
    }

    const confirmed = await showPermissionPopup({
      title: 'Permissions Required',
      description:
        'Microphone access is required for phone calls. Click "Allow Access" and then "Allow" in the browser popup.',
      actionLabel: 'Allow Access',
      pendingPermissions: pendingPermissions.map((p) => p.permissionName),
    });

    if (!confirmed) {
      setLastError('Microphone access is required for phone calls.');
      return;
    }

    const combinedConstraints: MediaStreamConstraints = {
      audio: pendingPermissions.some((p) => p.constraints.audio),
      video: pendingPermissions.some((p) => p.constraints.video),
    };

    try {
      const stream = await navigator.mediaDevices.getUserMedia(combinedConstraints);
      stopMediaStream(stream);
    } catch (error: any) {
      const normalizedErrorName = `${error?.name || ''}`.toLowerCase();
      const isPermissionDenied =
        normalizedErrorName.includes('notallowed') ||
        normalizedErrorName.includes('permission') ||
        normalizedErrorName.includes('security');

      if (isPermissionDenied) {
        await showPermissionPopup({
          title: 'Access Blocked',
          description:
            'Permission was denied. Please allow microphone access from browser site settings and reload the page.',
          actionLabel: 'I Understand',
        });
        setLastError('Microphone access is required for phone calls.');
      } else {
        const fallbackMessage = error?.message || 'Unable to access media devices.';
        setLastError(fallbackMessage);
      }
    }
  }, [queryMediaPermissionState, showPermissionPopup, stopMediaStream]);

  /* The microphone check is for the app, not for the public pages a signed-in person can also open
     (the pricing page, sign-up): a "Permissions Blocked" pop-up over the plans is wrong. It runs as
     soon as they are on an app page. */
  useEffect(() => {
    if (loader || !user?.token) return;
    const onPublicPage = () => ['/pricing', '/get-started', '/sign-up'].some((p) => window.location.pathname === p || window.location.pathname.startsWith(`${p}/`));
    let done = false;
    const run = () => {
      if (done || onPublicPage()) return;
      done = true;
      void ensureMandatoryMicrophonePermission();
    };
    run();
    if (done) return;
    const id = window.setInterval(() => {
      run();
      if (done) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [ensureMandatoryMicrophonePermission, loader, user?.token]);

  useEffect(() => {
    return () => {
      if (permissionPopupResolverRef.current) {
        permissionPopupResolverRef.current(false);
        permissionPopupResolverRef.current = null;
      }
    };
  }, []);

  const applyPreferredAudioSink = useCallback(
    (element: HTMLMediaElement, kind: 'call' | 'ringer') => {
      const preferences = readWebRtcAudioDevicePreferences();
      const deviceId = kind === 'ringer' ? preferences.ringerId : preferences.outputId;
      void setAudioOutputDevice(element, deviceId).catch(() => undefined);
    },
    [],
  );

  const ensureSessionAudioElement = useCallback((sessionId: string) => {
    if (typeof window === 'undefined') return null;

    const cached = sessionAudioRef.current[sessionId];
    if (cached && document.body.contains(cached)) return cached;

    const audioElementId = getSessionAudioElementId(sessionId);
    const existingElement = document.getElementById(audioElementId);
    if (existingElement instanceof HTMLAudioElement) {
      existingElement.autoplay = true;
      existingElement.setAttribute('playsinline', 'true');
      existingElement.setAttribute('webkit-playsinline', 'true');
      existingElement.hidden = true;
      existingElement.muted = !(speakerStateRef.current[sessionId] ?? true);
      applyPreferredAudioSink(existingElement, 'call');
      sessionAudioRef.current[sessionId] = existingElement;
      return existingElement;
    }

    const audioElement = document.createElement('audio');
    audioElement.id = audioElementId;
    audioElement.autoplay = true;
    audioElement.setAttribute('playsinline', 'true');
    audioElement.setAttribute('webkit-playsinline', 'true');
    audioElement.hidden = true;
    audioElement.muted = !(speakerStateRef.current[sessionId] ?? true);
    applyPreferredAudioSink(audioElement, 'call');
    document.body.appendChild(audioElement);
    sessionAudioRef.current[sessionId] = audioElement;
    return audioElement;
  }, [applyPreferredAudioSink]);

  const ensureIncomingRingtoneElement = useCallback(() => {
    if (typeof window === 'undefined') return null;

    const cached = incomingRingtoneRef.current;
    if (cached && document.body.contains(cached)) return cached;

    const existingElement = document.getElementById(INCOMING_RINGTONE_AUDIO_ID);
    if (existingElement instanceof HTMLAudioElement) {
      existingElement.loop = true;
      existingElement.preload = 'auto';
      existingElement.hidden = true;
      existingElement.src = INCOMING_RINGTONE_SOURCE;
      existingElement.setAttribute('playsinline', 'true');
      existingElement.setAttribute('webkit-playsinline', 'true');
      applyPreferredAudioSink(existingElement, 'ringer');
      incomingRingtoneRef.current = existingElement;
      return existingElement;
    }

    const audioElement = document.createElement('audio');
    audioElement.id = INCOMING_RINGTONE_AUDIO_ID;
    audioElement.loop = true;
    audioElement.preload = 'auto';
    audioElement.src = INCOMING_RINGTONE_SOURCE;
    audioElement.hidden = true;
    audioElement.setAttribute('playsinline', 'true');
    audioElement.setAttribute('webkit-playsinline', 'true');
    applyPreferredAudioSink(audioElement, 'ringer');
    document.body.appendChild(audioElement);
    incomingRingtoneRef.current = audioElement;
    return audioElement;
  }, [applyPreferredAudioSink]);

  useEffect(() => {
    const applySelectedDevices = async (event: Event) => {
      Object.values(sessionAudioRef.current).forEach((element) =>
        applyPreferredAudioSink(element, 'call'),
      );
      if (incomingRingtoneRef.current) {
        applyPreferredAudioSink(incomingRingtoneRef.current, 'ringer');
      }

      const eventPreferences = (event as CustomEvent)?.detail;
      const preferences = eventPreferences || readWebRtcAudioDevicePreferences();
      if (preferences.inputId === selectedAudioInputRef.current) return;
      selectedAudioInputRef.current = preferences.inputId;

      const audioSenders = Object.values(sessionRef.current)
        .map((session: any) => session?.connection as RTCPeerConnection | undefined)
        .filter(Boolean)
        .flatMap((connection) => connection?.getSenders?.() || [])
        .filter((sender) => sender.track?.kind === 'audio');
      if (audioSenders.length === 0) return;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: microphoneConstraint(preferences.inputId),
          video: false,
        });
        const sourceTrack = stream.getAudioTracks()[0];
        if (!sourceTrack) return;
        await Promise.all(
          audioSenders.map(async (sender, index) => {
            const oldTrack = sender.track;
            const replacement = index === audioSenders.length - 1 ? sourceTrack : sourceTrack.clone();
            await sender.replaceTrack(replacement);
            oldTrack?.stop();
          }),
        );
      } catch (error: any) {
        setLastError(error?.message || 'Unable to switch microphone.');
      }
    };
    const handleSelectedDevices = (event: Event) => void applySelectedDevices(event);
    window.addEventListener(WEBRTC_AUDIO_DEVICE_EVENT, handleSelectedDevices);
    return () => window.removeEventListener(WEBRTC_AUDIO_DEVICE_EVENT, handleSelectedDevices);
  }, [applyPreferredAudioSink]);

  const playIncomingRingtone = useCallback(
    (sessionId: string) => {
      incomingRingingSessionIdsRef.current.add(sessionId);
      const audioElement = ensureIncomingRingtoneElement();
      if (!audioElement) return;

      if (audioElement.paused) {
        audioElement.currentTime = 0;
      }

      /* My Account › Notifications › Sounds, per browser: "Phone ringer", or
         "Alert while on a call" when another call is already connected. Both
         default to 100%, the full volume this element always played at; muted
         is silent. The output device is untouched - that stays with
         applyPreferredAudioSink above. */
      const onAnotherCall = Object.entries(sessionsStateRef.current).some(
        ([otherId, other]) =>
          otherId !== sessionId && (other?.status === 'accepted' || other?.status === 'confirmed'),
      );
      try {
        audioElement.volume = notificationSoundVolume(onAnotherCall ? 'onCall' : 'ringer', 1);
      } catch {
        /* Some browsers (iOS) do not let a page set volume; it rings as before. */
      }

      void audioElement.play().catch(() => undefined);
    },
    [ensureIncomingRingtoneElement],
  );

  const stopIncomingRingtone = useCallback((sessionId?: string) => {
    if (sessionId) {
      incomingRingingSessionIdsRef.current.delete(sessionId);
    } else {
      incomingRingingSessionIdsRef.current.clear();
    }

    if (incomingRingingSessionIdsRef.current.size > 0) return;

    const audioElement =
      incomingRingtoneRef.current ?? document.getElementById(INCOMING_RINGTONE_AUDIO_ID);
    if (!(audioElement instanceof HTMLAudioElement)) {
      incomingRingtoneRef.current = null;
      return;
    }

    try {
      audioElement.pause();
      audioElement.currentTime = 0;
    } catch {
      // Ignore ringtone cleanup failures.
    }

    incomingRingtoneRef.current = audioElement;
  }, []);

  const requestServerHangup = useCallback((sessionId: string, rawSession?: any) => {
    const session = rawSession || sessionRef.current[sessionId];
    const sipCallId = String(session?._request?.call_id || session?.id || sessionId || '').trim();
    if (!sipCallId || serverHangupRequestedRef.current.has(sipCallId)) return;

    const token = localStorage.getItem(SESSION_NAME) || '';
    if (!token) return;

    serverHangupRequestedRef.current.add(sipCallId);
    try {
      void fetch(`${getEnv().VITE_API_BASE_URL}/api/internal/recording-control/toggle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          sip_call_id: sipCallId,
          channel_uuids: trustedChannelUuidsFromSession(session),
          action: 'hangup',
        }),
        keepalive: true,
      })
        .then(async (response) => ({
          response,
          result: await response.json().catch(() => ({})),
        }))
        .then(({ response, result }) => {
          if (!response.ok || result?.success !== true) {
            // Allow a later SIP end/failure or pagehide signal to retry when
            // the server did not confirm that it handled the hangup.
            serverHangupRequestedRef.current.delete(sipCallId);
            return;
          }

          // The switch may successfully end a channel without JsSIP receiving
          // a final BYE (for example after a merge, transport loss, or a stale
          // browser dialog). The server response is authoritative: remove the
          // call from the live UI immediately so the surviving call becomes
          // the active card instead of leaving the ended caller on screen.
          if (result?.ended === true) {
            patchSession(sessionId, {
              status: 'ended',
              isOnHold: false,
              isMuted: false,
              isRecording: false,
              endedAt: Date.now(),
              cause: 'NORMAL_CLEARING',
              eventOriginator: 'local',
            });
            stopIncomingRingtone(sessionId);
          }
        })
        .catch(() => {
          // Allow a later SIP end/failure or unload signal to retry best-effort cleanup.
          serverHangupRequestedRef.current.delete(sipCallId);
        });
    } catch {
      serverHangupRequestedRef.current.delete(sipCallId);
    }
  }, [patchSession, stopIncomingRingtone]);

  const hangupLiveSessions = useCallback(() => {
    Object.entries(sessionsStateRef.current).forEach(([sessionId, sessionState]) => {
      if (!isLiveSessionStatus(sessionState.status)) return;

      const session = sessionRef.current[sessionId];
      requestServerHangup(sessionId, session);
      if (!session) return;

      stopIncomingRingtone(sessionId);
      try {
        session.terminate();
      } catch {
        // Ignore termination errors during browser unload.
      }
    });
  }, [requestServerHangup, stopIncomingRingtone]);

  useEffect(() => {
    if (!hasLiveSession) return;

    let didHangupOnUnload = false;

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = 'There is an ongoing call.';
    };

    const handleConfirmedUnload = () => {
      if (didHangupOnUnload) return;
      didHangupOnUnload = true;
      hangupLiveSessions();
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleConfirmedUnload);
    window.addEventListener('unload', handleConfirmedUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleConfirmedUnload);
      window.removeEventListener('unload', handleConfirmedUnload);
    };
  }, [hangupLiveSessions, hasLiveSession]);

  const clearSpeakFirstTransferBySession = useCallback((sessionId: string) => {
    const currentSpeakFirstTransfer = speakFirstTransferRef.current;
    if (!currentSpeakFirstTransfer) return;

    if (currentSpeakFirstTransfer.consultSessionId === sessionId) {
      speakFirstTransferRef.current = {
        ...currentSpeakFirstTransfer,
        consultSessionId: undefined,
      };
      setActiveSpeakFirstTarget(null);
      return;
    }

    if (currentSpeakFirstTransfer.mainSessionId === sessionId) {
      speakFirstTransferRef.current = null;
      setActiveSpeakFirstTarget(null);
      return;
    }

    const sessionState = sessionsStateRef.current[sessionId];
    if (!sessionState) return;

    const speakFirstTargetVariants = new Set(
      getDialTargetVariants(currentSpeakFirstTransfer.target, homeCountryRef.current),
    );
    if (speakFirstTargetVariants.size === 0) return;

    const sessionTargetVariants = new Set([
      ...getDialTargetVariants(sessionState.remoteNumber, homeCountryRef.current),
      ...getDialTargetVariants(sessionState.extension || '', homeCountryRef.current),
    ]);
    const matchesSpeakFirstTarget = Array.from(sessionTargetVariants).some((sessionTargetVariant) =>
      speakFirstTargetVariants.has(sessionTargetVariant),
    );

    if (!matchesSpeakFirstTarget) return;

    // Clear stale lock when consult session was not linked by id but clearly belongs to this target.
    speakFirstTransferRef.current = null;
    setActiveSpeakFirstTarget(null);
  }, []);

  const removeSessionAudioResources = useCallback((sessionId: string) => {
    const detachPeerListeners = peerConnectionCleanupRef.current[sessionId];
    if (detachPeerListeners) {
      detachPeerListeners();
      delete peerConnectionCleanupRef.current[sessionId];
    }

    const audioElementId = getSessionAudioElementId(sessionId);
    const targetElement =
      sessionAudioRef.current[sessionId] ?? document.getElementById(audioElementId);
    if (!(targetElement instanceof HTMLAudioElement)) {
      delete sessionAudioRef.current[sessionId];
      delete speakerStateRef.current[sessionId];
      return;
    }

    try {
      targetElement.pause();
      targetElement.srcObject = null;
      targetElement.remove();
    } catch {
      // Ignore audio cleanup failures and continue SIP teardown.
    }

    delete sessionAudioRef.current[sessionId];
    delete speakerStateRef.current[sessionId];
  }, []);

  const attachRemoteStreamToAudio = useCallback(
    (sessionId: string, stream: MediaStream) => {
      const audioElement = ensureSessionAudioElement(sessionId);
      if (!audioElement) return;

      if (audioElement.srcObject !== stream) {
        audioElement.srcObject = stream;
      }

      void audioElement.play().catch(() => undefined);
    },
    [ensureSessionAudioElement],
  );

  const bindPeerConnectionAudio = useCallback(
    (sessionId: string, peerConnection: RTCPeerConnection | null | undefined) => {
      if (!peerConnection) return;

      const existingCleanup = peerConnectionCleanupRef.current[sessionId];
      if (existingCleanup) {
        existingCleanup();
      }

      const attachStream = (stream: MediaStream | null | undefined) => {
        if (!stream) return;
        attachRemoteStreamToAudio(sessionId, stream);
      };

      if (typeof (peerConnection as any).getRemoteStreams === 'function') {
        const legacyStreams = (peerConnection as any).getRemoteStreams() as MediaStream[];
        if (legacyStreams?.[0]) {
          attachStream(legacyStreams[0]);
        }
      }

      const remoteAudioTracks = peerConnection
        .getReceivers()
        .map((receiver) => receiver.track)
        .filter((track): track is MediaStreamTrack => !!track && track.kind === 'audio');

      if (remoteAudioTracks.length) {
        attachStream(new MediaStream(remoteAudioTracks));
      }

      const onTrack = (event: RTCTrackEvent) => {
        if (event.streams?.[0]) {
          attachStream(event.streams[0]);
          return;
        }

        if (event.track?.kind !== 'audio') return;

        const audioElement = ensureSessionAudioElement(sessionId);
        if (!audioElement) return;

        const currentStream =
          audioElement.srcObject instanceof MediaStream
            ? audioElement.srcObject
            : new MediaStream();
        const alreadyExists = currentStream
          .getTracks()
          .some((track) => track.id === event.track.id);
        if (!alreadyExists) {
          currentStream.addTrack(event.track);
        }
        audioElement.srcObject = currentStream;
        void audioElement.play().catch(() => undefined);
      };

      const onAddStream = (event: Event) => {
        const streamEvent = event as Event & { stream?: MediaStream };
        attachStream(streamEvent.stream);
      };

      peerConnection.addEventListener('track', onTrack);
      peerConnection.addEventListener('addstream', onAddStream);

      peerConnectionCleanupRef.current[sessionId] = () => {
        peerConnection.removeEventListener('track', onTrack);
        peerConnection.removeEventListener('addstream', onAddStream);
      };
    },
    [attachRemoteStreamToAudio, ensureSessionAudioElement],
  );

  const registerSessionAudio = useCallback(
    (sessionId: string, session: any) => {
      ensureSessionAudioElement(sessionId);

      const syncConnectionAudio = () => {
        bindPeerConnectionAudio(sessionId, session?.connection);
      };

      session.on('peerconnection', ({ peerconnection }: { peerconnection: RTCPeerConnection }) => {
        bindPeerConnectionAudio(sessionId, peerconnection);
      });

      session.on('progress', syncConnectionAudio);
      session.on('accepted', syncConnectionAudio);
      session.on('confirmed', syncConnectionAudio);

      syncConnectionAudio();
    },
    [bindPeerConnectionAudio, ensureSessionAudioElement],
  );

  const switchActiveSession = useCallback(
    (sessionId: string) => {
      const targetSession = sessionRef.current[sessionId];
      if (!targetSession) return;

      Object.entries(sessionRef.current).forEach(([currentSessionId, session]) => {
        if (!session || currentSessionId === sessionId) return;

        try {
          const canHold = Boolean(session?.isEstablished?.());
          const isOnLocalHold = Boolean(session?.isOnHold?.()?.local);
          if (canHold && !isOnLocalHold) {
            session.hold();
          }
          if (canHold) {
            patchSession(currentSessionId, { isOnHold: true });
          }
        } catch (error: any) {
          setLastError(error?.message || 'Unable to hold background call session');
        }
      });

      try {
        const canUnhold = Boolean(targetSession?.isEstablished?.());
        const isOnLocalHold = Boolean(targetSession?.isOnHold?.()?.local);
        if (canUnhold && isOnLocalHold) {
          targetSession.unhold();
        }

        patchSession(sessionId, { isOnHold: false });
        setActiveSessionId(sessionId);
      } catch (error: any) {
        setLastError(error?.message || 'Unable to switch active call session');
      }
    },
    [patchSession],
  );

  const registerSessionListeners = useCallback(
    (sessionId: string, session: any, sessionDirection: SessionDirection) => {
      let iceCandidateReadyTimeout: ReturnType<typeof setTimeout> | null = null;
      let hasReleasedIceReady = false;

      const clearIceCandidateReadyTimeout = () => {
        if (!iceCandidateReadyTimeout) return;
        clearTimeout(iceCandidateReadyTimeout);
        iceCandidateReadyTimeout = null;
      };

      session.on('icecandidate', (candidateEvent: any) => {
        if (hasReleasedIceReady || typeof candidateEvent?.ready !== 'function') return;

        clearIceCandidateReadyTimeout();
        iceCandidateReadyTimeout = setTimeout(() => {
          if (hasReleasedIceReady) return;
          hasReleasedIceReady = true;
          candidateEvent.ready();
        }, ICE_CANDIDATE_READY_DEBOUNCE_MS);
      });

      const clearUnansweredIncomingSession = (wasActiveSession: boolean, countAsMissed = true) => {
        clearIceCandidateReadyTimeout();
        /* Tell the duty hook: the queue engine counts this as a missed call
           and, past its limit, stops offering calls without saying so. Not
           for a campaign leg another phone won: that phone answered. */
        if (countAsMissed) {
          window.dispatchEvent(new CustomEvent(INCOMING_UNANSWERED_EVENT, { detail: { sessionId } }));
        }
        removeSessionAudioResources(sessionId);
        delete sessionRef.current[sessionId];
        delete speakerStateRef.current[sessionId];
        clearSpeakFirstTransferBySession(sessionId);
        answeredSessionIdsRef.current.delete(sessionId);
        setCampaignContactCards(null);

        setSessions((prev) => {
          if (!prev[sessionId]) return prev;
          const next = { ...prev };
          delete next[sessionId];
          return next;
        });

        if (!wasActiveSession) return;

        const fallbackSession =
          Object.values(sessionsStateRef.current)
            .filter((existingSession) => existingSession.id !== sessionId)
            .sort((left, right) => right.startedAt - left.startedAt)[0] || null;
        const fallbackSessionId = fallbackSession?.id ?? null;
        setActiveSessionId(fallbackSessionId);
      };

      session.on('connecting', () => patchSession(sessionId, { status: 'connecting' }));
      session.on('progress', (event: any) => {
        /* Both are recorded; neither is ever cleared, because a call that has
           alerted has alerted even if more early media follows. */
        const code = event?.response?.status_code;
        patchSession(sessionId, {
          status: 'ringing',
          ...(code === 180 ? { hasAlerting: true } : {}),
          ...(code === 183 ? { hadEarlyMedia: true } : {}),
        });
        if (sessionDirection === 'incoming') {
          playIncomingRingtone(sessionId);
        }
      });
      session.on('accepted', () => {
        answeredSessionIdsRef.current.add(sessionId);
        stopIncomingRingtone(sessionId);
        patchSession(sessionId, {
          status: 'accepted',
          hasAnswered: true,
          connectedAt: sessionsStateRef.current[sessionId]?.connectedAt || Date.now(),
        });
      });
      session.on('confirmed', () => {
        answeredSessionIdsRef.current.add(sessionId);
        confirmedAtRef.current[sessionId] = confirmedAtRef.current[sessionId] || Date.now();
        stopIncomingRingtone(sessionId);
        patchSession(sessionId, {
          status: 'confirmed',
          hasAnswered: true,
          confirmedAt: confirmedAtRef.current[sessionId],
          connectedAt: sessionsStateRef.current[sessionId]?.connectedAt || Date.now(),
        });
      });
      session.on('hold', () => patchSession(sessionId, { isOnHold: true }));
      session.on('unhold', () => patchSession(sessionId, { isOnHold: false }));
      session.on('muted', (event: { audio?: boolean }) =>
        patchSession(sessionId, { isMuted: event?.audio ?? true }),
      );
      session.on('unmuted', (event: { audio?: boolean }) => {
        if (event?.audio === false) return;
        patchSession(sessionId, { isMuted: false });
      });
      session.on('newDTMF', () => undefined);
      session.on('newInfo', () => undefined);

      session.on('ended', (event: any) => {
        clearIceCandidateReadyTimeout();
        const wasActiveSession = activeSessionIdRef.current === sessionId;
        const sessionState = sessionsStateRef.current[sessionId];
        const shouldSwitchToMaxiOnSessionEnd =
          wasActiveSession && isCampaignOrQueueSession(sessionState);
        /* A campaign leg this agent was never put through on - the switch
           cancelled it because another phone won ("Call completed
           elsewhere"), or never accepted the answer this browser started by
           itself - leaves quietly: no wrap-up for a call they never had
           (15 Oct 2026, Progressive: 8706 was handed a wrap-up for the lead
           1000 was talking to). Back to "Ready for the next call". */
        const endPlan = endedLegPlan({
          facts: {
            status: 'ended',
            direction: sessionDirection,
            cause: event?.cause,
            sipStatusCode: event?.message?.status_code,
            sipReasonHeaderText: readReasonHeader(event?.message).text,
            sipReasonPhrase: event?.message?.reason_phrase,
            q850Cause: readReasonHeader(event?.message).code,
            q850Protocol: readReasonHeader(event?.message).protocol,
            connectedAt: sessionState?.connectedAt,
            /* Put through = the switch acknowledged the answer (21 Oct 2026:
               an answer that crossed the ring-all CANCEL got a wrap-up). */
            confirmedAt: confirmedAtRef.current[sessionId] ?? null,
          },
          isCampaignCall: isCampaignCallSession(sessionState),
          answeredHere: Boolean(sessionState?.hasAnswered) || answeredSessionIdsRef.current.has(sessionId),
        });
        stopIncomingRingtone(sessionId);
        if (endPlan.clear) {
          /* Tell the campaign screen how the offer ended - a colleague took
             it, the caller hung up, or it rang out - so it says so and
             counts only a real miss (inbound-offer-log). */
          if (endPlan.offerEnd) announceOfferEnded(sessionId, endPlan.offerEnd);
          delete confirmedAtRef.current[sessionId];
          /* Another phone answering it is not a missed call either. */
          clearUnansweredIncomingSession(wasActiveSession, endPlan.countAsMissed);
          return;
        }

        patchSession(sessionId, {
          status: 'ended',
          isOnHold: false,
          isMuted: false,
          isRecording: false,
          endedAt: Date.now(),
          cause: event?.cause || 'ended',
          sipStatusCode: event?.message?.status_code,
          sipReasonPhrase:
            event?.message?.reason_phrase || readReasonHeader(event?.message).text,
          sipReasonHeaderText: readReasonHeader(event?.message).text,
          q850Cause: readReasonHeader(event?.message).code,
          q850Protocol: readReasonHeader(event?.message).protocol,
          eventOriginator: event?.originator || 'system',
        });
        removeSessionAudioResources(sessionId);
        delete sessionRef.current[sessionId];
        delete speakerStateRef.current[sessionId];
        clearSpeakFirstTransferBySession(sessionId);
        answeredSessionIdsRef.current.delete(sessionId);
        delete confirmedAtRef.current[sessionId];

        if (!wasActiveSession) return;

        const remainingSessionIds = Object.keys(sessionRef.current);
        const fallbackSessionId = remainingSessionIds[remainingSessionIds.length - 1];

        if (fallbackSessionId) {
          switchActiveSession(fallbackSessionId);
          return;
        }

        if (shouldSwitchToMaxiOnSessionEnd) {
          setModalSize('maxi');
        }

        setActiveSessionId(sessionId);
      });

      session.on('failed', (event: any) => {
        clearIceCandidateReadyTimeout();
        const wasActiveSession = activeSessionIdRef.current === sessionId;
        const sessionState = sessionsStateRef.current[sessionId];
        /* A campaign leg this agent was never put through on - the switch
           cancelled it because another phone won ("Call completed
           elsewhere"), or never accepted the answer this browser started by
           itself - leaves quietly: no wrap-up for a call they never had
           (15 Oct 2026, Progressive: 8706 was handed a wrap-up for the lead
           1000 was talking to). Back to "Ready for the next call". */
        const endPlan = endedLegPlan({
          facts: {
            status: 'failed',
            direction: sessionDirection,
            cause: event?.cause,
            sipStatusCode: event?.message?.status_code,
            sipReasonHeaderText: readReasonHeader(event?.message).text,
            sipReasonPhrase: event?.message?.reason_phrase,
            q850Cause: readReasonHeader(event?.message).code,
            q850Protocol: readReasonHeader(event?.message).protocol,
            connectedAt: sessionState?.connectedAt,
            /* Put through = the switch acknowledged the answer (21 Oct 2026:
               an answer that crossed the ring-all CANCEL got a wrap-up). */
            confirmedAt: confirmedAtRef.current[sessionId] ?? null,
          },
          isCampaignCall: isCampaignCallSession(sessionState),
          answeredHere: Boolean(sessionState?.hasAnswered) || answeredSessionIdsRef.current.has(sessionId),
        });
        const notMineReason = endPlan.notMineReason;
        /* The switch cancelled this leg because another phone won (or the
           customer left first): the leg is already gone, and the channels
           this session knows of are the CUSTOMER's - asking the server to
           hang them up would end the lead's call with the agent who took it. */
        const cancelledBySwitch =
          notMineReason === 'answered elsewhere' || notMineReason === 'cancelled before it was put through';
        if (
          !cancelledBySwitch &&
          (!sessionState || isLiveSessionStatus(sessionState.status)) &&
          shouldRequestServerHangupAfterFailure(event, sessionState)
        ) {
          requestServerHangup(sessionId, session);
        }
        const shouldSwitchToMaxiOnSessionEnd =
          wasActiveSession && isCampaignOrQueueSession(sessionState);
        stopIncomingRingtone(sessionId);
        if (endPlan.clear) {
          /* Tell the campaign screen how the offer ended - a colleague took
             it, the caller hung up, or it rang out - so it says so and
             counts only a real miss (inbound-offer-log). */
          if (endPlan.offerEnd) announceOfferEnded(sessionId, endPlan.offerEnd);
          delete confirmedAtRef.current[sessionId];
          /* Another phone answering it is not a missed call either. */
          clearUnansweredIncomingSession(wasActiveSession, endPlan.countAsMissed);
          return;
        }

        patchSession(sessionId, {
          status: 'failed',
          isOnHold: false,
          isMuted: false,
          isRecording: false,
          endedAt: Date.now(),
          cause: event?.cause || 'failed',
          sipStatusCode: event?.message?.status_code,
          sipReasonPhrase:
            event?.message?.reason_phrase || readReasonHeader(event?.message).text,
          sipReasonHeaderText: readReasonHeader(event?.message).text,
          q850Cause: readReasonHeader(event?.message).code,
          q850Protocol: readReasonHeader(event?.message).protocol,
          eventOriginator: event?.originator || 'system',
        });
        removeSessionAudioResources(sessionId);
        delete sessionRef.current[sessionId];
        delete speakerStateRef.current[sessionId];
        clearSpeakFirstTransferBySession(sessionId);
        answeredSessionIdsRef.current.delete(sessionId);
        delete confirmedAtRef.current[sessionId];

        if (!wasActiveSession) return;

        const remainingSessionIds = Object.keys(sessionRef.current);
        const fallbackSessionId = remainingSessionIds[remainingSessionIds.length - 1];

        if (fallbackSessionId) {
          switchActiveSession(fallbackSessionId);
          return;
        }

        if (shouldSwitchToMaxiOnSessionEnd) {
          setModalSize('maxi');
        }

        setActiveSessionId(sessionId);
      });
    },
    [
      clearSpeakFirstTransferBySession,
      patchSession,
      playIncomingRingtone,
      removeSessionAudioResources,
      requestServerHangup,
      setCampaignContactCards,
      setCampaignSkipRequest,
      stopIncomingRingtone,
      switchActiveSession,
    ],
  );

  const registerUaListeners = useCallback(
    (ua: any) => {
      ua.on('connecting', () => {
        setUaStatus('connecting');
        setLastError(null);
      });

      ua.on('connected', () => {
        setUaStatus('connected');
        setLastError(null);
      });

      ua.on('disconnected', (event: any) => {
        setUaStatus('disconnected');
        setIsRegistered(false);
        setLastError(event?.reason || event?.cause || 'WebSocket disconnected');
        stopIncomingRingtone();
        Object.keys(sessionRef.current).forEach((sessionId) => {
          removeSessionAudioResources(sessionId);
        });
      });

      ua.on('registered', () => {
        setUaStatus('registered');
        setIsRegistered(true);
        /* The identity the switch stored for this tab's registration: what a
           campaign join sends so only this tab is rung. */
        setSipContact(String(ua?.contact?.uri?.toString?.() || ''));
        setLastError(null);
      });

      ua.on('unregistered', () => {
        setUaStatus('unregistered');
        setIsRegistered(false);
        setSipContact('');
      });

      ua.on('registrationFailed', (event: any) => {
        setUaStatus('registrationFailed');
        setIsRegistered(false);
        setLastError(event?.cause || 'Registration failed');
      });

      ua.on(
        'newRTCSession',
        ({
          originator,
          session,
          request,
        }: {
          originator: 'local' | 'remote';
          session: any;
          request: any;
        }) => {
          /* The session is over and the softphone is only seeing out the call
             it had: a call that rings in now - the unregister has not reached
             the switch yet, or the connection came back and registered again -
             is refused, not shown. */
          if (originator === 'remote' && sessionIsOverHere()) {
            try {
              session?.terminate?.({ status_code: 480 });
            } catch {
              /* It was already gone. */
            }
            return;
          }

          const sessionId =
            request?.call_id || session?._request?.call_id || session?.id || `${Date.now()}`;

          const remoteMetaData = parseRemoteMetaDataHeader(request);

          const identityRemoteNumber =
            session?.remote_identity?._uri?._user ||
            session?.remote_identity?.uri?.user ||
            session?._remote_identity?._uri?._user ||
            '';
          const identityRemoteName =
            session?.remote_identity?._display_name ||
            session?.remote_identity?.display_name ||
            session?._remote_identity?._display_name ||
            'Unknown';

          const remoteNumber =
            originator === 'remote'
              ? remoteMetaData.extension || identityRemoteNumber
              : identityRemoteNumber;
          const remoteName =
            originator === 'remote'
              ? remoteMetaData.username || identityRemoteName
              : identityRemoteName;

          const sessionDirection: SessionDirection =
            originator === 'local' ? 'outgoing' : 'incoming';

          const currentSpeakFirstTransfer = speakFirstTransferRef.current;
          if (
            originator === 'local' &&
            sessionDirection === 'outgoing' &&
            currentSpeakFirstTransfer &&
            !currentSpeakFirstTransfer.consultSessionId
          ) {
            const speakFirstTargetVariants = new Set(
              getDialTargetVariants(currentSpeakFirstTransfer.target, homeCountryRef.current),
            );
            const outgoingSessionTargetVariants = new Set([
              ...getDialTargetVariants(remoteNumber, homeCountryRef.current),
              ...getDialTargetVariants(remoteMetaData.extension || '', homeCountryRef.current),
            ]);
            const isLikelyConsultSession = Array.from(outgoingSessionTargetVariants).some(
              (outgoingSessionTargetVariant) =>
                speakFirstTargetVariants.has(outgoingSessionTargetVariant),
            );

            if (isLikelyConsultSession) {
              speakFirstTransferRef.current = {
                ...currentSpeakFirstTransfer,
                consultSessionId: sessionId,
              };
            }
          }

          if (originator === 'remote') {
            setIsDialpadOpen(true);
            /* A call a campaign delivers to an agent who has joined it opens
               the campaign's full-page call screen, as a Preview call does,
               whatever page they are on. It used to arrive in the micro bar
               like any other incoming call and stay in the floating dialer
               once auto-answered (13 Oct 2026, Progressive). */
            const inviteHeaders = extractSessionHeaders(request);
            const inviteSaysCampaign =
              saysCampaign(inviteHeaders) ||
              Boolean(getHeaderValueFromHeaders(inviteHeaders, 'x-campaignuuid'));
            /* A customer calling INTO the joined Inbound campaign counts too,
               by the campaign the switch names (X-CampaignInbound), lead or
               not: it rings in the campaign dialer, and the global overlay
               takes the agent to the campaign screen (owner, 21 Oct 2026).
               A lead's call in a tab that lost its join, or while the agent
               is already talking on another call, stays a pop-up off the
               campaign screen; answering it opens the campaign screen
               (use-open-campaign-screen). */
            const joinedId = String(joinedCampaignIdRef.current || '').trim();
            const inviteInbound = inboundCampaignCallOf(inviteHeaders);
            const isJoinedCampaignLeg =
              Boolean(joinedId) &&
              (inviteSaysCampaign || (inviteInbound.inbound && inviteInbound.campaignId === joinedId));
            const priorActiveId = activeSessionIdRef.current;
            const otherCallLive =
              !!priorActiveId &&
              priorActiveId !== sessionId &&
              !!sessionRef.current[priorActiveId] &&
              ['accepted', 'confirmed'].includes(
                String(sessionsStateRef.current[priorActiveId]?.status || '').toLowerCase(),
              );
            setModalSize(
              isJoinedCampaignLeg &&
                !holdsRingingPopup({
                  call: inviteInbound,
                  pathname: window.location.pathname,
                  joinedCampaignId: joinedId,
                  otherCallLive,
                })
                ? 'maxi'
                : 'micro',
            );
            playIncomingRingtone(sessionId);
          }

          sessionRef.current[sessionId] = session;
          speakerStateRef.current[sessionId] = true;
          /* A new incoming call must always surface unless the agent is
             genuinely mid-conversation on another call. The old check only
             asked "is some session tracked as active" - a ringing-but-
             unanswered session (this device's own earlier incoming leg that
             hasn't resolved yet, a stale reference, anything short of a real
             connected call) counted as "active" and silently blocked the new
             call from ever becoming visible: it rang (ringtone plays
             unconditionally above) but the UI kept showing whatever was
             already active, on that one device, while every other device
             with no such leftover state correctly showed it. */
          const currentActiveSessionId = activeSessionIdRef.current;
          const currentActiveSessionStatus = currentActiveSessionId
            ? String(sessionsStateRef.current[currentActiveSessionId]?.status || '').toLowerCase()
            : '';
          const isActiveSessionTrulyConnected =
            !!currentActiveSessionId &&
            !!sessionRef.current[currentActiveSessionId] &&
            ['accepted', 'confirmed'].includes(currentActiveSessionStatus);
          const shouldSetAsActive = originator === 'local' || !isActiveSessionTrulyConnected;
          if (shouldSetAsActive) {
            setActiveSessionId(sessionId);
          }

          const sessionHeaders = extractSessionHeaders(request);
          const sessionExtraHeaders = extractSessionExtraHeaders(
            request,
            originator === 'local' ? [sessionMetaDataHeader] : [],
          );
          /* Same two names for one id: X-Queue on the caller's leg,
             X-ForwardValue on the agent's. Without this the agent's session
             got no queueMetaData, so dispositions, call script and the
             queue's wrap-up time never loaded. */
          const queueIdFromHeader = queueIdFromHeaders((name) =>
            getHeaderValueFromHeaders(sessionHeaders, name),
          );
          const queueMetaData = queueIdFromHeader
            ? {
                id: queueIdFromHeader,
                response: null,
              }
            : null;
          /* `X-CampaignUuid` when the switch names the campaign (a preview call
             this browser placed). A PROGRESSIVE or PREDICTIVE leg arrives with
             `X-ForwardType: CAMPAIGN` and no id at all, which used to leave the
             session with no campaign and no queue - and therefore no outcome
             chips, no wrap-up panel and no lead to write a note against. */
          const campaignAttribution = attributeCampaignCall({
            headers: sessionHeaders,
            campaignIdFromHeader: getHeaderValueFromHeaders(sessionHeaders, 'x-campaignuuid'),
            joinedCampaignId: joinedCampaignIdRef.current,
            joinedCampaignDialMethod: joinedCampaignDialMethodRef.current,
            isServerDialed,
          });
          const campaignIdFromHeader = campaignAttribution.campaignId;
          const attributionLine = attributionNote(
            campaignAttribution,
            getHeaderValueFromHeaders(sessionHeaders, 'x-forwardvalue'),
          );
          if (attributionLine) console.log(attributionLine);
          const campaignMetaData = campaignIdFromHeader
            ? {
                id: campaignIdFromHeader,
                response: null,
              }
            : null;

          setSessions((prev) => ({
            ...prev,
            [sessionId]: {
              id: sessionId,
              direction: sessionDirection,
              status: sessionDirection === 'incoming' ? 'incoming' : 'calling',
              isOnHold: false,
              isMuted: false,
              isSpeakerOn: true,
              isRecording: false,
              hasAnswered: false,
              username: originator === 'remote' ? remoteMetaData.username : undefined,
              email: originator === 'remote' ? remoteMetaData.email : undefined,
              extension: originator === 'remote' ? remoteMetaData.extension : undefined,
              remoteName,
              remoteNumber,
              startedAt: Date.now(),
              headers: sessionHeaders,
              extraHeaders: sessionExtraHeaders,
              queueMetaData,
              campaignMetaData,
              liveCallData: null,
              transcriptionHasStarted: 'stop',
              transcriptionMessages: [],
            },
          }));

          if (queueIdFromHeader) {
            void fetchQueueMetaDataById(queueIdFromHeader, sessionId);
          }
          if (campaignIdFromHeader) {
            void fetchCampaignMetaDataById(campaignIdFromHeader, sessionId);
          }

          registerSessionAudio(sessionId, session);
          registerSessionListeners(sessionId, session, sessionDirection);
        },
      );
    },
    [
      fetchCampaignMetaDataById,
      fetchQueueMetaDataById,
      playIncomingRingtone,
      registerSessionAudio,
      registerSessionListeners,
      removeSessionAudioResources,
      sessionMetaDataHeader,
      stopIncomingRingtone,
    ],
  );

  const disconnectSip = useCallback(() => {
    const ua = uaRef.current;
    if (ua) {
      try {
        ua.stop();
      } catch (error: any) {
        setLastError(error?.message || 'Error while stopping JsSIP UA');
      }
    }

    Object.keys(sessionRef.current).forEach((sessionId) => {
      removeSessionAudioResources(sessionId);
    });
    stopIncomingRingtone();

    uaRef.current = null;
    sessionRef.current = {};
    queueMetaDataCacheRef.current = {};
    queueMetaDataRequestRef.current = {};
    campaignMetaDataCacheRef.current = {};
    campaignMetaDataRequestRef.current = {};
    sessionContactInfoCacheRef.current = {};
    sessionContactInfoRequestRef.current = {};
    speakFirstTransferRef.current = null;
    setActiveSpeakFirstTarget(null);
    credentialKeyRef.current = null;
    setSessions({});
    setActiveSessionId(null);
    setUaStatus('stopped');
    setIsRegistered(false);
  }, [removeSessionAudioResources, stopIncomingRingtone]);

  const connectSip = useCallback(() => {
    if (!sipCredentials) {
      setLastError('Missing sip_credentials. Unable to initialize JsSIP UA.');
      return;
    }

    if (isStartingRef.current) return;

    const credentialKey = `${sipCredentials.wss_url}|${sipCredentials.domain}|${sipCredentials.extension}`;

    if (uaRef.current && credentialKeyRef.current !== credentialKey) {
      disconnectSip();
    }

    if (uaRef.current) {
      const alreadyConnected = uaRef.current?.isConnected?.() || uaRef.current?.isRegistered?.();

      if (alreadyConnected) return;

      try {
        isStartingRef.current = true;
        uaRef.current.start();
      } catch (error: any) {
        setUaStatus('disconnected');
        setIsRegistered(false);
        setLastError(error?.message || 'Failed to restart JsSIP');
      } finally {
        isStartingRef.current = false;
      }
      return;
    }

    try {
      isStartingRef.current = true;

      const wssUrl = `${sipCredentials.wss_url || ''}`.trim();
      if (!wssUrl) {
        setLastError('Invalid WSS URL in sip_credentials');
        return;
      }

      const domain = `${sipCredentials.domain || ''}`.trim();
      const extension = `${sipCredentials.extension || ''}`.trim();
      const password = `${sipCredentials.password || ''}`.trim();
      if (!domain || !extension || !password) {
        setLastError('Incomplete SIP credentials (domain/extension/password)');
        return;
      }

      JsSIP.debug.disable();
      const socket = new JsSIP.WebSocketInterface(wssUrl);
      socket.via_transport = 'tcp';
      const ua = new JsSIP.UA({
        sockets: [socket],
        uri: `sip:${extension}_web@${domain}`,
        password,
        session_timers: false,
        registrar_server: `sip:${domain}`,
        /* A departed/frozen tab should stop being a possible inbound target
           quickly. The focused owner refreshes this binding continuously. */
        register_expires: 60,
        /* One stable browser-phone identity (see tabContactUri): a campaign
           join names it so the queue rings whichever tab currently owns it. */
        contact_uri: tabContactUri(),
        /* Puts the caller's name in the SIP From header, so an internal call
           arrives as `"Umar Ansari" <sip:1010_web@...>` rather than the bare
           extension. The name was already being sent, but only in the custom
           remoteMetaData header — and a proxy that strips unknown headers left
           the other side reading "Unknown". From is standard and survives. */
        display_name: outboundDisplayName,
      });

      uaRef.current = ua;
      credentialKeyRef.current = credentialKey;
      registerUaListeners(ua);
      ua.start();
    } catch (error: any) {
      setUaStatus('disconnected');
      setIsRegistered(false);
      setLastError(error?.message || 'Failed to initialize JsSIP');
    } finally {
      isStartingRef.current = false;
    }
  }, [disconnectSip, outboundDisplayName, registerUaListeners, sipCredentials]);

  useEffect(() => {
    if (!sipCredentials) {
      setIsSipTabOwner(false);
      return;
    }

    const tabId = sipOwnerTabId();
    const ownerKey = `${SIP_TAB_OWNER_KEY_PREFIX}:${sipCredentials.domain}:${sipCredentials.extension}`;
    const campaignReserved = Boolean(
      joinedCampaignId && isServerDialed(activeCampaign?.dialMethod),
    );

    const readOwner = (): SipTabOwner | null => {
      try {
        const parsed = JSON.parse(window.localStorage.getItem(ownerKey) || 'null');
        if (
          !parsed ||
          typeof parsed.tabId !== 'string' ||
          !Number.isFinite(Number(parsed.expiresAt))
        ) {
          return null;
        }
        return {
          tabId: parsed.tabId,
          expiresAt: Number(parsed.expiresAt),
          busy: Boolean(parsed.busy),
          campaign: Boolean(parsed.campaign),
        };
      } catch {
        return null;
      }
    };

    const writeOwnership = () => {
      /* Not once the session is over, and not with no session at all. This
         runs on a two-second heartbeat, and it wrote
         `mcm_sip_owner_v1:<domain>:<extension>` - the person's extension, by
         name - back into storage within two seconds of sign-out or a session
         end having emptied it. */
      if (sessionIsOverHere() || !localStorage.getItem(SESSION_NAME)) return;
      const owner: SipTabOwner = {
        tabId,
        expiresAt: Date.now() + SIP_TAB_OWNER_TTL_MS,
        busy: hasLiveSessionRef.current,
        campaign: campaignReserved,
      };
      window.localStorage.setItem(ownerKey, JSON.stringify(owner));
    };

    const claimOwnership = () => {
      try {
        const current = readOwner();
        const foreignOwnerIsProtected = Boolean(
          current &&
            current.tabId !== tabId &&
            current.expiresAt > Date.now() &&
            (current.busy || current.campaign),
        );
        if (foreignOwnerIsProtected) {
          setIsSipTabOwner(false);
          return;
        }

        writeOwnership();
        const won = readOwner()?.tabId === tabId;
        setIsSipTabOwner(won);
      } catch {
        /* localStorage can be unavailable in a locked-down browser. Falling
           back to the historical single-tab behaviour keeps the phone usable. */
        setIsSipTabOwner(true);
      }
    };

    const syncOwnership = () => {
      try {
        const current = readOwner();
        if (!current || current.expiresAt <= Date.now()) {
          claimOwnership();
          return;
        }
        setIsSipTabOwner(current.tabId === tabId);
      } catch {
        setIsSipTabOwner(true);
      }
    };

    const handleFocus = () => claimOwnership();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') claimOwnership();
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === ownerKey) syncOwnership();
    };
    const releaseOwnership = () => {
      try {
        if (readOwner()?.tabId === tabId) window.localStorage.removeItem(ownerKey);
      } catch {
        // Nothing to release when storage is unavailable.
      }
    };

    /* A visible tab should receive the next inbound call. If every Unified tab
       is hidden, the existing owner keeps its registration so calls still ring. */
    if (document.visibilityState === 'visible') claimOwnership();
    else syncOwnership();

    const heartbeat = window.setInterval(() => {
      const current = readOwner();
      if (current?.tabId === tabId) {
        try {
          writeOwnership();
          setIsSipTabOwner(true);
        } catch {
          setIsSipTabOwner(true);
        }
      } else if (!current || current.expiresAt <= Date.now()) {
        claimOwnership();
      }
    }, SIP_TAB_OWNER_HEARTBEAT_MS);

    window.addEventListener('focus', handleFocus);
    window.addEventListener('storage', handleStorage);
    window.addEventListener('pagehide', releaseOwnership);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('pagehide', releaseOwnership);
      document.removeEventListener('visibilitychange', handleVisibility);
      releaseOwnership();
    };
  }, [activeCampaign?.dialMethod, joinedCampaignId, sipCredentials]);

  const registerUa = useCallback(() => {
    try {
      const ua = uaRef.current;
      if (!ua) return;
      if (ua?.isRegistered?.() || isRegistered) return;
      if (!(ua?.isConnected?.() || uaStatus === 'connected')) return;
      ua.register();
    } catch (error: any) {
      setLastError(error?.message || 'Unable to register UA');
    }
  }, [isRegistered, uaStatus]);

  const unregisterUa = useCallback(() => {
    try {
      /* Own contact only. `all: true` sends `Contact: *`, which removes EVERY
         registration of the login: with one row per tab on the switch, one
         tab signing out would unregister the person's other tabs. */
      uaRef.current?.unregister();
    } catch (error: any) {
      setLastError(error?.message || 'Unable to unregister UA');
    }
  }, []);

  const makeCall = useCallback(
    (target: string, makeCallOptions?: DialpadMakeCallOptions) => {
      /* No new call once the session is over, whatever is still connected. */
      if (sessionIsOverHere()) return false;

      const normalizedTarget = normalizeOutgoingDialTarget(target, homeCountryRef.current);
      if (!normalizedTarget) return false;

      if (makeCallOptions?.forceRefreshContactInfo) {
        invalidateSessionContactInfoCache(normalizedTarget);
        invalidateSessionContactInfoCache(target);
      }

      const normalizedUserExtension = normalizeSelfCallTarget(
        outboundUserName || sipCredentials?.extension,
      );
      const normalizedDialTarget = normalizeSelfCallTarget(target);
      if (
        normalizedUserExtension &&
        normalizedDialTarget &&
        normalizedUserExtension === normalizedDialTarget
      ) {
        setLastError(SELF_CALL_ERROR_MESSAGE);
        handleAlert({ text: SELF_CALL_ERROR_MESSAGE, type: 'error' });
        return false;
      }

      const targetVariants = new Set(
        getDialTargetVariants(normalizedTarget, homeCountryRef.current),
      );
      const hasMatchingLiveSession = Object.values(sessionsStateRef.current)
        .filter((session) => isLiveSessionStatus(session.status))
        .some((session) => {
          const sessionTargetVariants = new Set([
            ...getDialTargetVariants(session.remoteNumber, homeCountryRef.current),
            ...getDialTargetVariants(session.extension || '', homeCountryRef.current),
          ]);

          return Array.from(sessionTargetVariants).some((variant) => targetVariants.has(variant));
        });

      if (hasMatchingLiveSession) {
        setLastError(DUPLICATE_CALL_ERROR_MESSAGE);
        handleAlert({ text: DUPLICATE_CALL_ERROR_MESSAGE, type: 'error' });
        return false;
      }

      const ua = uaRef.current;
      if (!ua || !sipCredentials) {
        setLastError('UA is not connected. Call connectSip() first.');
        return false;
      }

      if (!isRegistered) {
        setLastError('UA is not registered yet. Please wait for SIP registration.');
        return false;
      }

      const pcConfig = buildWebRtcPeerConfiguration(sipCredentials);
      const audioPreferences = readWebRtcAudioDevicePreferences();
      const campaignAutomaticRecordingEnabled = Boolean(
        activeCampaign?.settings?.recording?.automatic?.enabled,
      );
      const hasCampaignUuidHeader = (makeCallOptions?.extraHeaders ?? []).some((header) =>
        String(header || '')
          .trim()
          .toLowerCase()
          .startsWith('x-campaignuuid:'),
      );
      const normalizedActiveCampaignDialMethod = String(
        activeCampaign?.dialMethod || activeCampaign?.campaignType || '',
      )
        .trim()
        .toUpperCase();
      const campaignHoldMusicValue = String(
        activeCampaign?.settings?.media?.hold?.value || '',
      ).trim();
      const campaignHoldMusicEnabled =
        activeCampaign?.settings?.media?.hold?.enabled === true ||
        String(activeCampaign?.settings?.media?.hold?.enabled || '')
          .trim()
          .toLowerCase() === 'true';
      const isPreviewOrProgressiveCampaign =
        normalizedActiveCampaignDialMethod === 'PREVIEW' ||
        normalizedActiveCampaignDialMethod === 'PROGRESSIVE';
      const isCampaignCallRequest = Boolean(
        activeCampaign && campaignAutomaticRecordingEnabled && hasCampaignUuidHeader,
      );
      const mergedExtraHeaders = Array.from(
        new Set(
          [sessionMetaDataHeader, ...(makeCallOptions?.extraHeaders ?? [])]
            .map((header) => header?.trim())
            .filter((header): header is string => Boolean(header)),
        ),
      );
      if (
        isCampaignCallRequest &&
        !mergedExtraHeaders.some((header) =>
          String(header || '')
            .trim()
            .toLowerCase()
            .startsWith('x-record:'),
        )
      ) {
        mergedExtraHeaders.push(`X-Record: ${String(campaignAutomaticRecordingEnabled)}`);
      }
      if (
        activeCampaign &&
        hasCampaignUuidHeader &&
        isPreviewOrProgressiveCampaign &&
        campaignHoldMusicEnabled &&
        campaignHoldMusicValue &&
        !mergedExtraHeaders.some((header) =>
          String(header || '')
            .trim()
            .toLowerCase()
            .startsWith('x-holdmusic:'),
        )
      ) {
        mergedExtraHeaders.push(`X-HoldMusic: ${campaignHoldMusicValue}`);
      }

      const options: any = {
        mediaConstraints: {
          audio: microphoneConstraint(audioPreferences.inputId),
          video: false,
        },
        RTCConstraints: {
          optional: [{ DtlsSrtpKeyAgreement: 'false' }],
        },
        rtcOfferConstraints: {
          offerToReceiveAudio: 1,
          offerToReceiveVideo: 0,
        },
        extraHeaders: mergedExtraHeaders,
        fromDisplayName: outboundDisplayName,
      };

      if (outboundUserName) {
        options.fromUserName = outboundUserName;
      }

      if (pcConfig) {
        options.pcConfig = pcConfig;
      }

      try {
        setIsDialpadOpen(true);
        if (makeCallOptions?.size) {
          setModalSize(makeCallOptions.size);
        } else {
          setModalSize((prev) => (prev === 'maxi' ? 'maxi' : 'mini'));
        }

        const currentActiveId = activeSessionIdRef.current;
        if (currentActiveId) {
          const currentActiveSession = sessionRef.current[currentActiveId];
          const canHoldCurrent = Boolean(currentActiveSession?.isEstablished?.());
          const currentIsOnHold = Boolean(currentActiveSession?.isOnHold?.()?.local);

          if (canHoldCurrent && !currentIsOnHold) {
            currentActiveSession.hold();
            patchSession(currentActiveId, { isOnHold: true });
          }
        }

        ua.call(normalizedTarget, options);
        return true;
      } catch (error: any) {
        setLastError(error?.message || 'Call failed to start');
        return false;
      }
    },
    [
      activeCampaign,
      invalidateSessionContactInfoCache,
      isRegistered,
      outboundDisplayName,
      outboundUserName,
      patchSession,
      sessionMetaDataHeader,
      sipCredentials,
    ],
  );

  const answerCall = useCallback(
    (sessionId: string) => {
      const session = sessionRef.current[sessionId];
      if (!session) return;
      /* One answer per leg. A second press (Accept in the pop-up and on the
         card, or the offer's countdown firing again) used to call JsSIP's
         answer() on a leg that was no longer waiting, and it throws. */
      if (answeredSessionIdsRef.current.has(sessionId)) return;
      answeredSessionIdsRef.current.add(sessionId);
      patchSession(sessionId, { hasAnswered: true });
      stopIncomingRingtone(sessionId);
      switchActiveSession(sessionId);
      ensureSessionAudioElement(sessionId);
      bindPeerConnectionAudio(sessionId, session?.connection);

      /* Answering built its peer connection with NO configuration, so the
         browser gathered only host candidates - its own LAN address, e.g.
         192.168.x.x. The switch then had nothing it could reach:

           Save audio Candidate ... type: host addr: 192.168.12.210:61905
           Look for Relay Candidates as last resort
           ... no suitable candidates found.
           Hangup ... [INCOMPATIBLE_DESTINATION]

         which is cause 88. The caller's leg survives that, falls through
         `continue_on_fail` to the after-ring rule and hears voicemail, while
         the person who just pressed Answer sees the call end. It rang, they
         answered, and both ends got the wrong thing - and every
         extension-to-extension call between two browsers did this.

         Outgoing calls never showed it because makeCall has always passed
         `pcConfig`. The answer needs the same STUN/TURN configuration, and
         the same audio-only constraints: JsSIP defaults `answer` to
         {audio: true, video: true}, which would ask for the camera. */
      const audioPreferences = readWebRtcAudioDevicePreferences();
      const answerOptions: any = {
        mediaConstraints: {
          audio: microphoneConstraint(audioPreferences.inputId),
          video: false,
        },
        rtcAnswerConstraints: { offerToReceiveAudio: 1, offerToReceiveVideo: 0 },
      };
      if (sipCredentials) {
        const pcConfig = buildWebRtcPeerConfiguration(sipCredentials);
        if (pcConfig) answerOptions.pcConfig = pcConfig;
      }

      /* JsSIP throws when the leg stopped waiting in the meantime (the caller
         hung up, another device took it). That is a call that went away, not
         a page fault: say so and let its own ended event tidy up. A throw
         here reached React and replaced the page with "Error Occurred". */
      try {
        session.answer(answerOptions);
      } catch (error: any) {
        console.warn('[dialpad] answer refused', error?.name || '', error?.message || String(error));
        setLastError('This call could not be answered - it is no longer ringing');
      }
    },
    [
      bindPeerConnectionAudio,
      ensureSessionAudioElement,
      patchSession,
      sipCredentials,
      stopIncomingRingtone,
      switchActiveSession,
    ],
  );

  const showCallControlFailure = useCallback((message: string) => {
    setLastError(message);
    handleAlert({ text: message, type: 'error' });
  }, []);

  const endCall = useCallback(
    (sessionId: string) => {
      const session = sessionRef.current[sessionId];
      if (!session) {
        requestServerHangup(sessionId);
        showCallControlFailure('This call is no longer available');
        return;
      }

      try {
        const terminateResult = session.terminate();
        if (terminateResult === false) {
          showCallControlFailure('Unable to hang up this call');
          return;
        }
        stopIncomingRingtone(sessionId);
        setLastError(null);
      } catch (error: any) {
        showCallControlFailure(error?.message || 'Unable to hang up this call');
      } finally {
        // JsSIP teardown can leave the switch channel alive if the browser leg
        // disappears first. The authenticated server endpoint is idempotent.
        requestServerHangup(sessionId, session);
      }
    },
    [requestServerHangup, showCallControlFailure, stopIncomingRingtone],
  );

  const muteCall = useCallback(
    (sessionId: string) => {
      const session = sessionRef.current[sessionId];
      if (!session) {
        showCallControlFailure('This call is no longer available');
        return;
      }

      try {
        const muteResult = session.mute({ audio: true });
        if (muteResult === false) {
          showCallControlFailure('Unable to mute this call');
          return;
        }
        patchSession(sessionId, { isMuted: true });
        setLastError(null);
      } catch (error: any) {
        showCallControlFailure(error?.message || 'Unable to mute this call');
      }
    },
    [patchSession, showCallControlFailure],
  );

  const unmuteCall = useCallback(
    (sessionId: string) => {
      const session = sessionRef.current[sessionId];
      if (!session) {
        showCallControlFailure('This call is no longer available');
        return;
      }

      try {
        const unmuteResult = session.unmute({ audio: true });
        if (unmuteResult === false) {
          showCallControlFailure('Unable to unmute this call');
          return;
        }
        patchSession(sessionId, { isMuted: false });
        setLastError(null);
      } catch (error: any) {
        showCallControlFailure(error?.message || 'Unable to unmute this call');
      }
    },
    [patchSession, showCallControlFailure],
  );

  const holdCall = useCallback(
    (sessionId: string) => {
      const session = sessionRef.current[sessionId];
      if (!session) {
        showCallControlFailure('This call is no longer available');
        return;
      }

      try {
        const holdResult = session.hold();
        if (holdResult === false) {
          showCallControlFailure('Unable to hold this call');
          return;
        }
        patchSession(sessionId, { isOnHold: true });
        setLastError(null);
      } catch (error: any) {
        showCallControlFailure(error?.message || 'Unable to hold this call');
      }
    },
    [patchSession, showCallControlFailure],
  );

  const unholdCall = useCallback(
    (sessionId: string) => {
      const session = sessionRef.current[sessionId];
      if (!session) {
        showCallControlFailure('This call is no longer available');
        return;
      }

      try {
        const unholdResult = session.unhold();
        if (unholdResult === false) {
          showCallControlFailure('Unable to resume this call');
          return;
        }
        patchSession(sessionId, { isOnHold: false });
        setLastError(null);
      } catch (error: any) {
        showCallControlFailure(error?.message || 'Unable to resume this call');
      }
    },
    [patchSession, showCallControlFailure],
  );

  const cancelSpeakFirstTransfer = useCallback((): boolean => {
    const currentSpeakFirstTransfer = speakFirstTransferRef.current;
    if (!currentSpeakFirstTransfer) {
      showCallControlFailure('No speak first transfer is in progress');
      return false;
    }

    let consultSessionId = currentSpeakFirstTransfer.consultSessionId;
    let consultSession = consultSessionId ? sessionRef.current[consultSessionId] : null;

    if (!consultSession) {
      const targetVariants = new Set(getDialTargetVariants(currentSpeakFirstTransfer.target));
      const fallbackConsultEntry = Object.entries(sessionsStateRef.current).find(
        ([sessionId, sessionState]) => {
          if (
            sessionId === currentSpeakFirstTransfer.mainSessionId ||
            !isLiveSessionStatus(sessionState.status) ||
            !sessionRef.current[sessionId]
          ) {
            return false;
          }

          const sessionTargetVariants = [
            ...getDialTargetVariants(sessionState.remoteNumber),
            ...getDialTargetVariants(sessionState.extension || ''),
          ];
          return sessionTargetVariants.some((variant) => targetVariants.has(variant));
        },
      );
      consultSessionId = fallbackConsultEntry?.[0];
      consultSession = consultSessionId ? sessionRef.current[consultSessionId] : null;
    }

    const failures: string[] = [];
    if (!consultSessionId || !consultSession) {
      failures.push('Unable to find the consult call to cancel');
    } else {
      try {
        const terminateResult = consultSession.terminate();
        if (terminateResult === false) {
          failures.push('Unable to end the consult call');
        } else {
          stopIncomingRingtone(consultSessionId);
        }
      } catch (error: any) {
        failures.push(error?.message || 'Unable to end the consult call');
      } finally {
        requestServerHangup(consultSessionId, consultSession);
      }
    }

    const mainSessionId = currentSpeakFirstTransfer.mainSessionId;
    const mainSession = sessionRef.current[mainSessionId];
    const mainSessionState = sessionsStateRef.current[mainSessionId];
    if (!mainSession) {
      failures.push('Unable to restore the original call');
    } else {
      try {
        let didRestoreOriginal = true;
        const isOnLocalHold = Boolean(mainSession?.isOnHold?.()?.local);
        if (isOnLocalHold || mainSessionState?.isOnHold) {
          const unholdResult = mainSession.unhold();
          if (unholdResult === false) {
            failures.push('Unable to resume the original call');
            didRestoreOriginal = false;
          } else {
            patchSession(mainSessionId, { isOnHold: false });
          }
        }
        if (didRestoreOriginal) {
          setActiveSessionId(mainSessionId);
        }
      } catch (error: any) {
        failures.push(error?.message || 'Unable to resume the original call');
      }
    }

    // Always release the transfer lock so a failed cancellation cannot leave
    // the transfer UI permanently stuck on the old consult destination.
    speakFirstTransferRef.current = null;
    setActiveSpeakFirstTarget(null);

    if (failures.length > 0) {
      showCallControlFailure(failures[0]);
      return false;
    }

    setLastError(null);
    return true;
  }, [patchSession, requestServerHangup, showCallControlFailure, stopIncomingRingtone]);

  const toggleSpeakerCall = useCallback(
    (sessionId: string) => {
      const currentSpeakerState = speakerStateRef.current[sessionId] ?? true;
      const nextSpeakerState = !currentSpeakerState;
      speakerStateRef.current[sessionId] = nextSpeakerState;

      const audioElement = ensureSessionAudioElement(sessionId);
      if (audioElement) {
        audioElement.muted = !nextSpeakerState;
      }

      patchSession(sessionId, { isSpeakerOn: nextSpeakerState });
    },
    [ensureSessionAudioElement, patchSession],
  );

  const clearSession = useCallback(
    (sessionId: string) => {
      const targetSession = sessions[sessionId];
      if (!targetSession) return;

      if (isLiveSessionStatus(targetSession.status)) {
        setLastError('Only ended or failed sessions can be cleared.');
        return;
      }

      removeSessionAudioResources(sessionId);
      delete sessionRef.current[sessionId];
      delete speakerStateRef.current[sessionId];
      answeredSessionIdsRef.current.delete(sessionId);
      clearSpeakFirstTransferBySession(sessionId);

      setSessions((prev) => {
        if (!prev[sessionId]) return prev;
        const next = { ...prev };
        delete next[sessionId];
        return next;
      });

      if (activeSessionIdRef.current !== sessionId) return;

      const fallbackSession = Object.values(sessions)
        .filter((session) => session.id !== sessionId)
        .sort((left, right) => right.startedAt - left.startedAt)[0];

      setActiveSessionId(fallbackSession?.id ?? null);
    },
    [clearSpeakFirstTransferBySession, removeSessionAudioResources, sessions],
  );

  const clearAllSessions = useCallback(() => {
    Object.entries(sessionRef.current).forEach(([sessionId, session]) => {
      stopIncomingRingtone(sessionId);
      try {
        session.terminate();
      } catch {
        // Ignore termination errors while force-clearing sessions.
      }
      removeSessionAudioResources(sessionId);
      delete speakerStateRef.current[sessionId];
      answeredSessionIdsRef.current.delete(sessionId);
    });

    sessionRef.current = {};
    answeredSessionIdsRef.current.clear();
    sessionContactInfoCacheRef.current = {};
    sessionContactInfoRequestRef.current = {};
    speakFirstTransferRef.current = null;
    setActiveSpeakFirstTarget(null);
    setSessions({});
    setActiveSessionId(null);
  }, [removeSessionAudioResources, stopIncomingRingtone]);

  const handleTransfer = useCallback(
    (type: DialpadTransferType, number: string) => {
      const failTransfer = (message: string) => {
        setLastError(message);
        handleAlert({ text: message, type: 'error' });
        return false;
      };
      const normalizedNumber = normalizeDialTarget(number);
      if (!normalizedNumber) {
        return failTransfer('Enter a transfer destination');
      }

      const liveSessionEntries = Object.entries(sessions).filter(([, session]) =>
        isLiveSessionStatus(session.status),
      );

      const matchingLiveSessionEntries = liveSessionEntries.filter(([, session]) => {
        const normalizedRemoteNumber = normalizeDialTarget(session.remoteNumber);
        const normalizedExtension = normalizeDialTarget(session.extension || '');
        return (
          normalizedRemoteNumber === normalizedNumber || normalizedExtension === normalizedNumber
        );
      });

      const buildReferTarget = (target: string) =>
        sipCredentials?.domain && !target.toLowerCase().startsWith('sip:')
          ? `sip:${target}@${sipCredentials.domain}`
          : target;

      if (type === 'speak_first') {
        if (matchingLiveSessionEntries.length > 0) {
          return failTransfer('Session is already running');
        }

        const activeSessionId = activeSessionIdRef.current;
        const activeSession = activeSessionId ? sessionRef.current[activeSessionId] : null;

        const establishedSessionEntries = Object.entries(sessionRef.current).filter(([, session]) =>
          session?.isEstablished?.(),
        );

        const sourceSessionEntry =
          activeSessionId && activeSession?.isEstablished?.()
            ? ([activeSessionId, activeSession] as const)
            : (establishedSessionEntries[0] as [string, any] | undefined);

        if (!sourceSessionEntry) {
          return failTransfer('No active call available for speak first transfer');
        }

        const [sourceSessionId, sourceSession] = sourceSessionEntry;
        let heldForConsult = false;

        try {
          const isOnLocalHold = Boolean(sourceSession?.isOnHold?.()?.local);
          if (!isOnLocalHold) {
            const holdResult = sourceSession.hold?.();
            if (holdResult === false) {
              return failTransfer('Unable to hold active call for speak first transfer');
            }
            heldForConsult = true;
            patchSession(sourceSessionId, { isOnHold: true });
          }

          speakFirstTransferRef.current = {
            mainSessionId: sourceSessionId,
            target: normalizedNumber,
            startedAt: Date.now(),
          };
          setActiveSpeakFirstTarget(normalizedNumber);
          setLastError(null);
          const didStartConsultCall = makeCall(normalizedNumber);
          if (!didStartConsultCall) {
            speakFirstTransferRef.current = null;
            setActiveSpeakFirstTarget(null);
            if (heldForConsult) {
              try {
                sourceSession.unhold?.();
                patchSession(sourceSessionId, { isOnHold: false });
              } catch {
                // The visible error still explains the failed consult start.
              }
            }
            return failTransfer('Could not start the consult call');
          }
          return true;
        } catch (error: any) {
          speakFirstTransferRef.current = null;
          setActiveSpeakFirstTarget(null);
          if (heldForConsult) {
            try {
              sourceSession.unhold?.();
              patchSession(sourceSessionId, { isOnHold: false });
            } catch {
              // Keep the transfer error as the visible failure reason.
            }
          }
          return failTransfer(error?.message || 'Unable to start speak first transfer');
        }
      }

      if (type === 'transfer_now') {
        const currentSpeakFirstTransfer = speakFirstTransferRef.current;
        const isMatchingSpeakFirstTarget =
          currentSpeakFirstTransfer &&
          normalizeDialTarget(currentSpeakFirstTransfer.target) === normalizedNumber;

        if (isMatchingSpeakFirstTarget) {
          const mainSession = sessionRef.current[currentSpeakFirstTransfer.mainSessionId];
          let consultSessionId = currentSpeakFirstTransfer.consultSessionId;

          if (!consultSessionId) {
            consultSessionId =
              matchingLiveSessionEntries
                .map(([sessionId]) => sessionId)
                .find(
                  (sessionId) =>
                    sessionId !== currentSpeakFirstTransfer.mainSessionId &&
                    Boolean(sessionRef.current[sessionId]?.isEstablished?.()),
                ) || undefined;

            if (consultSessionId) {
              speakFirstTransferRef.current = {
                ...currentSpeakFirstTransfer,
                consultSessionId,
              };
            }
          }

          const consultSession = consultSessionId ? sessionRef.current[consultSessionId] : null;

          if (!mainSession?.refer || !consultSession?.isEstablished?.()) {
            return failTransfer('No consult call available for attended transfer');
          }

          const consultTarget =
            consultSession?.remote_identity?.uri ||
            consultSession?.remote_identity?._uri ||
            consultSession?._remote_identity?.uri ||
            consultSession?._remote_identity?._uri ||
            buildReferTarget(normalizedNumber);

          try {
            mainSession.refer(consultTarget, {
              replaces: consultSession,
              eventHandlers: {
                trying: () => {
                  setLastError(null);
                  console.log('[DialpadTransfer] trying', { type, target: normalizedNumber });
                },
                progress: () => {
                  console.log('[DialpadTransfer] progress', { type, target: normalizedNumber });
                },
                accepted: () => {
                  speakFirstTransferRef.current = null;
                  setActiveSpeakFirstTarget(null);
                  setLastError(null);
                  console.log('[DialpadTransfer] accepted', { type, target: normalizedNumber });
                },
                failed: (event: any) => {
                  failTransfer(event?.cause || 'Attended transfer failed');
                },
                requestSucceeded: () => {
                  speakFirstTransferRef.current = null;
                  setActiveSpeakFirstTarget(null);
                  setLastError(null);
                  console.log('[DialpadTransfer] requestSucceeded', {
                    type,
                    target: normalizedNumber,
                  });
                },
                requestFailed: (event: any) => {
                  failTransfer(event?.cause || 'Attended transfer request failed');
                },
              },
            });
            return true;
          } catch (error: any) {
            return failTransfer(error?.message || 'Unable to complete attended transfer');
          }
        }

        if (matchingLiveSessionEntries.length > 0) {
          return failTransfer('Session is already running');
        }

        const activeTransferSessionCandidate = activeSessionIdRef.current
          ? sessionRef.current[activeSessionIdRef.current]
          : null;
        const activeTransferSession = activeTransferSessionCandidate?.isEstablished?.()
          ? activeTransferSessionCandidate
          : null;
        const fallbackTransferSession =
          Object.values(sessionRef.current).find((session: any) => session?.isEstablished?.()) ||
          null;
        const transferSession = activeTransferSession || fallbackTransferSession;

        if (!transferSession?.refer) {
          return failTransfer('No active call available for transfer');
        }

        const referTarget = buildReferTarget(normalizedNumber);

        try {
          transferSession.refer(referTarget, {
            eventHandlers: {
              trying: () => {
                setLastError(null);
                console.log('[DialpadTransfer] trying', { type, target: referTarget });
              },
              progress: () => {
                console.log('[DialpadTransfer] progress', { type, target: referTarget });
              },
              accepted: () => {
                console.log('[DialpadTransfer] accepted', { type, target: referTarget });
              },
              failed: (event: any) => {
                failTransfer(event?.cause || 'Transfer failed');
              },
              requestSucceeded: () => {
                setLastError(null);
                console.log('[DialpadTransfer] requestSucceeded', { type, target: referTarget });
              },
              requestFailed: (event: any) => {
                failTransfer(event?.cause || 'Transfer request failed');
              },
            },
          });
          return true;
        } catch (error: any) {
          return failTransfer(error?.message || 'Unable to transfer call');
        }
      }

      console.log('[DialpadTransfer]', { type, number: normalizedNumber });
      return failTransfer('This transfer type is not available');
    },
    [makeCall, patchSession, sessions, sipCredentials?.domain],
  );

  const handleTranscription = useCallback(
    (
      session: DialpadSession | null,
      transcriptionType: DialpadTranscriptionStatus,
      transcriptMessage?: Partial<DialpadTranscriptMessage> | null,
    ) => {
      if (!session?.id) return;

      setSessions((prev) => {
        const existingSession = prev[session.id];
        if (!existingSession) return prev;

        const nextTranscriptionMessages = [...(existingSession.transcriptionMessages || [])];

        if (transcriptMessage) {
          const incomingId = transcriptMessage?.id;
          const mappedAtTimestamp = new Date().toISOString();
          const normalizedMessage: DialpadTranscriptMessage = {
            id: incomingId ?? `${Date.now()}`,
            speaker: transcriptMessage?.speaker,
            speakerIndex: transcriptMessage?.speakerIndex ?? null,
            speakerDetails: transcriptMessage?.speakerDetails,
            msg: transcriptMessage?.msg || '',
            sipCallId: transcriptMessage?.sipCallId,
            requestId: transcriptMessage?.requestId,
            // Always use local mapped time instead of provider start_time.
            start_time: mappedAtTimestamp,
            answered_time: transcriptMessage?.answered_time,
            mode: transcriptMessage?.mode,
            language: transcriptMessage?.language,
          };

          const existingMessageIndex = nextTranscriptionMessages.findIndex(
            (message) => String(message.id) === String(normalizedMessage.id),
          );

          if (existingMessageIndex >= 0) {
            const existingMessage = nextTranscriptionMessages[existingMessageIndex];
            nextTranscriptionMessages[existingMessageIndex] = {
              ...existingMessage,
              ...normalizedMessage,
              // Preserve initial mapped timestamp for message updates with same id.
              start_time: existingMessage?.start_time || mappedAtTimestamp,
            };
          } else {
            nextTranscriptionMessages.push(normalizedMessage);
          }
        }

        return {
          ...prev,
          [session.id]: {
            ...existingSession,
            transcriptionHasStarted: transcriptionType,
            transcriptionMessages: nextTranscriptionMessages,
          },
        };
      });
    },
    [],
  );

  const getMatchedLiveCallBySession = useCallback(
    (liveCallsArray: any[], session: DialpadSession | null) => {
      if (!session) return null;
      if (!Array.isArray(liveCallsArray)) return session.liveCallData || null;

      const sessionSipCallId =
        session.direction === 'incoming'
          ? getSessionHeaderValue(session, 'x-cid')
          : getSessionHeaderValue(session, 'call-id');

      if (!sessionSipCallId) return session.liveCallData || null;

      const normalizedSessionSipCallId = sessionSipCallId.toLowerCase();
      const matchedLiveCall =
        liveCallsArray.find((liveCall) => {
          const isQueueCall = String(liveCall?.call_type || '').toLowerCase() === 'queue';
          const liveCallSipCallId = String(
            isQueueCall ? liveCall?.call_uuid : liveCall?.sip_call_id,
          ).trim();
          if (!liveCallSipCallId) return false;
          return (
            liveCallSipCallId === sessionSipCallId ||
            liveCallSipCallId.toLowerCase() === normalizedSessionSipCallId
          );
        }) || null;

      if (!matchedLiveCall) {
        return session.liveCallData || null;
      }

      setSessions((prev) => {
        const existingSession = prev[session.id];
        if (!existingSession) return prev;

        if (isLiveCallEqual(existingSession.liveCallData, matchedLiveCall)) {
          return prev;
        }

        return {
          ...prev,
          [session.id]: {
            ...existingSession,
            liveCallData: matchedLiveCall,
          },
        };
      });

      return matchedLiveCall;
    },
    [],
  );

  const pendingConferenceRef = useRef<{ sessionIds: string[]; at: number } | null>(null);
  /* How long after this phone asks for a merge a conference update may be
     claimed for those calls when the switch's ids cannot be matched. */
  const PENDING_CONFERENCE_MS = 60_000;
  const expectConference = useCallback((sessionIds: string[]) => {
    pendingConferenceRef.current = { sessionIds: sessionIds.filter(Boolean), at: Date.now() };
  }, []);

  const updateConferenceDataBySipCallIds = useCallback((conferenceData: any) => {
    setSessions((prev) => {
      let hasChanges = false;
      const nextSessions: Record<string, DialpadSession> = { ...prev };

      Object.entries(prev).forEach(([sessionId, currentSession]) => {
        const live = currentSession.liveCallData;
        const matches = conferenceMatchesSession(
          conferenceData,
          currentSession.conferenceData,
          [
            sessionId,
            live?.sip_call_id,
            getSessionHeaderValue(currentSession, 'x-cid'),
            getSessionHeaderValue(currentSession, 'call-id'),
          ],
          [live?.call_uuid, live?.b_leg_uuid, live?.leg_uuid, live?.member_uuid],
        );
        if (!matches) return;

        hasChanges = true;
        const placeholder = String(currentSession.conferenceData?.conference_id ?? '').startsWith('local:');
        nextSessions[sessionId] = {
          ...currentSession,
          conferenceData: {
            ...(placeholder ? {} : currentSession.conferenceData || {}),
            ...conferenceData,
            local: Boolean(conferenceData?.local),
          },
        };
      });

      /* A plain browser call usually has no switch record (liveCallData), and
         the switch sends conference members without their SIP Call-IDs, so on
         the merge that matters most - two calls this phone placed - the call
         that stays up matches nothing above and the page never learns it is
         now in a conference: the roster with each caller's Mute / Hold /
         Hang up never appears (5 Oct 2026, conferences 4e69d680…_e1aca408…
         and b5490293…_a77d2a90…). Worse, the switch's first updates (one or
         two members) can match the OTHER leg - the one the switch is about to
         end - and that hid the gap.
         This phone asked for the merge a moment ago (expectConference), so
         the conference belongs to those calls: once it has three people, or
         as soon as one of those calls matched it, it is attached to every one
         of them still up. Later updates then match on the conference id. */
      const pending = pendingConferenceRef.current;
      const incomingConferenceId = String(
        conferenceData?.conference_id ?? conferenceData?.conferenceId ?? conferenceData?.confId ?? '',
      ).trim();
      const memberCount = Array.isArray(conferenceData?.conference_members)
        ? conferenceData.conference_members.filter((member: any) => member && !member.left).length
        : 0;
      if (pending && Date.now() - pending.at < PENDING_CONFERENCE_MS && incomingConferenceId) {
        const pendingMatched = pending.sessionIds.some(
          (sessionId) =>
            String(nextSessions[sessionId]?.conferenceData?.conference_id ?? '').trim() ===
            incomingConferenceId,
        );
        if (pendingMatched || memberCount >= 3) {
          pending.sessionIds.forEach((sessionId) => {
            const currentSession = nextSessions[sessionId];
            if (!currentSession || !isLiveSessionStatus(currentSession.status)) return;
            const currentId = String(currentSession.conferenceData?.conference_id ?? '').trim();
            if (currentId === incomingConferenceId) return;
            /* Never take a call away from a different conference it is in. A
               page-side placeholder (stage-column: "local:") is not one - the
               switch's own conference replaces it. */
            if (currentId && !currentId.startsWith('local:')) return;
            hasChanges = true;
            nextSessions[sessionId] = {
              ...currentSession,
              conferenceData: { ...conferenceData },
            };
          });
        }
      }

      /* One line per conference update, so a merge that does not show up as a
         conference on the Phone page can be traced from the browser console. */
      console.info('[phone-conference] update', {
        conference: incomingConferenceId,
        members: memberCount,
        sipCallIds: conferenceData?.sip_call_ids || [],
        attachedTo: Object.keys(nextSessions).filter(
          (id) => nextSessions[id] !== prev[id] && nextSessions[id]?.conferenceData,
        ),
        mergeRequest: pending ? pending.sessionIds : null,
      });
      return hasChanges ? nextSessions : prev;
    });
  }, []);

  const sendDtmf = useCallback(
    (sessionId: string, tone: string) => {
      if (!tone) return;

      const session = sessionRef.current[sessionId];
      const sessionState = sessionsStateRef.current[sessionId];
      if (!session || !sessionState || !isLiveSessionStatus(sessionState.status)) {
        showCallControlFailure('Keypad is available during a live call');
        return;
      }

      try {
        const isEstablishedOrAnswered =
          Boolean(session?.isEstablished?.()) || Boolean(sessionState.hasAnswered);
        if (!isEstablishedOrAnswered) {
          showCallControlFailure('Connect the call before using keypad');
          return;
        }

        const sendResult = session.sendDTMF(tone, {
          duration: 100,
          interToneGap: 500,
          transportType: 'INFO',
        });
        if (sendResult === false) {
          showCallControlFailure('Could not send keypad tone');
          return;
        }
        setLastError(null);
      } catch (error: any) {
        showCallControlFailure(error?.message || 'Could not send keypad tone');
      }
    },
    [showCallControlFailure],
  );

  // Ask the switch whether this live call is recording (and whether it is
  // locked by automatic recording), so the Record button reflects reality on
  // every call, inbound or outbound, regardless of the agent's own settings.
  useEffect(() => {
    const clearRecordingStatusRetry = (sessionId: string) => {
      const retryTimeout = recordingStatusRetryTimeoutRef.current[sessionId];
      if (!retryTimeout) return;
      clearTimeout(retryTimeout);
      delete recordingStatusRetryTimeoutRef.current[sessionId];
    };

    const retryRecordingStatus = (sessionId: string, message: string) => {
      recordingStatusCheckedRef.current.delete(sessionId);

      if (!recordingStatusRetryTimeoutRef.current[sessionId]) {
        recordingStatusRetryTimeoutRef.current[sessionId] = setTimeout(() => {
          delete recordingStatusRetryTimeoutRef.current[sessionId];
          const currentSession = sessionsStateRef.current[sessionId];
          if (!currentSession || !isLiveSessionStatus(currentSession.status)) return;

          // Trigger this effect after the retry gate opens. Keeping the same
          // message avoids briefly claiming recording is Off between attempts.
          patchSession(sessionId, { recordingStatusError: message });
        }, RECORDING_STATUS_RETRY_MS);
      }

      patchSession(sessionId, { recordingStatusError: message });
    };

    Object.entries(sessions).forEach(([sessionId, sess]: [string, any]) => {
      const st = String(sess?.status || '').toLowerCase();
      if (
        (st === 'accepted' || st === 'confirmed' || st === 'connected') &&
        !recordingStatusCheckedRef.current.has(sessionId) &&
        !recordingStatusRetryTimeoutRef.current[sessionId]
      ) {
        recordingStatusCheckedRef.current.add(sessionId);
        const s = sessionRef.current[sessionId];
        const sipCallId = s?._request?.call_id || s?.id || sessionId;
        const token = localStorage.getItem(SESSION_NAME) || '';
        fetch(`${getEnv().VITE_API_BASE_URL}/api/internal/recording-control/toggle`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ sip_call_id: sipCallId, action: 'status' }),
        })
          .then(async (response) => ({
            response,
            result: await response.json().catch(() => ({})),
          }))
          .then(({ response, result }: { response: Response; result: any }) => {
            if (
              !response.ok ||
              !result?.success ||
              typeof result?.recording !== 'boolean'
            ) {
              retryRecordingStatus(
                sessionId,
                result?.message || 'Recording status unavailable',
              );
              return;
            }

            clearRecordingStatusRetry(sessionId);
            patchSession(sessionId, {
              isRecording: result.recording,
              ...(typeof result.locked === 'boolean'
                ? { recordingLocked: result.locked }
                : {}),
              recordingPending: null,
              recordingStatusError: null,
            });
          })
          .catch(() => {
            retryRecordingStatus(sessionId, 'Recording status unavailable');
          });
      }
    });
    recordingStatusCheckedRef.current.forEach((id) => {
      if (sessions[id]) return;
      recordingStatusCheckedRef.current.delete(id);
      clearRecordingStatusRetry(id);
    });
    Object.keys(recordingStatusRetryTimeoutRef.current).forEach((id) => {
      if (!sessions[id]) clearRecordingStatusRetry(id);
    });
  }, [sessions, patchSession]);

  const toggleRecordingCall = useCallback(
    (sessionId: string) => {
      const session = sessionRef.current[sessionId];
      const sessionState = sessions[sessionId];
      if (!session || !sessionState) return;
      if (!isLiveSessionStatus(sessionState.status)) return;
      if (sessionState.recordingLocked || sessionState.recordingPending) return;

      const shouldStartRecording = !sessionState.isRecording;
      const action = shouldStartRecording ? 'start' : 'stop';
      const showRecordingError = (message: string) => {
        setLastError(message);
        handleAlert({ text: message, type: 'error' });
      };
      // The SIP Call-ID FreeSWITCH stores as sip_call_id, so the server can find
      // this exact live channel. DTMF does not survive this WebRTC path, so the
      // Record button asks the server to toggle recording instead of sending a tone.
      const sipCallId =
        session?._request?.call_id || session?.id || sessionId;

      // Show that the request is in progress, but do not claim the switch is
      // recording until it confirms success.
      patchSession(sessionId, { recordingPending: action });

      try {
        const token = localStorage.getItem(SESSION_NAME) || '';
        fetch(`${getEnv().VITE_API_BASE_URL}/api/internal/recording-control/toggle`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            sip_call_id: sipCallId,
            action,
          }),
        })
          .then(async (response) => ({
            response,
            result: await response.json().catch(() => ({})),
          }))
          .then(({ response, result }: { response: Response; result: any }) => {
            const hasRecordingState = typeof result?.recording === 'boolean';
            const hasLockedState = typeof result?.locked === 'boolean';
            const errorMessage =
              result?.message ||
              (shouldStartRecording
                ? 'Unable to start recording'
                : 'Unable to stop recording');
            const recordingPatch: Partial<DialpadSession> = {
              recordingPending: null,
              ...(hasRecordingState ? { isRecording: result.recording } : {}),
              ...(hasLockedState ? { recordingLocked: result.locked } : {}),
            };

            if (response.ok && result?.success) {
              patchSession(sessionId, {
                ...recordingPatch,
                isRecording: hasRecordingState ? result.recording : shouldStartRecording,
                recordingStatusError: null,
              });
              setLastError(null);
              return;
            }

            if (hasRecordingState) {
              recordingPatch.recordingStatusError = null;
            } else {
              recordingPatch.recordingStatusError = errorMessage;
              recordingStatusCheckedRef.current.delete(sessionId);
            }
            patchSession(sessionId, recordingPatch);
            showRecordingError(errorMessage);
          })
          .catch((error: any) => {
            const message = error?.message || 'Unable to toggle recording';
            recordingStatusCheckedRef.current.delete(sessionId);
            patchSession(sessionId, {
              recordingPending: null,
              recordingStatusError: message,
            });
            showRecordingError(message);
          });
      } catch (error: any) {
        const message = error?.message || 'Unable to toggle recording';
        recordingStatusCheckedRef.current.delete(sessionId);
        patchSession(sessionId, {
          recordingPending: null,
          recordingStatusError: message,
        });
        showRecordingError(message);
      }
    },
    [patchSession, sessions],
  );

  /* WHEN THE SESSION ENDS THE SOFTPHONE WINDS DOWN - BUT A CALL IN PROGRESS IS
     NOT ENDED. This provider sits above the signed-in screens, so taking them
     off the page (auth/auth-provider.tsx) does not stop it: it stayed
     registered as the person's extension, and rang, behind the Session
     Terminated notice until somebody pressed Okay.

     A session can end mid-call for reasons the person on the call did not
     cause - the token expiring, the account signing in elsewhere, an idle
     rule, another tab signing out - and dropping a customer's live call for
     that is worse than what it protects. So the rule is one function
     (lib/session-end.ts: softphoneWhenSessionEnds), asked when the session
     ends and again every time the calls change:

       no call in progress   stop: unregistered, connection closed
       a call in progress    unregister only - nothing new rings, nothing can
                             be dialled - and stop when the last call ends

     A call that is only ringing in is refused: the screens it would be
     answered on are gone. A fresh sign-in stores a new token, which lifts
     this the same way it lifts the API clients' own guard. */
  const [sessionEnded, setSessionEnded] = useState<boolean>(() => sessionHasEnded());
  const windDownSoftphone = useCallback(() => {
    const calls = Object.values(sessionsStateRef.current).map((call) => ({
      id: call.id,
      live: isLiveSessionStatus(call.status),
      answered: Boolean(call.hasAnswered),
      outgoing: call.direction === 'outgoing',
    }));
    carryOutSoftphonePlan(softphoneWhenSessionEnds(calls), {
      refuse: (sessionId) => {
        stopIncomingRingtone(sessionId);
        sessionRef.current[sessionId]?.terminate?.();
      },
      /* Own contact only, as unregisterUa does: the person's other tabs keep
         theirs. */
      unregister: () => uaRef.current?.unregister(),
      stop: () => {
        if (uaRef.current) disconnectSip();
      },
    });
  }, [disconnectSip, stopIncomingRingtone]);

  useEffect(() => {
    const onSessionEnded = () => {
      windDownSoftphone();
      setSessionEnded(true);
    };
    window.addEventListener(SESSION_ENDED_EVENT, onSessionEnded);
    return () => window.removeEventListener(SESSION_ENDED_EVENT, onSessionEnded);
  }, [windDownSoftphone]);

  /* What is in progress here, for the code that would otherwise reload this
     tab under a call (context/user-context.tsx). */
  const callsInProgress = useMemo(
    () =>
      Object.values(sessions).filter(
        (call) => isLiveSessionStatus(call.status) && (call.hasAnswered || call.direction === 'outgoing'),
      ).length,
    [sessions],
  );
  useEffect(() => {
    reportLiveCalls(callsInProgress);
    return () => reportLiveCalls(0);
  }, [callsInProgress]);

  useEffect(() => {
    if (!sipCredentials) {
      if (uaRef.current) disconnectSip();
      return;
    }

    if (sessionEnded && sessionIsOverHere()) {
      /* Asked again each time the calls change: when the last one in progress
         has ended this stops the softphone, and until then it leaves it be. */
      windDownSoftphone();
      return;
    }

    if (!isSipTabOwner) {
      /* Never tear down a call already in progress merely because the user
         focused another Unified tab. The ownership heartbeat marks this tab
         busy, so the other tab will wait; this guard also closes the small
         hand-off race before that heartbeat is observed. */
      if (uaRef.current && !hasLiveSession) disconnectSip();
      return;
    }

    connectSip();
  }, [callsInProgress, connectSip, disconnectSip, hasLiveSession, isSipTabOwner, sessionEnded, sipCredentials, windDownSoftphone]);

  useEffect(() => {
    if (activeCampaign) {
      clearCampaignClearingTimer();
    }
  }, [activeCampaign, clearCampaignClearingTimer]);

  useEffect(() => {
    return () => {
      clearCampaignClearingTimer(false);
      Object.values(recordingStatusRetryTimeoutRef.current).forEach(clearTimeout);
      recordingStatusRetryTimeoutRef.current = {};
      Object.keys(sessionAudioRef.current).forEach((sessionId) => {
        removeSessionAudioResources(sessionId);
      });
      stopIncomingRingtone();
      const incomingRingtoneElement =
        incomingRingtoneRef.current ?? document.getElementById(INCOMING_RINGTONE_AUDIO_ID);
      if (incomingRingtoneElement instanceof HTMLAudioElement) {
        try {
          incomingRingtoneElement.pause();
          incomingRingtoneElement.srcObject = null;
          incomingRingtoneElement.remove();
        } catch {
          // Ignore ringtone element removal failures.
        }
      }
      incomingRingtoneRef.current = null;
    };
  }, [clearCampaignClearingTimer, removeSessionAudioResources, stopIncomingRingtone]);

  const getSessionPeerConnection = useCallback((sessionId: string): RTCPeerConnection | null => {
    const connection = sessionRef.current[sessionId]?.connection;
    return connection instanceof RTCPeerConnection ? connection : null;
  }, []);

  return (
    <DialpadContext.Provider
      value={{
        isDialpadOpen,
        setIsDialpadOpen,
        openDialpad,
        closeDialpad,
        toggleDialpad,
        modalSize,
        setModalSize,
        sipCredentials,
        uaStatus,
        isRegistered,
        sipContact,
        lastError,
        campaignContactCards,
        setCampaignContactCards,
        campaignSkipRequest,
        setCampaignSkipRequest,
        joinedCampaignId,
        setJoinedCampaignId,
        activeCampaign,
        setActiveCampaign,
        campaignClearingSecondsLeft,
        startCampaignClearingTimer,
        activeQueueData,
        setActiveQueueData,
        sessions,
        activeSessionId,
        setActiveSessionId,
        connectSip,
        disconnectSip,
        registerUa,
        unregisterUa,
        makeCall,
        answerCall,
        endCall,
        muteCall,
        unmuteCall,
        holdCall,
        unholdCall,
        toggleSpeakerCall,
        switchActiveSession,
        clearSession,
        clearAllSessions,
        activeSpeakFirstTarget,
        cancelSpeakFirstTransfer,
        handleTransfer,
        handleTranscription,
        getMatchedLiveCallBySession,
        ensureSessionContactInfo,
        refreshSessionContactInfo,
        updateConferenceDataBySipCallIds,
        expectConference,
        toggleRecordingCall,
        sendDtmf,
        patchSessionAiInfo,
        patchSession,
        dialpadAiSocket,
        requestDialpadAiSocketAuth,
        getSessionPeerConnection,
      }}
    >
      {children}
      {permissionPopup ? (
        <Dialog
          open={Boolean(permissionPopup)}
          onOpenChange={(open) => {
            if (!open) {
              resolvePermissionPopup(false);
            }
          }}
        >
          <DialogContent
            className="w-[min(92vw,32rem)] overflow-hidden border border-primary/20 p-0 shadow-2xl"
            showCloseButton={false}
            onEscapeKeyDown={(event) => event.preventDefault()}
            onInteractOutside={(event) => event.preventDefault()}
          >
            <DialogHeader className="bg-gradient-to-r from-primary/10 via-white to-primary/5 px-5 py-4 text-left">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">
                Dialpad Permissions
              </p>
              <DialogTitle className="mt-1 text-xl font-semibold text-gray-900">
                {permissionPopup.title}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 px-5 pb-5 pt-1">
              <DialogDescription className="text-sm leading-6 text-gray-700">
                {permissionPopup.description}
              </DialogDescription>

              {permissionPopup.pendingPermissions &&
                permissionPopup.pendingPermissions.length > 0 && (
                  <div className="space-y-2 rounded-xl border border-primary/10 bg-primary/5 p-3">
                    {permissionPopup.pendingPermissions.map((permission) => (
                      <div key={permission} className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white shadow-sm ring-1 ring-primary/10">
                          <Mic className="h-4 w-4 text-primary" />
                        </div>
                        <span className="text-sm font-medium capitalize text-gray-800">
                          {permission} Access
                        </span>
                      </div>
                    ))}
                  </div>
                )}

              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="primary"
                  className="min-w-36"
                  onClick={() => resolvePermissionPopup(true)}
                >
                  {permissionPopup.actionLabel}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </DialpadContext.Provider>
  );
};
