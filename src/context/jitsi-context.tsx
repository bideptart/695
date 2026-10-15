/* eslint-disable no-async-promise-executor */
import useJitsiScript from '@/hooks/use-jitsi-script';
import {
  closeAvCallModal,
  getEnv,
  handleAlert,
  removeEnvPrefix,
  showPushNotification,
} from '@/lib/utils';
import { COUNTRY_CODES } from '@/pages/meetings/video-section/utils';
import { AudioMixerEffect } from '@/services/jitsi/AudioMixerEffect';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { config, WEBSOCKETKEEPALIVEURL } from '@/services/jitsi/config';
import {
  detachOwnedMediaElements,
  getNativeTracksFromJitsiTrack,
  stopAndDisposeJitsiTrack,
  stopMediaStream,
} from '@/services/jitsi/media-cleanup';
import { NoiseSuppressionEffect } from '@/services/jitsi/NoiseSuppressionEffect';
import {
  BrowserMeetingRecorder,
  holdPageOpen,
  isBrowserRecordingSupported,
  uploadMeetingRecording,
  type RecordingParticipant,
  type RecordingSources,
} from '@/services/jitsi/browser-recorder';
import { cameraHeight, mediaPrefs } from '@/lib/meeting-media-prefs';
import { notificationSoundVolume } from '@/lib/notification-prefs';
import moment from 'moment';
import { createContext, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useUser } from '@/hooks/use-user';
import { reportMeetingJoined } from '@/lib/session-end';
import { useOrganization } from '@/hooks/use-organisation';
import HandRaiseNotify from '../assets/audio/hand-raise-notify.mp3';
import { chatEvents } from './socket-events';
import { errorText } from '@/lib/request-error-redaction';

function canEnableNoiseSuppression(localAudio: any) {
  if (!localAudio) {
    console.log('Noise suppression localAudioTrack not found.');
    return false;
  }

  const { channelCount } = localAudio.track.getSettings();

  if (channelCount > 1) {
    console.log('Noise suppression Stereo audio tracks are not currently supported');
    return false;
  }

  return true;
}

async function enableNoiseSuppression(track: any = null) {
  // Switched off in the join popup's Video Enhancements: leave the mic as is.
  if (!mediaPrefs.noiseSuppression || !canEnableNoiseSuppression(track)) return;
  try {
    await track.setEffect(new NoiseSuppressionEffect());
    console.log('Noise suppression enabled.');
  } catch (error) {
    console.error(`Failed to set noise suppression enabled to:`, error);
  }
}

window.enableNoiseSuppression = enableNoiseSuppression;

type SubtitleLanguage = 'en' | 'hi' | 'es';
type VideoQualityPreference = 'auto' | 'low' | 'standard' | 'high';

/* The automatic ladder drops everyone to 180p once a meeting passes four
   people, which is the right default on a poor link and far too aggressive on
   a good one. These let someone override it for their own send and receive. */
const VIDEO_QUALITY_HEIGHTS: Record<Exclude<VideoQualityPreference, 'auto'>, number> = {
  low: 180,
  standard: 360,
  high: 720,
};

const P_NAME_REQUESTING_TRANSCRIPTION = 'requestingTranscription';
const P_NAME_TRANSLATION_LANGUAGE = 'translation_language';
const P_NAME_TRANSCRIPTION_LANGUAGE = 'transcription_language';
const JSON_TYPE_TRANSLATION_RESULT = 'translation-result';
const JSON_TYPE_TRANSCRIPTION_RESULT = 'transcription-result';
const TRANSCRIBER_DIAL_NUMBER = 'jitsi_meet_transcribe';
const STABLE_SUBTITLE_FACTOR = 0.85;
const WHITEBOARD_COMMAND = 'WHITEBOARD_ACTION';
const KICK_PREPARE_MESSAGE_TYPE = 'PREPARE_KICK';
const KICK_PREPARE_ACK_MESSAGE_TYPE = 'PREPARE_KICK_ACK';

/* Requests that act on another participant: honoured only from a host. */
const HOST_ONLY_MESSAGE_TYPES = new Set([
  KICK_PREPARE_MESSAGE_TYPE,
  'ASSIGN_HOST',
  'MUTE_SINGLE_MIC',
  'MUTE_SINGLE_CAM',
  'MUTE_ALL_MIC',
  'ALLOW_SCREENSHARE',
  'FORBID_SCREENSHARE',
]);
const isHostParticipant = (participant: any) => {
  try {
    return String(participant?.getProperty?.('isHost')) === 'true';
  } catch {
    return false;
  }
};
const KICK_PREPARE_DELAY_MS = 800;

interface InitialStateType {
  roomCode: string;
  isJitsiConnection: boolean;
  isHost: boolean;
  isMember: boolean;
  jitsiConnection: any;
  meetingName: string;
  userName: string;
  userEmail: string;
  hostID: string;
  userID: string;
  isRoomJoined: boolean;
  isHostJoined: boolean;
  devices: any;
  roomInstance: any;
  micDeviceId: string;
  speakerDeviceId: string;
  cameraDeviceId: string;
  AVVideoTrack: any;
  AVAudioTrack: any;
  isAVVideoMuted: boolean;
  isAVAudioMuted: boolean;
  isTranscriberEnabled: boolean;
  errors: any;
  isTestingMic: boolean;
  isLobbyEnabled: boolean;
  isLobbyJoined: boolean;
  waitingScreenEnabled: boolean;
  waitingRoomJoined: boolean;
  roomAccessRequests: any[]; // Replace 'any' with a specific type if known
  participantsIds: Set<string>;
  participantsListing: any[]; // Replace with specific participant type
  localVideoTrack: any;
  localAudioTrack: any;
  isCreatingLocalTracks: boolean;
  remoteTracks: Record<string, any[any]>; // keyed by participant ID
  isLocalVideoMuted: boolean;
  isLocalAudioMuted: boolean;
  isScreenShareEnabled: boolean;
  desktopAudioTrack: any;
  desktopVideoTrack: any;
  chatList: any[]; // Define ChatMessage type if needed
  isHandRaised: boolean;
  remoteHandRaised: string[]; // list of participant IDs
  isActiveSpeaker: boolean;
  dominantSpeaker: string;
  isMeetingEnded: {
    value: boolean;
    reason: string;
  };
  connectionQuality: Record<string, any>; // can be typed better if structure is known
  lobbyRequestNotification: Record<string, any>; // structure can be refined
  currentMaxFrameHeight: number;
  emojiReactions: any[]; // define EmojiReaction if needed
  participantPermissions: Record<string, any>; // e.g., { mic: true, cam: false }
  recordingLoader: boolean;
  isActiveRecording: boolean;
  activeRecorderSessionId: string;
  recordingTime: number;
  isInConference: boolean;
  extraParams: Record<string, any>;
  dominantParticipant: {
    id: string;
    value: number;
  };
  isAudioAllowed: boolean;
  isVideoAllowed: boolean;
  transcriptionData: any;
  whiteBoardState: any;
  isUserTranscriptionOn: boolean;
  transcriptFileUrl: string;
  subtitlesData: any[];
  isUserSubtitlesOn: boolean;
  subtitleLanguage: SubtitleLanguage;
  currentActiveScreenShareId: string;
  audioLevels: Record<string, number>;
  virtualBackgroundOptions: {
    backgroundEffectEnabled: boolean;
    selectedThumbnail: string;
    backgroundType: string | null;
    blurValue: number | null;
    virtualSource: string | null;
  };
  isVideoCall: boolean;
  isCallEnded: boolean;
  isSelfViewHidden: boolean;
  isConnectionInterrupted: boolean;
  isRoomLocked: boolean;
  isScreenShareRestricted: boolean;
  videoQualityPreference: VideoQualityPreference;
}
interface JitsiContextType extends InitialStateType {
  isJitsiLoaded: boolean;
  setRoomCode: (code: string) => void;
  createConnection: () => void;
  setWaitingScreen: (val: boolean) => void;
  setLobbyRequestNotification: (data: any) => void;
  joinMeetHandler: (subject: string, options?: { withVideo?: boolean }) => Promise<boolean>;
  handleTestMic: () => void;
  updateLocalVideoTrack: (explicitDeviceId?: string) => void;
  updateLocalAudioTrack: (explicitDeviceId?: string) => void;
  muteAVVideoTrack: (options?: { forceMuted?: boolean }) => Promise<void>;
  muteAVAudioTrack: () => void;
  destroyAVTracks: () => void;
  initializeSystemAVConfig: () => void;
  handleAVVideoPreview: () => void;
  handleAVAudioPreview: () => void;
  getAVPermissions: () => Promise<any>;
  handleChangeSpeakerDevice: () => void;
  setIsHost: (value: boolean) => void;
  setIsMember: (value: any) => void;
  setLobbyScreen: (value: boolean) => void;
  setUserName: (value: string) => void;
  setUserEmail: (value: string) => void;
  setDisplayName: (value: string) => void;
  muteLocalVideoTrack: () => void;
  muteLocalAudioTrack: () => void;
  enableScreenShare: () => void;
  disableScreenShare: () => void;
  muteParticipantMic: (val: string) => void;
  muteParticipantCam: (val: string) => void;
  muteEveryone: () => void;
  toggleSelfView: () => void;
  assignCoHost: (id: string) => void;
  setVideoQualityPreference: (preference: VideoQualityPreference) => void;
  toggleRoomLock: () => Promise<void>;
  toggleScreenShareRestriction: () => void;
  clearPresentationFocus: () => void;
  sendChatMessage: (val: any) => void;
  approveRoomAccessFromLobby: (val: any) => void;
  declineRoomAccessFromLobby: (val: any) => void;
  setMicDeviceId: (val: any) => void;
  setSpeakerDeviceId: (val: any) => void;
  setCameraDeviceId: (val: any) => void;
  sendEmojiReaction: (val: string) => void;
  sendHandRaisedEvent: () => void;
  startRecording: () => void;
  stopRecording: () => void;
  enableTranscription: () => void;
  disableTranscription: () => void;
  enableSubtitles: (language: SubtitleLanguage) => void;
  disableSubtitles: () => void;
  requestRoomAccessFromLobby: () => void;
  requestNotificationPermission: () => Promise<boolean>;
  endMeetingForSelf: (
    withNavigate?: boolean,
    reason?: string,
    isGoHome?: boolean,
    isKicked?: boolean,
  ) => Promise<void>;
  endMeetingForAll: (reason?: string) => Promise<void>;
  handleWhiteBoard: (payload: any) => void;
  isUserTranscriptionOn: boolean;
  transcriptFileUrl: string;
  subtitlesData: any[];
  isUserSubtitlesOn: boolean;
  subtitleLanguage: SubtitleLanguage;
  currentActiveScreenShareId: string;
  handlePresentatingView: any;
  setVirtualBackgroundOptions: (options: any) => void;
  kickParticipant: (id: string, reason?: string) => void;
  endMeeting: (withNavigate?: boolean, reason?: string) => Promise<void>;
  setState: any;
  cleanupLocalMediaTracks: () => Promise<void>;
}

const initOptions = {
  disableAudioLevels: false,
  disableSimulcast: false,
};

export const JitsiContext = createContext<JitsiContextType>({
  isJitsiLoaded: false,
  isJitsiConnection: false,
  jitsiConnection: null,
  isTranscriberEnabled: false,
  roomCode: '',
  setRoomCode: () => void 0,
  createConnection: () => void 0,
  setWaitingScreen: () => void 0,
  setLobbyRequestNotification: () => void 0,
  joinMeetHandler: async () => false,
  handleTestMic: () => void 0,
  updateLocalVideoTrack: () => void 0,
  updateLocalAudioTrack: () => void 0,
  muteAVVideoTrack: async () => void 0,
  muteAVAudioTrack: () => void 0,
  destroyAVTracks: () => void 0,
  initializeSystemAVConfig: () => void 0,
  handleAVVideoPreview: () => void 0,
  handleAVAudioPreview: () => void 0,
  handleChangeSpeakerDevice: () => void 0,
  setIsHost: () => void 0,
  setIsMember: () => void 0,
  setLobbyScreen: () => void 0,
  setUserName: () => void 0,
  setUserEmail: () => void 0,
  setDisplayName: () => void 0,
  muteLocalVideoTrack: () => void 0,
  muteLocalAudioTrack: () => void 0,
  enableScreenShare: () => void 0,
  disableScreenShare: () => void 0,
  muteParticipantMic: () => void 0,
  muteParticipantCam: () => void 0,
  muteEveryone: () => void 0,
  toggleSelfView: () => void 0,
  assignCoHost: () => void 0,
  setVideoQualityPreference: () => void 0,
  toggleRoomLock: async () => void 0,
  toggleScreenShareRestriction: () => void 0,
  clearPresentationFocus: () => void 0,
  sendChatMessage: () => void 0,
  sendHandRaisedEvent: () => void 0,
  sendEmojiReaction: () => void 0,
  startRecording: () => void 0,
  stopRecording: () => void 0,
  endMeetingForSelf: async () => void 0,
  endMeetingForAll: async () => void 0,
  enableTranscription: () => void 0,
  disableTranscription: () => void 0,
  enableSubtitles: () => void 0,
  disableSubtitles: () => void 0,
  requestRoomAccessFromLobby: () => void 0,
  requestNotificationPermission: () => Promise.resolve(false),
  approveRoomAccessFromLobby: () => void 0,
  setMicDeviceId: () => void 0,
  setCameraDeviceId: () => void 0,
  setSpeakerDeviceId: () => void 0,
  declineRoomAccessFromLobby: () => void 0,
  getAVPermissions: () => Promise.resolve(null),
  meetingName: '',
  isHost: false,
  isMember: false,
  userName: '',
  userEmail: '',
  hostID: '',
  userID: '',
  isRoomJoined: false,
  isHostJoined: false,
  devices: null,
  roomInstance: null,
  micDeviceId: '',
  speakerDeviceId: '',
  cameraDeviceId: '',
  AVVideoTrack: null,
  AVAudioTrack: null,
  isAVVideoMuted: false,
  isAVAudioMuted: false,
  errors: { avVideo: '' },
  isTestingMic: false,
  isLobbyEnabled: false,
  isLobbyJoined: false,
  waitingScreenEnabled: false,
  waitingRoomJoined: false,
  roomAccessRequests: [],
  participantsIds: new Set(),
  participantsListing: [],
  localVideoTrack: null,
  localAudioTrack: null,
  isCreatingLocalTracks: false,
  remoteTracks: {},
  isLocalVideoMuted: false,
  isLocalAudioMuted: false,
  isScreenShareEnabled: false,
  desktopAudioTrack: null,
  desktopVideoTrack: null,
  chatList: [],
  isHandRaised: false,
  remoteHandRaised: [],
  isActiveSpeaker: false,
  dominantSpeaker: '',
  isMeetingEnded: { value: false, reason: '' },
  connectionQuality: {},
  lobbyRequestNotification: {},
  currentMaxFrameHeight: 2160,
  emojiReactions: [],
  participantPermissions: {},
  recordingLoader: false,
  isActiveRecording: false,
  activeRecorderSessionId: localStorage.getItem('activeRecorderSessionId') || '',
  recordingTime: 0,
  isInConference: false,
  extraParams: {},
  dominantParticipant: { id: '', value: 0 },
  isAudioAllowed: true,
  isVideoAllowed: true,
  transcriptionData: [],
  whiteBoardState: {},
  handleWhiteBoard: () => void 0,
  isUserTranscriptionOn: false,
  transcriptFileUrl: '',
  subtitlesData: [],
  isUserSubtitlesOn: false,
  subtitleLanguage: 'en',
  currentActiveScreenShareId: '',
  audioLevels: {},
  handlePresentatingView: () => void 0,
  setVirtualBackgroundOptions: () => void 0,
  kickParticipant: () => void 0,
  endMeeting: async () => void 0,
  setState: () => void 0,
  cleanupLocalMediaTracks: async () => void 0,
  virtualBackgroundOptions: {
    backgroundEffectEnabled: false,
    selectedThumbnail: 'none',
    backgroundType: null,
    blurValue: null,
    virtualSource: null,
  },
  isVideoCall: false,
  isCallEnded: false,
  isSelfViewHidden: false,
  isConnectionInterrupted: false,
  isRoomLocked: false,
  isScreenShareRestricted: false,
  videoQualityPreference: 'auto',
});

/* hostID holds whoever most recently announced isHost, so once a second host
   exists it names only one of them. Anything addressed to "the host" has to go
   to all of them or a co-host silently swallows it. Falls back to hostID when
   the roster is not populated - a lobby client may not have one yet. */
const getHostParticipantIds = (participantsListing: any[], fallbackHostId = ''): string[] => {
  const ids = new Set<string>();
  (participantsListing || []).forEach((participant: any) => {
    try {
      if (participant?.getProperty?.('isHost') === 'true' && participant?._id) {
        ids.add(participant._id);
      }
    } catch {
      /* a participant that has left can throw on property access */
    }
  });
  if (!ids.size && fallbackHostId) ids.add(fallbackHostId);
  return Array.from(ids);
};

const handleHandRaised = (state: any, user: any, val: string) => {
  const handRaisedIds = [...(state.remoteHandRaised || [])];
  if (val === 'true') {
    if (!handRaisedIds.includes(user?._id)) {
      handRaisedIds.push(user?._id);

      const audio = new Audio(HandRaiseNotify);
      /* "Message notification" on My Account › Notifications: 100% is the
         level it always played at; muted is silent. */
      audio.volume = notificationSoundVolume('message', 1);
      audio.play().catch((err) => console.warn('Audio play error:', err));
    }
  } else {
    if (handRaisedIds.includes(user?._id)) {
      for (let i = 0; i < handRaisedIds.length; i++) {
        if (handRaisedIds[i] === user?._id) {
          handRaisedIds.splice(i, 1);
        }
      }
    }
  }
  return [...handRaisedIds];
};

const chatRecievedListener = (state: any, messageObj: any) => {
  return [...state.chatList, messageObj];
};

// Reactions are transient flying animations; only the most recent handful are
// ever on screen. Cap the array so a long meeting doesn't accumulate thousands
// of entries (and DOM nodes) that never get removed.
const MAX_TRACKED_EMOJI_REACTIONS = 24;
const emojiReactionReceivedListener = (state: any, messageObj: any) => {
  const next = [...state.emojiReactions, messageObj];
  return next.length > MAX_TRACKED_EMOJI_REACTIONS
    ? next.slice(next.length - MAX_TRACKED_EMOJI_REACTIONS)
    : next;
};

const parseJsonSafely = (value: any) => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

const parseWhiteboardCommandPayload = (payload: any, fromId = '') => {
  if (!payload) return null;

  const actionValue = payload?.value ?? payload?.attributes?.action ?? payload?.action ?? payload;

  const parsedAction = typeof actionValue === 'string' ? parseJsonSafely(actionValue) : actionValue;

  if (!parsedAction || typeof parsedAction !== 'object') return null;

  return {
    ...parsedAction,
    startedBy:
      normalizeParticipantId(parsedAction?.startedBy || fromId) || parsedAction?.startedBy || '',
  };
};

const isTrackMuted = (track: any): boolean => {
  if (!track) return true;
  try {
    if (typeof track?.isMuted === 'function') {
      return Boolean(track.isMuted());
    }
  } catch {
    // Fall back to muted property when track.isMuted() is unavailable or throws.
  }
  return Boolean(track?.muted);
};

type ConnectionQualitySource = 'local' | 'remote' | 'endpoint';

const normalizeParticipantId = (value: any): string => {
  if (typeof value === 'string' && value.trim()) {
    const raw = value.trim();
    // Handle full JID-like ids and keep the resource/participant-id segment.
    const parts = raw.split('/');
    return parts[parts.length - 1] || raw;
  }
  if (value && typeof value?.getId === 'function') {
    const id = value.getId();
    if (typeof id === 'string' && id.trim()) {
      const raw = id.trim();
      const parts = raw.split('/');
      return parts[parts.length - 1] || raw;
    }
  }
  if (typeof value?.id === 'string' && value.id.trim()) {
    const raw = value.id.trim();
    const parts = raw.split('/');
    return parts[parts.length - 1] || raw;
  }
  if (typeof value?.participantId === 'string' && value.participantId.trim()) {
    const raw = value.participantId.trim();
    const parts = raw.split('/');
    return parts[parts.length - 1] || raw;
  }
  return '';
};

const getParticipantIdAliases = (value: any): string[] => {
  const aliases = new Set<string>();
  if (typeof value === 'string' && value.trim()) {
    aliases.add(value.trim());
  }
  if (value && typeof value?.getId === 'function') {
    const id = value.getId();
    if (typeof id === 'string' && id.trim()) aliases.add(id.trim());
  }
  if (typeof value?.id === 'string' && value.id.trim()) aliases.add(value.id.trim());
  if (typeof value?.participantId === 'string' && value.participantId.trim()) {
    aliases.add(value.participantId.trim());
  }
  const normalizedId = normalizeParticipantId(value);
  if (normalizedId) aliases.add(normalizedId);
  return Array.from(aliases);
};

const clampConnectionQuality = (value: any): number | null => {
  if (value === null || value === undefined) return null;
  const parsed = Number(typeof value === 'string' ? value.replace(/[^\d.-]/g, '') : value);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.min(100, Math.round(parsed)));
};

const getPacketLossScore = (packetLoss: any): number | null => {
  if (packetLoss === null || packetLoss === undefined) return null;
  if (typeof packetLoss === 'number' && Number.isFinite(packetLoss)) return packetLoss;

  if (typeof packetLoss === 'object') {
    const candidates = [
      packetLoss.upload,
      packetLoss.download,
      packetLoss.total,
      packetLoss.loss,
      packetLoss.value,
    ]
      .map((item) =>
        typeof item === 'string' ? Number(item.replace(/[^\d.-]/g, '')) : Number(item),
      )
      .filter((item) => Number.isFinite(item));
    if (!candidates.length) return null;
    return Math.max(...candidates);
  }

  return null;
};

const getDerivedConnectionQuality = (stats: any): number | null => {
  const directCandidates = [
    stats?.connectionQuality,
    stats?.connection_quality,
    stats?.quality,
    stats?.score,
    stats?.connectionQuality?.value,
    stats?.connection_quality?.value,
  ];

  for (const candidate of directCandidates) {
    const normalized = clampConnectionQuality(candidate);
    if (normalized !== null) return normalized;
  }

  const packetLossScore = getPacketLossScore(stats?.packetLoss ?? stats?.packet_loss);
  if (packetLossScore === null) return null;
  if (packetLossScore <= 2) return 100;
  if (packetLossScore <= 4) return 70;
  if (packetLossScore <= 6) return 50;
  if (packetLossScore <= 8) return 30;
  if (packetLossScore <= 12) return 10;
  return 0;
};

const getConnectionQualityLevel = (quality: number | null): string => {
  if (quality === null) return 'unknown';
  if (quality >= 80) return 'excellent';
  if (quality >= 60) return 'good';
  if (quality >= 40) return 'fair';
  if (quality >= 20) return 'poor';
  return 'bad';
};

const normalizeConnectionQualityStats = (stats: any, source: ConnectionQualitySource) => {
  if (!stats || typeof stats !== 'object') return null;
  const hasKnownField =
    Object.prototype.hasOwnProperty.call(stats, 'connectionQuality') ||
    Object.prototype.hasOwnProperty.call(stats, 'connection_quality') ||
    Object.prototype.hasOwnProperty.call(stats, 'quality') ||
    Object.prototype.hasOwnProperty.call(stats, 'score') ||
    Object.prototype.hasOwnProperty.call(stats, 'bitrate') ||
    Object.prototype.hasOwnProperty.call(stats, 'packetLoss') ||
    Object.prototype.hasOwnProperty.call(stats, 'packet_loss') ||
    Object.prototype.hasOwnProperty.call(stats, 'jvbRTT') ||
    Object.prototype.hasOwnProperty.call(stats, 'maxEnabledResolution') ||
    Object.prototype.hasOwnProperty.call(stats, 'serverRegion');

  if (!hasKnownField) return null;

  const normalizedConnectionQuality = getDerivedConnectionQuality(stats);

  return {
    ...stats,
    connectionQuality:
      normalizedConnectionQuality === null ? stats?.connectionQuality : normalizedConnectionQuality,
    qualityLevel: getConnectionQualityLevel(normalizedConnectionQuality),
    updatedAt: Date.now(),
    source,
  };
};

/* Presence property the recording host sets ('on'/'off') so every other
   participant shows REC; the recording itself is made in that host's browser
   (services/jitsi/browser-recorder) because the server has no Jibri. */
const BROWSER_RECORDING_PROPERTY = 'mcmRecording';

type ActiveBrowserRecording = {
  recorder: BrowserMeetingRecorder;
  sessionId: string;
  startedAt: Date;
  /* Taken at start: by the time a leave/end/kick stops the recording the
     room state (roomCode) has often been reset already. */
  meetCode: string;
  companyUuid: string;
  releasePage: () => void;
  stopping?: Promise<void>;
};

const streamOfTrack = (jitsiTrack: any): MediaStream | null => {
  try {
    return jitsiTrack?.stream || jitsiTrack?.getOriginalStream?.() || null;
  } catch {
    return null;
  }
};

/* What the recording draws and hears, read from the live context state on
   every frame: everyone's camera, a screen share if any, remote audio. */
const buildRecordingSources = (snapshot: any): RecordingSources => {
  if (!snapshot) return { participants: [], audioStreams: [] };
  const remoteTracks: Record<string, any> = snapshot.remoteTracks || {};
  const participants: RecordingParticipant[] = [
    {
      id: 'local',
      name: String(snapshot.userName || '').trim() || 'You',
      camera: streamOfTrack(snapshot.localVideoTrack),
      cameraMuted: isTrackMuted(snapshot.localVideoTrack),
    },
  ];
  const names: Record<string, string> = {};
  (snapshot.participantsListing || []).forEach((p: any) => {
    const id = String(p?._id || p?.getId?.() || '');
    if (!id) return;
    const name = String(p?._displayName || p?.getDisplayName?.() || '').trim() || 'Guest';
    names[id] = name;
    const camera = remoteTracks[id]?.camera || remoteTracks[id]?.video;
    participants.push({
      id,
      name,
      camera: streamOfTrack(camera),
      cameraMuted: isTrackMuted(camera),
    });
  });

  let screenShare: RecordingSources['screenShare'] = null;
  const localDesktop = snapshot.isScreenShareEnabled ? snapshot.desktopVideoTrack : null;
  if (localDesktop && !isTrackMuted(localDesktop) && streamOfTrack(localDesktop)) {
    screenShare = {
      id: 'local',
      name: participants[0].name,
      stream: streamOfTrack(localDesktop) as MediaStream,
    };
  } else {
    const ids = Object.keys(remoteTracks);
    const sharerId =
      [snapshot.currentActiveScreenShareId, ...ids].find((id: string) => {
        const desktop = id ? remoteTracks[id]?.desktop : null;
        return Boolean(desktop && !isTrackMuted(desktop) && streamOfTrack(desktop));
      }) || '';
    if (sharerId) {
      screenShare = {
        id: sharerId,
        name: names[sharerId] || 'Someone',
        stream: streamOfTrack(remoteTracks[sharerId].desktop) as MediaStream,
      };
    }
  }

  const audioStreams = Object.entries(remoteTracks)
    .map(([id, tracks]: [string, any]) => ({ id, stream: streamOfTrack(tracks?.audio) }))
    .filter((entry): entry is { id: string; stream: MediaStream } => Boolean(entry.stream));

  return {
    meetingName: String(snapshot.meetingName || snapshot.roomCode || ''),
    participants,
    screenShare,
    audioStreams,
  };
};

const getLocalMicTrack = (jitsiTrack: any): MediaStreamTrack | null => {
  if (!jitsiTrack) return null;
  try {
    return (
      jitsiTrack.getTrack?.() ||
      jitsiTrack.track ||
      jitsiTrack.stream?.getAudioTracks?.()?.[0] ||
      null
    );
  } catch {
    return null;
  }
};

export const JitsiContextProvider = ({ children }: { children: ReactNode }) => {
  const { isLoaded: isJitsiLoaded } = useJitsiScript();
  const counter = useRef<number>(0);
  const { user } = useUser();
  const { mainSiteInfo } = useOrganization();
  const navigate = useNavigate();
  const [{ roomCode = '', ...state }, setState] = useState<InitialStateType>({
    roomCode: '',
    isJitsiConnection: false,
    jitsiConnection: null,
    meetingName: '',
    isHost: false,
    isMember: false,
    userName: '',
    userEmail: '',
    hostID: '',
    userID: '',
    isRoomJoined: false,
    isTranscriberEnabled: false,
    isHostJoined: false,
    devices: null,
    roomInstance: null,
    micDeviceId: '',
    speakerDeviceId: '',
    cameraDeviceId: '',
    AVVideoTrack: null,
    AVAudioTrack: null,
    isAVVideoMuted: false,
    isAVAudioMuted: false,
    errors: { avVideo: '' },
    isTestingMic: false,
    isLobbyEnabled: false,
    isLobbyJoined: false,
    waitingScreenEnabled: false,
    waitingRoomJoined: false,
    roomAccessRequests: [],
    participantsIds: new Set(),
    participantsListing: [],
    localVideoTrack: null,
    localAudioTrack: null,
    isCreatingLocalTracks: false,
    remoteTracks: {},
    isLocalVideoMuted: false,
    isLocalAudioMuted: false,
    isScreenShareEnabled: false,
    desktopAudioTrack: null,
    desktopVideoTrack: null,
    chatList: [],
    isHandRaised: false,
    remoteHandRaised: [],
    isActiveSpeaker: false,
    dominantSpeaker: '',
    isMeetingEnded: { value: false, reason: '' },
    connectionQuality: {},
    lobbyRequestNotification: {},
    currentMaxFrameHeight: 2160,
    emojiReactions: [],
    participantPermissions: {},
    recordingLoader: false,
    isActiveRecording: false,
    activeRecorderSessionId: localStorage.getItem('activeRecorderSessionId') || '',
    recordingTime: 0,
    isInConference: false,
    extraParams: {},
    dominantParticipant: { id: '', value: 0 },
    isAudioAllowed: true,
    isVideoAllowed: true,
    transcriptionData: [],
    whiteBoardState: {},
    isUserTranscriptionOn: false,
    transcriptFileUrl: '',
    subtitlesData: [],
    isUserSubtitlesOn: false,
    subtitleLanguage: 'en',
    currentActiveScreenShareId: '',
    audioLevels: {},
    virtualBackgroundOptions: {
      backgroundEffectEnabled: false,
      selectedThumbnail: 'none',
      backgroundType: null,
      blurValue: null,
      virtualSource: null,
    },
    isVideoCall: false,
    isCallEnded: false,
    isSelfViewHidden: false,
    isConnectionInterrupted: false,
    isRoomLocked: false,
    isScreenShareRestricted: false,
    videoQualityPreference: 'auto',
  });
  const [audioLevels, setAudioLevels] = useState<Record<string, number>>({});
  const {
    socketEventsManager,
    handleMeetAccept,
    updateMeetingSubtitleLanguage,
    updateMeetingSubtitleEnabled,
    setMeetInitiateModalData,
    meetInitiateModalData,
  } = useSocketEvents();
  const { user: userInfo } = useUser();
  const getMeetingExitRoute = useCallback(() => '/', [userInfo?.isGuest, userInfo?.uuid]);
  const meetingActorUuid = userInfo?.uuid || userInfo?.guest_info?.uuid;
  const transcriptionEmittedRef = useRef(false);
  const subtitleLanguageRef = useRef<SubtitleLanguage>('en');
  const preJoinVideoMutedRef = useRef(false);
  /* Only the person's own Camera click. The pre-join preview runs once before
     any camera is chosen and marks the camera muted; without this the preview
     that starts a moment later stayed "Camera is off" and Join came in
     without video. */
  const userMutedAVVideoRef = useRef(false);
  const preJoinAudioMutedRef = useRef(false);
  const initialVideoTrackEnabledRef = useRef(true);
  const joinToastReadyRef = useRef(false);
  const knownParticipantIdsRef = useRef<Set<string>>(new Set());
  const isActiveRecordingRef = useRef(state.isActiveRecording);
  /* This browser's own recording, and whoever else is recording (from their
     BROWSER_RECORDING_PROPERTY), so only the recorder can stop it. */
  const browserRecorderRef = useRef<ActiveBrowserRecording | null>(null);
  const remoteRecorderRef = useRef<{ id: string; name: string } | null>(null);
  const requestRecordingStopRef = useRef<(() => Promise<boolean>) | null>(null);
  const activeRecorderSessionIdRef = useRef(
    state.activeRecorderSessionId || localStorage.getItem('activeRecorderSessionId') || '',
  );
  const latestStateRef = useRef<InitialStateType | null>(null);
  const mediaGenerationRef = useRef(0);
  const avVideoPreviewGenerationRef = useRef(0);
  const avAudioPreviewGenerationRef = useRef(0);
  const isProviderMountedRef = useRef(true);
  const hadMeetingIdentityRef = useRef(false);

  latestStateRef.current = { roomCode, ...state };

  const discardCreatedTracksIfStale = async (
    generation: number,
    tracks: any[] = [],
    additionallyStale = false,
  ) => {
    if (!additionallyStale && generation === mediaGenerationRef.current) return false;
    await Promise.allSettled(tracks.map((track) => stopAndDisposeJitsiTrack(track)));
    return true;
  };

  useEffect(() => {
    isActiveRecordingRef.current = state.isActiveRecording;
  }, [state.isActiveRecording]);

  useEffect(() => {
    activeRecorderSessionIdRef.current =
      state.activeRecorderSessionId || localStorage.getItem('activeRecorderSessionId') || '';
  }, [state.activeRecorderSessionId]);

  const updateParticipantConnectionQuality = useCallback(
    (participantRef: any, stats: any, source: ConnectionQualitySource) => {
      const idAliases = getParticipantIdAliases(participantRef);
      if (!idAliases.length) return;
      const primaryParticipantId = normalizeParticipantId(participantRef) || idAliases[0];
      const normalizedStats = normalizeConnectionQualityStats(stats, source);
      if (!normalizedStats) return;

      setState((prev) => {
        const nextConnectionQuality = {
          ...(prev?.connectionQuality || {}),
        };

        idAliases.forEach((aliasId) => {
          if (!aliasId) return;
          nextConnectionQuality[aliasId] = {
            ...(nextConnectionQuality?.[aliasId] || {}),
            ...normalizedStats,
            participantId: primaryParticipantId,
          };
        });

        return {
          ...prev,
          connectionQuality: nextConnectionQuality,
        };
      });
    },
    [],
  );

  // Reset transcription emitted flag when room code changes (new meeting)
  useEffect(() => {
    transcriptionEmittedRef.current = false;
  }, [roomCode]);

  useEffect(() => {
    subtitleLanguageRef.current = state.subtitleLanguage || 'en';
  }, [state.subtitleLanguage]);

  useEffect(() => {
    preJoinVideoMutedRef.current = Boolean(state.isAVVideoMuted);
  }, [state.isAVVideoMuted]);

  useEffect(() => {
    preJoinAudioMutedRef.current = Boolean(state.isAVAudioMuted);
  }, [state.isAVAudioMuted]);

  const createConnection = useCallback(() => {
    if (!roomCode) {
      console.error('Please set room code first.');
      return;
    }
    let serviceUrl = config.websocket || config.bosh;
    serviceUrl += `?room=${getEnv()?.VITE_APP_SLUG}_${roomCode}`;
    config.serviceUrl = serviceUrl;
    // Rebuilt from the base each time: appending to the shared config made every
    // reconnect add another "?room=..." to the URL.
    config.websocketKeepAliveUrl = `${WEBSOCKETKEEPALIVEURL}?room=${getEnv()?.VITE_APP_SLUG}_${roomCode}`;

    window.JitsiMeetJS.init(initOptions);
    window.JitsiMeetJS.setLogLevel(window.JitsiMeetJS.logLevels.ERROR);
    const connectionGeneration = mediaGenerationRef.current;
    const connectionRoomCode = roomCode;
    const connection = new window.JitsiMeetJS.JitsiConnection(null, null, config);
    connection.addEventListener(
      window.JitsiMeetJS.events.connection.CONNECTION_ESTABLISHED,
      handleConnectionEstablished,
    );
    connection.addEventListener(
      window.JitsiMeetJS.events.connection.CONNECTION_FAILED,
      handleConnectionFailed,
    );
    connection.connect();

    function removeConnectionListeners() {
      connection.removeEventListener(
        window.JitsiMeetJS.events.connection.CONNECTION_ESTABLISHED,
        handleConnectionEstablished,
      );
      connection.removeEventListener(
        window.JitsiMeetJS.events.connection.CONNECTION_FAILED,
        handleConnectionFailed,
      );
    }

    function handleConnectionEstablished() {
      const isStaleConnection =
        connectionGeneration !== mediaGenerationRef.current ||
        latestStateRef.current?.roomCode !== connectionRoomCode ||
        !isProviderMountedRef.current;
      if (isStaleConnection) {
        removeConnectionListeners();
        void connection.disconnect?.();
        return;
      }

      setState((prev) => ({
        ...prev,
        isJitsiConnection: true,
        jitsiConnection: connection,
      }));
      removeConnectionListeners();
    }

    function handleConnectionFailed(err: any) {
      removeConnectionListeners();
      console.log('JITSI CONNECTION FAILED:', { err });
    }
  }, [roomCode]);

  const setRoomCode = useCallback((code: string) => {
    setState((prev: InitialStateType) => ({
      ...prev,
      roomCode: code,
      isMeetingEnded: code ? { value: false, reason: '' } : prev.isMeetingEnded,
    }));
  }, []);
  const setIsHost = useCallback((value: boolean) => {
    setState((prev) => ({ ...prev, isHost: value }));
  }, []);
  const setIsMember = useCallback((value: any) => {
    setState((prev) => ({ ...prev, isMember: value }));
  }, []);
  const setLobbyScreen = useCallback((value: boolean) => {
    setState((prev) => ({ ...prev, isLobbyEnabled: value }));
  }, []);
  const requestRoomAccessFromLobby = useCallback(() => {
    const { hostID, participantsListing } = state;
    try {
      const hostIds = getHostParticipantIds(participantsListing, hostID);
      hostIds.forEach((id) => {
        state.roomInstance.sendMessage({ msg: 'REQUESTED', type: 'LOBBY_APPROVED' }, id, false);
      });
      counter.current = counter.current + 1;
    } catch (e) {
      console.error('requestRoomAccessFromLobby', e);
    }
  }, [state.hostID, state.participantsListing, state.roomInstance]);

  // Function to request notification permission
  const requestNotificationPermission = useCallback(async () => {
    if ('Notification' in window) {
      if (Notification.permission === 'default') {
        const permission = await Notification.requestPermission();
        console.log('Notification permission:', permission);
        return permission === 'granted';
      }
      return Notification.permission === 'granted';
    }
    return false;
  }, []);

  const approveRoomAccessFromLobby = useCallback(
    (data: any) => {
      state.roomInstance.sendMessage({ msg: 'APPROVED', type: 'LOBBY_APPROVED' }, data?._id, false);
      setState((prev: any) => ({
        ...prev,
        roomAccessRequests: handleRemoveUserRequest(data, prev.roomAccessRequests),
      }));
    },
    [state.roomInstance],
  );

  const declineRoomAccessFromLobby = useCallback(
    (data: any) => {
      state.roomInstance.sendMessage({ msg: 'REJECTED', type: 'LOBBY_APPROVED' }, data?._id, false);
      setState((prev: any) => {
        return {
          ...prev,
          roomAccessRequests: prev.roomAccessRequests?.filter(
            (item: any) => item?._id !== data?._id,
          ),
        };
      });
      setLobbyRequestNotification({});
    },
    [state.roomInstance],
  );

  const setIsCreatingLocalTracks = (value: boolean) => {
    setState((prev) => ({ ...prev, isCreatingLocalTracks: value }));
  };

  const setLocalVideoTrack = useCallback((track: any) => {
    setState((prev) => ({ ...prev, localVideoTrack: track }));
  }, []);
  const setLocalAudioTrack = useCallback((track: any) => {
    setState((prev) => ({ ...prev, localAudioTrack: track }));
  }, []);

  const setWaitingScreen = useCallback((value: boolean) => {
    setState((prev) => ({ ...prev, waitingScreenEnabled: value }));
  }, []);
  const setLobbyRequestNotification = useCallback((data: any) => {
    setState((prev) => ({ ...prev, lobbyRequestNotification: data }));
  }, []);

  async function getAVPermissions() {
    try {
      if (!window?.JitsiMeetJS?.mediaDevices?.isDevicePermissionGranted) {
        return false;
      }
      // Check both audio and video permissions
      const audioGranted = await window.JitsiMeetJS.mediaDevices
        .isDevicePermissionGranted('audio')
        .catch(() => false);
      const videoGranted = await window.JitsiMeetJS.mediaDevices
        .isDevicePermissionGranted('video')
        .catch(() => false);
      return audioGranted || videoGranted;
    } catch (err) {
      console.warn('Error checking AV permissions:', err);
      return false;
    }
  }

  async function muteLocalVideoTrack() {
    if (state.localVideoTrack) {
      if (state.localVideoTrack.isMuted() && state.isVideoAllowed) {
        state.localVideoTrack.unmute().then(() => {
          setState((prev) => ({ ...prev, isLocalVideoMuted: false }));
        });
      } else {
        state.localVideoTrack.mute().then(() => {
          setState((prev) => ({ ...prev, isLocalVideoMuted: true }));
        });
      }
    } else {
      if (state.isLocalVideoMuted) {
        try {
          const mediaGeneration = mediaGenerationRef.current;
          const localVideoTrack = await window.JitsiMeetJS.createLocalTracks({
            devices: ['video'],
            resolution: cameraHeight(),
          });
          if (await discardCreatedTracksIfStale(mediaGeneration, localVideoTrack)) return;
          const filteredTrack =
            localVideoTrack &&
            localVideoTrack.filter((track: any) => track.getType() === 'video')[0];

          setLocalVideoTrack(filteredTrack);
          setState((prev) => ({
            ...prev,
            isLocalVideoMuted: false,
            errors: { ...state.errors, localVideo: '' },
          }));
        } catch (err: any) {
          setState((prev) => ({
            ...prev,
            isLocalVideoMuted: true,
            errors: { ...state.errors, localVideo: err?.message },
          }));
          console.log(err);
        }
      }
    }
  }
  async function muteLocalAudioTrack() {
    if (state.localAudioTrack) {
      if (state.localAudioTrack.isMuted() && state.isAudioAllowed) {
        state.localAudioTrack.unmute().then(() => {
          setState((prev) => ({ ...prev, isLocalAudioMuted: false }));
        });
      } else {
        state.localAudioTrack.mute().then(() => {
          setState((prev) => ({ ...prev, isLocalAudioMuted: true }));
        });
      }
    } else {
      if (state.isLocalAudioMuted) {
        try {
          const mediaGeneration = mediaGenerationRef.current;
          const localAudioTrack = await window.JitsiMeetJS.createLocalTracks({
            devices: ['audio'],
          });
          if (await discardCreatedTracksIfStale(mediaGeneration, localAudioTrack)) return;
          const filteredTrack =
            localAudioTrack &&
            localAudioTrack.filter((track: any) => track.getType() === 'audio')[0];

          setLocalAudioTrack(filteredTrack);
          setState((prev) => ({
            ...prev,
            isLocalAudioMuted: false,
          }));
        } catch (err) {
          setState((prev) => ({
            ...prev,
            isLocalAudioMuted: true,
          }));
          console.log(err);
        }
      }
    }
  }

  async function muteAVVideoTrack(options?: { forceMuted?: boolean }) {
    const forceMuted = options?.forceMuted;
    const hasForcedValue = typeof forceMuted === 'boolean';
    const isCurrentlyMuted = Boolean(state.AVVideoTrack?.isMuted?.() || state.isAVVideoMuted);
    const shouldMute = hasForcedValue ? forceMuted : !isCurrentlyMuted;

    preJoinVideoMutedRef.current = shouldMute;
    userMutedAVVideoRef.current = shouldMute;
    setState((prev) => ({ ...prev, isAVVideoMuted: shouldMute }));

    if (!state.AVVideoTrack) return;

    try {
      if (shouldMute) {
        if (!state.AVVideoTrack.isMuted()) {
          await state.AVVideoTrack.mute();
        }
      } else if (state.AVVideoTrack.isMuted()) {
        await state.AVVideoTrack.unmute();
      }
    } catch (err) {
      console.log(err);
    }
  }
  async function muteAVAudioTrack() {
    if (state.AVAudioTrack) {
      if (state.AVAudioTrack.isMuted()) {
        state.AVAudioTrack.unmute().then(() => {
          preJoinAudioMutedRef.current = false;
          setState((prev) => ({ ...prev, isAVAudioMuted: false }));
        });
      } else {
        state.AVAudioTrack.mute().then(() => {
          preJoinAudioMutedRef.current = true;
          setState((prev) => ({ ...prev, isAVAudioMuted: true }));
        });
      }
    }
  }

  const addAudioTrackToRoom = useCallback(() => {
    if (state.roomInstance) {
      let isAudioTrack = false;
      state.roomInstance.getLocalTracks().forEach((track: any) => {
        if (track?.type === 'audio') {
          isAudioTrack = true;
        }
      });
      if (!isAudioTrack) {
        state.roomInstance.addTrack(state.localAudioTrack);
      }
    }
  }, [state.roomInstance, state.localAudioTrack]);

  const addVideoTrackToRoom = useCallback(() => {
    if (state.roomInstance) {
      let isVideoTrack = false;
      state.roomInstance.getLocalTracks().forEach((track: any) => {
        if (track?.type === 'video') {
          isVideoTrack = true;
        }
      });
      if (!isVideoTrack && state.localVideoTrack) {
        state.roomInstance.addTrack(state.localVideoTrack);
      }
    }
  }, [state.roomInstance, state.localVideoTrack]);

  /* Video quality. Sending: the camera always offers its full resolution and
     simulcast lets the bridge pick a layer per viewer. Receiving: the speaker
     or presenter on stage at full quality, other tiles by room size. This
     replaced a ladder that ran only when your own camera was added, so it
     never changed after joining and capped everyone (stage included) at
     360p with 3-4 people and 180p with 5 or more. An explicit choice in
     More options > Video quality still wins. */
  const applyVideoQuality = () => {
    const room = state.roomInstance;
    if (!room || !room.isJoined?.()) return;
    const preference = state.videoQualityPreference;
    const remoteCount = state?.participantsIds?.size ?? 0;
    try {
      if (preference && preference !== 'auto') {
        const height = VIDEO_QUALITY_HEIGHTS[preference];
        room.setSenderVideoConstraint(height);
        room.setReceiverVideoConstraint(height);
        return;
      }
      room.setSenderVideoConstraint(cameraHeight());
      const tileHeight = remoteCount <= 3 ? 720 : remoteCount <= 8 ? 360 : 180;
      const onStage = String(state.currentActiveScreenShareId || state.dominantSpeaker || '');
      const onStageIsRemote = Boolean(onStage) && onStage !== String(room.myUserId?.() || '');
      /* This lib-jitsi-meet signals by source name: on-stage video is named
         by its track source ("<endpoint>-v0"), not by participant - passing
         endpoints throws. A screen share wins over the camera. */
      const stageTracks = onStageIsRemote ? state.remoteTracks?.[onStage] || {} : {};
      const stageTrack =
        stageTracks.desktop ||
        stageTracks.camera ||
        room.getParticipantById?.(onStage)?.getTracksByMediaType?.('video')?.[0];
      const stageSource = onStageIsRemote ? stageTrack?.getSourceName?.() : undefined;
      if (typeof room.setReceiverConstraints === 'function') {
        room.setReceiverConstraints({
          lastN: -1,
          onStageSources: stageSource ? [stageSource] : [],
          defaultConstraints: { maxHeight: tileHeight },
          constraints: stageSource ? { [stageSource]: { maxHeight: 1080 } } : {},
        });
      } else {
        room.setReceiverVideoConstraint(stageSource ? 720 : tileHeight);
      }
      setState((prev) => ({ ...prev, currentMaxFrameHeight: tileHeight }));
    } catch (err) {
      console.warn('Could not apply video quality', err);
    }
  };

  const createLocalTracks = async (caller = '') => {
    return new Promise(async (resolve) => {
      const mediaGeneration = mediaGenerationRef.current;
      setIsCreatingLocalTracks(true);
      if (!state.localAudioTrack) {
        try {
          const localAudioTrack = await window.JitsiMeetJS.createLocalTracks({
            devices: ['audio'],
            micDeviceId: state.micDeviceId || undefined,
          });
          if (await discardCreatedTracksIfStale(mediaGeneration, localAudioTrack)) {
            resolve({ success: false });
            return;
          }
          const filteredTrack =
            localAudioTrack &&
            localAudioTrack.filter((track: any) => track.getType() === 'audio')[0];

          const shouldStartAudioMuted =
            preJoinAudioMutedRef.current || Boolean(state.isAVAudioMuted);
          if (shouldStartAudioMuted) {
            await filteredTrack.mute();
            if (await discardCreatedTracksIfStale(mediaGeneration, localAudioTrack)) {
              resolve({ success: false });
              return;
            }
            setState((prev) => ({ ...prev, isLocalAudioMuted: true }));
          } else {
            setState((prev) => ({ ...prev, isLocalAudioMuted: false }));
          }
          await enableNoiseSuppression(filteredTrack);
          if (await discardCreatedTracksIfStale(mediaGeneration, localAudioTrack)) {
            resolve({ success: false });
            return;
          }
          setLocalAudioTrack(filteredTrack);

          setState((prev) => ({
            ...prev,
            errors: { ...state.errors, localAudio: '' },
          }));
        } catch (e: any) {
          setState((prev) => ({
            ...prev,
            isLocalAudioMuted: true,
            errors: { ...state.errors, localAudio: e?.message },
          }));
          console.log(e);
        }
      }
      if (!state.localVideoTrack && !caller && initialVideoTrackEnabledRef.current) {
        try {
          if (mediaGeneration !== mediaGenerationRef.current) {
            resolve({ success: false });
            return;
          }
          const localVideoTrack = await window.JitsiMeetJS.createLocalTracks({
            devices: ['video'],
            resolution: cameraHeight(),
            cameraDeviceId: state.cameraDeviceId || undefined,
          });
          if (await discardCreatedTracksIfStale(mediaGeneration, localVideoTrack)) {
            resolve({ success: false });
            return;
          }
          const filteredTrack =
            localVideoTrack &&
            localVideoTrack.filter((track: any) => track.getType() === 'video')[0];
          const shouldStartVideoMuted =
            preJoinVideoMutedRef.current ||
            Boolean(state.AVVideoTrack?.isMuted?.()) ||
            Boolean(state.isAVVideoMuted) ||
            Boolean(state.isLocalVideoMuted);
          if (shouldStartVideoMuted) {
            await filteredTrack.mute();
            if (await discardCreatedTracksIfStale(mediaGeneration, localVideoTrack)) {
              resolve({ success: false });
              return;
            }
            setState((prev) => ({ ...prev, isLocalVideoMuted: true }));
          } else {
            setState((prev) => ({ ...prev, isLocalVideoMuted: false }));
          }
          setLocalVideoTrack(filteredTrack);
          setState((prev) => ({
            ...prev,
            errors: { ...state.errors, localVideo: '' },
          }));
        } catch (err: any) {
          setState((prev) => ({
            ...prev,
            isLocalVideoMuted: true,
            errors: { ...state.errors, localVideo: err?.message },
          }));
          console.log(err);
        }
      }
      setIsCreatingLocalTracks(false);
      resolve({ success: true });
    });
  };

  useEffect(() => {
    if (state.isHostJoined && state.waitingScreenEnabled && !state.isLobbyEnabled) {
      setState((prev) => ({
        ...prev,
        waitingRoomJoined: false,
        isRoomJoined: true,
      }));
    }
    if (state.isHostJoined && !state.waitingScreenEnabled && state.isLobbyEnabled) {
      if (state.isHost) {
        setState((prev) => ({
          ...prev,
          isRoomJoined: true,
          isLobbyJoined: false,
        }));
      } else {
        setState((prev) => ({
          ...prev,
          isRoomJoined: false,
          isLobbyJoined: true,
        }));
      }
    }
    if (state.isHostJoined && state.waitingScreenEnabled && state.isLobbyEnabled) {
      setState((prev) => ({
        ...prev,
        waitingRoomJoined: false,
        isRoomJoined: prev.isHost ? true : false,
        isLobbyJoined: prev.isHost ? false : true,
      }));
    }
  }, [state.isHostJoined]);

  useEffect(() => {
    if (state.isHostJoined && state.isLobbyJoined && state.roomInstance) {
      console.log('isLobbyJoined', state.isLobbyJoined);
      requestRoomAccessFromLobby();
    }
  }, [state.isLobbyJoined, state.isHostJoined]);

  // Request notification permission when host joins the meeting
  useEffect(() => {
    if (state.isHost && state.isHostJoined) {
      requestNotificationPermission();
    }
  }, [state.isHost, state.isHostJoined, requestNotificationPermission]);

  useEffect(() => {
    // if (state.isLobbyEnabled && !state.isHost && state.isLobbyJoined) {
    //   createLocalTracks();
    // }  To create tracks in lobby

    if (state.isLobbyEnabled && state.isRoomJoined) {
      createLocalTracks();
      if (state.roomInstance?.isJoined?.()) {
        state.roomInstance.setLocalParticipantProperty('ISJOINED', `${true}`);
      }
    }
    if (!state.isLobbyEnabled && state.isRoomJoined) {
      //   if (state.webRTCType === 'Audio') {
      //     createLocalTracks('call');
      //   } else {
      createLocalTracks();
      //   }
      if (state.roomInstance?.isJoined?.()) {
        state.roomInstance.setLocalParticipantProperty('ISJOINED', `${true}`);
      }
    }
  }, [state.isRoomJoined, state.isLobbyJoined, state.isLobbyEnabled]);

  /* A meeting this person has joined is something a session ending in another
     tab must not cut short: the tab is not reloaded under it
     (lib/session-end.ts, context/user-context.tsx). */
  useEffect(() => {
    reportMeetingJoined(Boolean(state.isRoomJoined));
    return () => reportMeetingJoined(false);
  }, [state.isRoomJoined]);

  useEffect(() => {
    if (state.isRoomJoined && state.localVideoTrack && !state.isCreatingLocalTracks) {
      addVideoTrackToRoom();
    }
  }, [state.isCreatingLocalTracks, state.localVideoTrack, state.isRoomJoined]);
  useEffect(() => {
    if (state.isRoomJoined && state.localAudioTrack && !state.isCreatingLocalTracks) {
      addAudioTrackToRoom();
    }
  }, [state.isCreatingLocalTracks, state.localAudioTrack, state.isRoomJoined]);

  useEffect(() => {
    if (!state.roomInstance) return;

    const handleTrackAdded = (track: any) => {
      if (track.isLocal() && track.getType() === 'video') applyVideoQuality();
    };

    state.roomInstance.on(window.JitsiMeetJS.events.conference.TRACK_ADDED, handleTrackAdded);

    return () => {
      state.roomInstance.off(window.JitsiMeetJS.events.conference.TRACK_ADDED, handleTrackAdded);
    };
  }, [state.roomInstance, state?.participantsIds?.size]);

  // Re-applied whenever who is in the room, on stage, or the chosen quality changes.
  useEffect(() => {
    applyVideoQuality();
  }, [
    state.roomInstance,
    state.isRoomJoined,
    state.participantsIds?.size,
    state.dominantSpeaker,
    state.currentActiveScreenShareId,
    state.videoQualityPreference,
    state.remoteTracks,
  ]);

  const onTrackAdded = (track: any) => {
    console.log('Track Added ===>', track);
    if (track.isLocal()) {
      return;
    } else {
      const pId = track.getParticipantId();
      const trackType = track.getType();
      const videoType = track.videoType; // 'desktop' or 'camera' for video tracks

      setState((prev) => {
        const remoteTracks = { ...prev.remoteTracks };
        remoteTracks[pId] = {
          ...remoteTracks[pId],
          [videoType || trackType]: track,
        };

        const nextState: any = {
          ...prev,
          remoteTracks,
        };

        if (videoType === 'desktop' && !isTrackMuted(track)) {
          nextState.currentActiveScreenShareId = pId;
        }

        return nextState;
      });
    }
  };
  const onTrackRemoved = (track: any) => {
    console.log('Track removed ===>', track);
    if (track.isLocal()) {
      return;
    } else {
      const pId = track.getParticipantId();
      const trackType = track.getType();
      const videoType = track.videoType;

      setState((prev) => {
        if (!prev.remoteTracks[pId]) {
          return prev;
        }

        const remoteTracks = { ...prev.remoteTracks };
        const participantTracks = { ...remoteTracks[pId] };
        delete participantTracks[videoType || trackType];

        if (Object.keys(participantTracks).length === 0) {
          delete remoteTracks[pId];
        } else {
          remoteTracks[pId] = participantTracks;
        }

        const nextState: any = {
          ...prev,
          remoteTracks,
        };

        if (videoType === 'desktop' && prev.currentActiveScreenShareId === pId) {
          nextState.currentActiveScreenShareId = '';
        }

        return nextState;
      });
    }
  };

  function updateRecordingSessionData(recorderSession: any = {}) {
    const { _statusFromJicofo: status } = recorderSession;
    const recorderid = recorderSession.getID();
    const hostName = localStorage.getItem('host_name');

    if (status === 'on') {
      setState((prev: any) => ({
        ...prev,
        recordingLoader: false,
        isActiveRecording: true,
        activeRecorderSessionId: recorderid,
      }));
      localStorage.setItem('activeRecorderSessionId', recorderid);
      handleAlert({
        text: `${(hostName ?? '').trim() || 'Someone'} started recording`,
        type: 'success',
      });
    }
    if (status === 'off') {
      setState((prev) => ({
        ...prev,
        recordingLoader: false,
        isActiveRecording: false,
        activeRecorderSessionId: '',
        meetingStartTime: '',
        recordingTime: 0,
      }));
      handleAlert({
        text: `${(hostName ?? '').trim() || 'Someone'} stopped recording`,
        type: 'success',
      });
      localStorage.removeItem('activeRecorderSessionId');
    }
  }

  const handleRemoveUserRequest = useCallback((user: any, roomAccessRequests: any[]) => {
    if (roomAccessRequests && user && roomAccessRequests.length > 0) {
      const isUserExist = roomAccessRequests.filter((u) => u?._id !== user?._id);
      if (isUserExist && isUserExist.length > 0) {
        return isUserExist;
      } else {
        return [];
      }
    }
  }, []);

  const handleRoomReqUsers = useCallback((user: any, roomAccessRequests: any[]) => {
    if (roomAccessRequests && roomAccessRequests.length > 0) {
      const isUserExist = roomAccessRequests.filter((u) => u?._id === user._id);
      if (isUserExist && isUserExist.length > 0) {
        return [...roomAccessRequests];
      } else {
        return [...roomAccessRequests, user];
      }
    } else {
      return [user];
    }
  }, []);

  const destroyAVTracks = useCallback(() => {
    avVideoPreviewGenerationRef.current += 1;
    avAudioPreviewGenerationRef.current += 1;
    const snapshot = latestStateRef.current;
    void stopAndDisposeJitsiTrack(snapshot?.AVVideoTrack);
    void stopAndDisposeJitsiTrack(snapshot?.AVAudioTrack);
    setState((prev: InitialStateType) => ({ ...prev, AVVideoTrack: null, AVAudioTrack: null }));
  }, []);

  const cleanupLocalMediaTracks = useCallback(async () => {
    mediaGenerationRef.current += 1;
    preJoinVideoMutedRef.current = false;
    preJoinAudioMutedRef.current = false;
    initialVideoTrackEnabledRef.current = true;
    const snapshot = latestStateRef.current;
    const jitsiTracks = new Set<any>([
      snapshot?.localVideoTrack,
      snapshot?.localAudioTrack,
      snapshot?.AVVideoTrack,
      snapshot?.AVAudioTrack,
      snapshot?.desktopVideoTrack,
      snapshot?.desktopAudioTrack,
    ]);

    try {
      snapshot?.roomInstance?.getLocalTracks?.().forEach((track: any) => jitsiTracks.add(track));
    } catch {
      // The room may already be leaving and no longer expose its local tracks.
    }
    jitsiTracks.delete(null);
    jitsiTracks.delete(undefined);

    const nativeTracks = new Set<MediaStreamTrack>();
    jitsiTracks.forEach((track) => {
      getNativeTracksFromJitsiTrack(track).forEach((nativeTrack) => nativeTracks.add(nativeTrack));
    });

    const micTestStream = (window as any).stream as MediaStream | null | undefined;
    const previewStream = (window as any).__previewStream as MediaStream | null | undefined;
    micTestStream?.getTracks?.().forEach((track) => nativeTracks.add(track));
    previewStream?.getTracks?.().forEach((track) => nativeTracks.add(track));

    // Stop native tracks before awaiting Jitsi disposal so browser capture indicators
    // disappear immediately. Only elements containing our owned tracks are detached.
    const disposalTasks = Array.from(jitsiTracks).map((track) => stopAndDisposeJitsiTrack(track));
    stopMediaStream(micTestStream);
    stopMediaStream(previewStream);
    detachOwnedMediaElements(nativeTracks);
    (window as any).stream = null;
    (window as any).__previewStream = null;

    // A second pass covers tracks whose readyState changed asynchronously during dispose.
    nativeTracks.forEach((track) => {
      if (track.readyState === 'live') {
        try {
          track.stop();
        } catch {
          // Ignore tracks already released by the browser.
        }
      }
    });

    if (isProviderMountedRef.current) {
      setState((prev: InitialStateType) => ({
        ...prev,
        AVVideoTrack: null,
        AVAudioTrack: null,
        localVideoTrack: null,
        localAudioTrack: null,
        desktopVideoTrack: null,
        desktopAudioTrack: null,
        isAVVideoMuted: false,
        isAVAudioMuted: false,
        isLocalVideoMuted: false,
        isLocalAudioMuted: false,
        isScreenShareEnabled: false,
        isCreatingLocalTracks: false,
        isTestingMic: false,
        currentActiveScreenShareId: '',
      }));
    }

    await Promise.allSettled(disposalTasks);
  }, []);

  // Host-ended socket messages can arrive while any screen is visible. Always tear down
  // the room, connection, Jitsi tracks, preview stream, and mic-test stream together.
  useEffect(() => {
    if (!socketEventsManager) return;

    const handleMeetEnd = async (data: any) => {
      const snapshot = latestStateRef.current;
      const activeMeetingId = snapshot?.roomCode || meetInitiateModalData?.chatId || '';
      const endedMeetingId = removeEnvPrefix(data?.chatId || '');
      if (
        !activeMeetingId ||
        (endedMeetingId && endedMeetingId !== removeEnvPrefix(activeMeetingId))
      ) {
        return;
      }

      setMeetInitiateModalData(null);
      try {
        if (snapshot?.roomInstance?.isJoined?.()) {
          await snapshot.roomInstance.leave();
        }
      } catch (error) {
        console.log('Error leaving Jitsi room after MEET_END', error);
      } finally {
        await cleanupLocalMediaTracks();
        setAudioLevels({});
        try {
          await snapshot?.jitsiConnection?.disconnect?.();
        } catch (error) {
          console.log('Error disconnecting Jitsi after MEET_END', error);
        }

        if (isProviderMountedRef.current) {
          setState((prev: InitialStateType) => ({
            ...prev,
            roomCode: '',
            roomInstance: null,
            jitsiConnection: null,
            participantsIds: new Set(),
            participantsListing: [],
            remoteTracks: {},
            connectionQuality: {},
            isRoomJoined: false,
            isLobbyJoined: false,
            waitingRoomJoined: false,
            isJitsiConnection: false,
            isInConference: false,
            isMeetingEnded: {
              value: true,
              reason: 'The host has ended this meeting.',
            },
          }));
        }
      }

      /* No navigation here any more: the meeting page shows the rating and
         feedback screen to everyone, the host included. */
    };

    socketEventsManager.on(chatEvents.MEET_END, handleMeetEnd);
    return () => {
      socketEventsManager.off(chatEvents.MEET_END, handleMeetEnd);
    };
  }, [
    cleanupLocalMediaTracks,
    getMeetingExitRoute,
    meetInitiateModalData?.chatId,
    navigate,
    setMeetInitiateModalData,
    socketEventsManager,
  ]);

  // Context-level safety net for route changes, sign-out, or any caller that removes
  // the meeting UI without invoking an explicit end button.
  useEffect(() => {
    isProviderMountedRef.current = true;
    return () => {
      isProviderMountedRef.current = false;
      const snapshot = latestStateRef.current;
      void cleanupLocalMediaTracks();
      try {
        if (snapshot?.roomInstance?.isJoined?.()) {
          void snapshot.roomInstance.leave?.();
        }
      } catch {
        // The conference may already have emitted CONFERENCE_LEFT.
      }
      try {
        void snapshot?.jitsiConnection?.disconnect?.();
      } catch {
        // The connection may already be disconnected.
      }
    };
  }, [cleanupLocalMediaTracks]);

  // If an end path clears the meeting before its component unmounts, verify that no
  // context-owned local stream survived that state transition.
  useEffect(() => {
    const hasLocalMedia = Boolean(
      state.localVideoTrack ||
      state.localAudioTrack ||
      state.AVVideoTrack ||
      state.AVAudioTrack ||
      state.desktopVideoTrack ||
      state.desktopAudioTrack ||
      (window as any).stream ||
      (window as any).__previewStream,
    );
    if (state.isMeetingEnded?.value && hasLocalMedia) {
      void cleanupLocalMediaTracks();
    }
  }, [
    cleanupLocalMediaTracks,
    state.AVAudioTrack,
    state.AVVideoTrack,
    state.desktopAudioTrack,
    state.desktopVideoTrack,
    state.isMeetingEnded?.value,
    state.localAudioTrack,
    state.localVideoTrack,
  ]);

  useEffect(() => {
    const hasMeetingIdentity = Boolean(
      roomCode ||
      state.roomInstance ||
      state.isRoomJoined ||
      state.isInConference ||
      meetInitiateModalData?.chatId,
    );
    const hasContextMedia = Boolean(
      state.localVideoTrack ||
      state.localAudioTrack ||
      state.AVVideoTrack ||
      state.AVAudioTrack ||
      state.desktopVideoTrack ||
      state.desktopAudioTrack,
    );

    if (hasMeetingIdentity) {
      hadMeetingIdentityRef.current = true;
    } else if (hadMeetingIdentityRef.current && hasContextMedia) {
      void cleanupLocalMediaTracks();
    }
  }, [
    cleanupLocalMediaTracks,
    meetInitiateModalData?.chatId,
    roomCode,
    state.AVAudioTrack,
    state.AVVideoTrack,
    state.desktopAudioTrack,
    state.desktopVideoTrack,
    state.isInConference,
    state.isRoomJoined,
    state.localAudioTrack,
    state.localVideoTrack,
    state.roomInstance,
  ]);

  const handleTestMic = useCallback(() => {
    if (state.isTestingMic) {
      stopMediaStream(window.stream);
      window.stream = null;
      setState((prev) => ({ ...prev, isTestingMic: false }));
      return;
    }

    const mediaGeneration = mediaGenerationRef.current;
    const handleSuccess = (stream: MediaStream) => {
      if (mediaGeneration !== mediaGenerationRef.current || !isProviderMountedRef.current) {
        stopMediaStream(stream);
        return;
      }

      stopMediaStream(window.stream);
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.autoplay = true;
      window.stream = stream;
      audio.srcObject = stream;
    };

    const handleError = (e: any) => {
      console.error('Mic test error', e);
    };

    setState((prev) => ({ ...prev, isTestingMic: true }));
    if (navigator.mediaDevices) {
      const constraints = (window.constraints = {
        audio: true,
        video: false,
      });
      navigator.mediaDevices.getUserMedia(constraints).then(handleSuccess).catch(handleError);
    }
  }, [state.isTestingMic]);

  /** The browser's "default" entry when it offers one, else the first device. */
  function pickDefaultDevice(list: any[] = []) {
    return (list.find((d: any) => d?.deviceId === 'default') || list[0])?.deviceId;
  }

  async function groupDevicesByKind(devices: any) {
    return {
      micDevices: devices.filter((device: any) => device.kind === 'audioinput'),
      speakerDevices: devices.filter((device: any) => device.kind === 'audiooutput'),
      cameraDevices: devices.filter((device: any) => device.kind === 'videoinput'),
    };
  }

  async function getDevices() {
    return new Promise((resolve) => {
      const { mediaDevices } = window.JitsiMeetJS;

      if (mediaDevices.isDeviceListAvailable() && mediaDevices.isDeviceChangeAvailable()) {
        mediaDevices.enumerateDevices((devices: any) => {
          resolve(devices);
        });
      } else {
        resolve([]);
      }
    });
  }
  const getMediaDevices = async () => {
    const devices = await getDevices();
    const device = await groupDevicesByKind(devices);
    return device;
  };

  function setMicDeviceId(deviceId: any) {
    setState((prev) => ({ ...prev, micDeviceId: deviceId }));
  }
  function setSpeakerDeviceId(deviceId: any) {
    setState((prev) => ({ ...prev, speakerDeviceId: deviceId }));
  }
  function setCameraDeviceId(deviceId: any) {
    setState((prev) => ({ ...prev, cameraDeviceId: deviceId }));
  }
  const setUserName = useCallback((name: string) => {
    setState((prev) => ({ ...prev, userName: name }));
  }, []);
  const setUserEmail = useCallback((email: string) => {
    setState((prev) => ({ ...prev, userEmail: email }));
  }, []);

  const setDisplayName = useCallback((name: string = '') => {
    const room = latestStateRef.current?.roomInstance;
    if (!name || !room) return;
    try {
      room.setDisplayName(name);
    } catch (e) {
      console.log('setting display name', e);
    }
  }, []);

  // A profile refresh can arrive after joining. Publish the current name to
  // the conference as well as the local UI; no reconnect is needed.
  useEffect(() => {
    if (state.userName && state.roomInstance) setDisplayName(state.userName);
  }, [state.userName, state.roomInstance, setDisplayName]);

  const initializeSystemAVConfig = () => {
    return new Promise(async (resolve) => {
      const handleDeviceChange = async () => {
        const device = await getMediaDevices();
        if (isProviderMountedRef.current) {
          setState((prev) => ({ ...prev, devices: device }));
          /* Plugging in a headset used to switch the camera back to the first
             one listed; keep the chosen camera while it is still there. */
          const current = latestStateRef.current?.cameraDeviceId;
          if (!current || !device?.cameraDevices?.some((d: any) => d.deviceId === current)) {
            setCameraDeviceId(pickDefaultDevice(device?.cameraDevices));
          }
        }
      };
      navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);

      const device = await getMediaDevices();
      setState((prev) => ({ ...prev, devices: device }));
      // The system "Default" mic and speaker, not whichever is listed first.
      if (!state.cameraDeviceId) {
        setCameraDeviceId(pickDefaultDevice(device?.cameraDevices));
      }
      if (!state.micDeviceId) {
        setMicDeviceId(pickDefaultDevice(device?.micDevices));
      }
      if (!state.speakerDeviceId) {
        setSpeakerDeviceId(pickDefaultDevice(device?.speakerDevices));
      }

      const removeListener = () => {
        navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
      };

      resolve(removeListener);
    });
  };

  async function updateLocalVideoTrack(explicitDeviceId?: string) {
    const deviceId = explicitDeviceId || state.cameraDeviceId;
    if (deviceId) {
      if (state.localVideoTrack) {
        void stopAndDisposeJitsiTrack(state.localVideoTrack);
      }
      try {
        const mediaGeneration = mediaGenerationRef.current;
        const newVideoTracks = await window.JitsiMeetJS.createLocalTracks({
          devices: ['video'],
          resolution: cameraHeight(),
          cameraDeviceId: deviceId,
        });
        if (await discardCreatedTracksIfStale(mediaGeneration, newVideoTracks)) return;
        const refTrack = newVideoTracks.filter((track: any) => track.getType() === 'video')[0];

        await state.roomInstance?.replaceTrack(state.localVideoTrack, refTrack);
        if (await discardCreatedTracksIfStale(mediaGeneration, newVideoTracks)) return;
        setLocalVideoTrack(refTrack);
      } catch (err) {
        console.log(err, 'Unable to update local video track');
      }
    }
  }

  // Swap the published microphone track when the device is changed mid-call.
  // Mirrors updateLocalVideoTrack; only meaningful once we have a conference to
  // replaceTrack against (before joining, the pre-meet AV modal handles this).
  async function updateLocalAudioTrack(explicitDeviceId?: string) {
    const deviceId = explicitDeviceId || state.micDeviceId;
    if (!deviceId || !state.roomInstance) return;
    try {
      const mediaGeneration = mediaGenerationRef.current;
      const newAudioTracks = await window.JitsiMeetJS.createLocalTracks({
        devices: ['audio'],
        micDeviceId: deviceId,
      });
      if (await discardCreatedTracksIfStale(mediaGeneration, newAudioTracks)) return;
      const refTrack = newAudioTracks.filter((track: any) => track.getType() === 'audio')[0];
      if (!refTrack) return;

      await state.roomInstance?.replaceTrack(state.localAudioTrack, refTrack);
      if (await discardCreatedTracksIfStale(mediaGeneration, newAudioTracks)) return;

      if (state.isLocalAudioMuted) {
        try {
          await refTrack.mute();
        } catch {
          // keep going; the track is still published
        }
      }
      if (state.localAudioTrack) {
        void stopAndDisposeJitsiTrack(state.localAudioTrack);
      }
      setLocalAudioTrack(refTrack);
    } catch (err) {
      console.log(errorText(err), 'Unable to update local audio track');
      handleAlert({ text: "Couldn't switch to that microphone.", type: 'error' });
    }
  }

  async function handleAVVideoPreview() {
    if (state.cameraDeviceId && state.isVideoAllowed) {
      if (state.AVVideoTrack) {
        void stopAndDisposeJitsiTrack(state.AVVideoTrack);
      }
      try {
        const mediaGeneration = mediaGenerationRef.current;
        const avPreviewGeneration = ++avVideoPreviewGenerationRef.current;
        const newVideoTracks = await window.JitsiMeetJS.createLocalTracks({
          devices: ['video'],
          resolution: cameraHeight(),
          cameraDeviceId: state.cameraDeviceId,
        });
        if (
          await discardCreatedTracksIfStale(
            mediaGeneration,
            newVideoTracks,
            avPreviewGeneration !== avVideoPreviewGenerationRef.current,
          )
        )
          return;
        const screenVideoTrack = newVideoTracks.filter(
          (track: any) => track.getType() === 'video',
        )[0];
        // Always keep preview visible in AV modal; actual join mode is applied in initConference.
        if (screenVideoTrack?.isMuted?.()) {
          await screenVideoTrack.unmute();
        }
        if (
          await discardCreatedTracksIfStale(
            mediaGeneration,
            newVideoTracks,
            avPreviewGeneration !== avVideoPreviewGenerationRef.current,
          )
        )
          return;
        setState((prev) => ({
          ...prev,
          AVVideoTrack: screenVideoTrack,
          isAVVideoMuted: userMutedAVVideoRef.current,
          errors: { ...state.errors, avVideo: '' },
        }));
      } catch (err: any) {
        console.error(err, 'Creating video tracks');
        setState((prev) => ({
          ...prev,
          isAVVideoMuted: true,
          errors: { ...state.errors, avVideo: err?.message },
        }));
        preJoinVideoMutedRef.current = true;
      }
    } else {
      setState((prev) => ({ ...prev, isAVVideoMuted: true }));
      preJoinVideoMutedRef.current = true;
    }
  }

  async function handleAVAudioPreview() {
    if (state.micDeviceId && state.isAudioAllowed) {
      if (state.AVAudioTrack) {
        void stopAndDisposeJitsiTrack(state.AVAudioTrack);
      }
      try {
        const mediaGeneration = mediaGenerationRef.current;
        const avPreviewGeneration = ++avAudioPreviewGenerationRef.current;
        const newAudioTracks = await window.JitsiMeetJS.createLocalTracks({
          devices: ['audio'],
          micDeviceId: state.micDeviceId,
        });
        if (
          await discardCreatedTracksIfStale(
            mediaGeneration,
            newAudioTracks,
            avPreviewGeneration !== avAudioPreviewGenerationRef.current,
          )
        )
          return;
        const screenAudioTrack = newAudioTracks.filter(
          (track: any) => track.getType() === 'audio',
        )[0];
        setState((prev) => ({
          ...prev,
          AVAudioTrack: screenAudioTrack,
          isAVAudioMuted: false,
        }));
        preJoinAudioMutedRef.current = false;
      } catch (err) {
        console.log(err, 'creating audio tracks');
      }
    } else {
      setState((prev) => ({ ...prev, isAVAudioMuted: true }));
      preJoinAudioMutedRef.current = true;
    }
  }
  function handleChangeSpeakerDevice() {
    if (state.speakerDeviceId) {
      window.JitsiMeetJS.mediaDevices.setAudioOutputDevice(state.speakerDeviceId);
    }
  }

  const disableScreenShare = async () => {
    const roomInstance = state.roomInstance;
    const userLocalTracks = roomInstance?.getLocalTracks?.() || [];
    const localAudioTrack = userLocalTracks.find(
      (_: any) => _?.type === 'audio' && _?.videoType !== 'desktop',
    );
    const desktopTrack = userLocalTracks.find(
      (_: any) => _?.videoType === 'desktop' && _?.type === 'video',
    );

    if (desktopTrack) {
      try {
        if (roomInstance && typeof roomInstance.removeTrack === 'function') {
          await roomInstance.removeTrack(desktopTrack);
        } else if (typeof desktopTrack?.mute === 'function') {
          await desktopTrack.mute();
        }
      } catch (err) {
        console.error(err);
        try {
          await desktopTrack.mute?.();
        } catch (muteErr) {
          console.error(muteErr);
        }
      }

      try {
        await stopAndDisposeJitsiTrack(desktopTrack);
      } catch (disposeErr) {
        console.error(errorText(disposeErr));
      }
    }

    if (localAudioTrack !== null && localAudioTrack !== undefined) {
      await localAudioTrack.setEffect(undefined);
    }

    if (state.desktopAudioTrack) {
      try {
        await stopAndDisposeJitsiTrack(state.desktopAudioTrack);
      } catch (err) {
        console.error(errorText(err));
      }
    }
    setState((prev) => ({
      ...prev,
      isScreenShareEnabled: false,
      currentActiveScreenShareId: '',
      desktopAudioTrack: null,
      desktopVideoTrack: null,
    }));
    if (desktopTrack || state.isScreenShareEnabled) {
      handleAlert({ text: 'Screen sharing has been stopped', type: 'info' });
    }
  };

  const enableScreenShare = async () => {
    if (state.isScreenShareRestricted && !state.isHost) {
      handleAlert({ text: 'The host has turned off screen sharing for participants', type: 'error' });
      return;
    }
    if (state.whiteBoardState?.isWhiteBoardopen) {
      handleAlert({ text: 'Cannot share screen while whiteboard is active', type: 'error' });
      return;
    }
    if (state.currentActiveScreenShareId) {
      handleAlert({ text: 'Another user is already sharing their screen', type: 'error' });
      return;
    }

    const userLocalTracks = state.roomInstance?.getLocalTracks() || [];
    const desktopTrack = userLocalTracks.find((_: any) => _?.videoType === 'desktop');
    const localAudioTrack = userLocalTracks.find((_: any) => _?.type === 'audio');
    let screenshareTrack: any[] = [];
    const mediaGeneration = mediaGenerationRef.current;
    try {
      screenshareTrack = await window.JitsiMeetJS.createLocalTracks({
        devices: ['desktop'],
      });
      if (await discardCreatedTracksIfStale(mediaGeneration, screenshareTrack)) return;
    } catch (err) {
      console.error('Error starting screenshare:', err);
      return;
    }
    const desktopVideoTrack = screenshareTrack.find((stream: any) => stream?.type === 'video');
    const desktopAudioTrack = screenshareTrack.find((stream: any) => stream?.type === 'audio');
    if (desktopTrack) {
      await state.roomInstance.replaceTrack(desktopTrack, desktopVideoTrack);
    } else if (desktopVideoTrack) {
      await state.roomInstance.addTrack(desktopVideoTrack);
    }
    if (await discardCreatedTracksIfStale(mediaGeneration, screenshareTrack)) return;

    if (desktopVideoTrack) {
      desktopVideoTrack.on(window.JitsiMeetJS.events.track.LOCAL_TRACK_STOPPED, async () => {
        try {
          desktopVideoTrack
            .mute()
            .then(async () => {
              console.log('desktop remove success');
              if (localAudioTrack) {
                await localAudioTrack.setEffect(undefined);
              }
              if (desktopAudioTrack) {
                try {
                  desktopAudioTrack.dispose();
                } catch (e) {
                  console.log(e);
                }
              }
              setState((prev) => ({
                ...prev,
                isScreenShareEnabled: false,
                currentActiveScreenShareId: '',
                desktopAudioTrack: null,
                desktopVideoTrack: null,
              }));
              handleAlert({ text: 'Screen sharing has been stopped', type: 'info' });
            })
            .catch((err: string) => {
              console.error(err);
            });
        } catch (err) {
          console.log(err, 'stopping screenSharing err', err);
        }
      });
    }
    if (desktopAudioTrack) {
      desktopAudioTrack.on(window.JitsiMeetJS.events.track.LOCAL_TRACK_STOPPED, async () => {
        if (localAudioTrack !== null && localAudioTrack !== undefined) {
          await localAudioTrack.setEffect(undefined);
          if (desktopAudioTrack !== null) {
            desktopAudioTrack.dispose();
          }
        } else if (desktopAudioTrack !== null) {
          await state.roomInstance.replaceTrack(desktopAudioTrack, null);
        }
        setState((prev) => ({
          ...prev,
          isScreenShareEnabled: false,
          desktopAudioTrack: null,
        }));
      });
    }

    if (localAudioTrack) {
      if (desktopAudioTrack) {
        const mixerEffect = new AudioMixerEffect(desktopAudioTrack, window.JitsiMeetJS);
        localAudioTrack.setEffect(mixerEffect);
      }
    } else {
      if (desktopAudioTrack) {
        state.roomInstance.replaceTrack(null, desktopAudioTrack);
      }
    }
    setState((prev) => ({
      ...prev,
      desktopAudioTrack: desktopAudioTrack,
      desktopVideoTrack: desktopVideoTrack,
      isScreenShareEnabled: true,
    }));
    handleAlert({ text: 'You are now sharing your screen', type: 'info' });
  };

  // async function updateLocalAudioTrack(newId) {
  //   if (newId) {
  //     if (state.localAudioTrack) {
  //       state.localAudioTrack.dispose();
  //     }
  //     try {
  //       const newAudioTracks = await window.JitsiMeetJS.createLocalTracks({
  //         devices: ['audio'],
  //         micDeviceId: newId,
  //       });
  //       const refTrack = newAudioTracks.filter((track: any) => track.getType() === 'audio')[0];
  //       setLocalAudioTrack(refTrack);
  //     } catch (err) {
  //     }
  //   }
  // }

  const setLocalParticipantLanguage = useCallback(
    ({
      language = 'en',
      transcriptionLang = false,
      translationLang = true,
    }: {
      language: 'en';
      transcriptionLang: boolean;
      translationLang: boolean;
    }) => {
      const roomInstance = state.roomInstance;
      if (language) {
        if (transcriptionLang) {
          roomInstance?.setLocalParticipantProperty(
            'transcription_language',
            COUNTRY_CODES[language][1],
          );
        }
        if (translationLang) {
          roomInstance?.setLocalParticipantProperty(
            'translation_language',
            COUNTRY_CODES[language][0],
          );
        }
      }
    },
    [state.roomInstance],
  );

  const applyWhiteboardAction = useCallback((actionPayload: any) => {
    const parsedPayload = parseWhiteboardCommandPayload(actionPayload);
    if (!parsedPayload) return;

    setState((prev) => ({
      ...prev,
      whiteBoardState: parsedPayload,
    }));
  }, []);

  const initializingConferenceListeners = async (room: any) => {
    return new Promise((resolve) => {
      const whiteboardCommandListener = (payload: any, from: string) => {
        const parsedPayload = parseWhiteboardCommandPayload(payload, from);
        if (!parsedPayload) return;

        setState((prev) => ({
          ...prev,
          whiteBoardState: parsedPayload,
        }));
      };

      room.addCommandListener(WHITEBOARD_COMMAND, whiteboardCommandListener);
      room.on(window.JitsiMeetJS.events.conference.TRACK_ADDED, onTrackAdded);
      room.on(
        window.JitsiMeetJS.events.conference.RECORDER_STATE_CHANGED,
        (recorderSession: any, id: string = '') => {
          console.log('RECORDER_STATE_CHANGED', recorderSession, id);
          /* Recording is done in the browser now (no Jibri on this server), so
             a stray Jibri session must not clear the browser recording state. */
          if (browserRecorderRef.current || remoteRecorderRef.current) return;
          if (recorderSession) {
            let message = '';
            const error = recorderSession.getError();
            const id = recorderSession.getID();
            if (id) {
              updateRecordingSessionData(recorderSession);
            }
            if (error) {
              /* This switched on recorderSession, which is the session object and
                 never equal to an error constant, so every failure fell through to
                 the generic message. The recorder being absent altogether is the
                 case worth naming, since it is a deployment problem rather than
                 something the person pressing the button can fix. */
              switch (error) {
                case window.JitsiMeetJS.constants.recording.error.SERVICE_UNAVAILABLE:
                  message = 'Recording is unavailable — no recorder is connected to this server.';
                  break;
                case window.JitsiMeetJS.constants.recording.error.RESOURCE_CONSTRAINT:
                  message = 'Every recorder is busy right now. Please try again shortly.';
                  break;
                case window.JitsiMeetJS.constants.recording.error.UNEXPECTED_REQUEST:
                  message = 'This meeting is already being recorded.';
                  break;
                case window.JitsiMeetJS.constants.recording.error.POLICY_VIOLATION:
                  message = 'Recording is not permitted for this meeting.';
                  break;
                default:
                  message = 'Could not start recording. Please try again.';
                  break;
              }
              setState((prev) => ({ ...prev, recordingLoader: false, isActiveRecording: false }));
              console.error('Recording failed:', error, message);
              // Was only logged, so the button appeared to do nothing at all.
              handleAlert({ type: 'error', text: message });
            }
          }
        },
      );

      room.on(window.JitsiMeetJS.events.conference.TRACK_REMOVED, onTrackRemoved);
      room.on(window.JitsiMeetJS.events.conference.CONFERENCE_JOINED, async () => {
        const initialParticipantIds = new Set<string>(
          (room?.getParticipants?.() || [])
            .map((participant: any) => normalizeParticipantId(participant))
            .filter(Boolean),
        );
        const myParticipantId = normalizeParticipantId(room?.myUserId?.());
        if (myParticipantId) {
          initialParticipantIds.add(myParticipantId);
        }
        knownParticipantIdsRef.current = initialParticipantIds;
        joinToastReadyRef.current = true;

        setLocalParticipantLanguage({
          language: 'en',
          transcriptionLang: true,
          translationLang: true,
        });

        if (state.waitingScreenEnabled) {
          if (!state.isHost) {
            setState((prev) => ({ ...prev, waitingRoomJoined: true, isInConference: true }));
          } else {
            setState((prev) => ({
              ...prev,
              isRoomJoined: true,
              isHostJoined: true,
              hostID: room.myUserId(),
              isInConference: true,
            }));
          }
        }

        setState((prev) => ({
          ...prev,
          isRoomJoined: prev.isLobbyEnabled && prev.isHost ? true : prev.isRoomJoined,
          isHostJoined: prev.isLobbyEnabled && prev.isHost ? true : prev.isHostJoined,
          isLobbyJoined: prev.isHost ? false : prev.isLobbyEnabled,
          hostID: prev.isLobbyEnabled && prev.isHost ? room.myUserId() : prev.hostID,
          isInConference: true,
        }));

        if (!state.isLobbyEnabled && !state.waitingScreenEnabled) {
          setState((prev) => ({
            ...prev,
            isRoomJoined: true,
            isHostJoined: state.isHost ? true : prev.isHostJoined,
            isInConference: true,
          }));
          if (state.isHost) {
            setState((prev) => ({
              ...prev,
              hostID: room.myUserId(),
            }));
          }
        }
      });
      room.on(window.JitsiMeetJS.events.conference.USER_JOINED, async (id: string, user: any) => {
        console.log('USER_JOINED', user, id);
        const participantId = normalizeParticipantId(id);
        if (!participantId) {
          if (user?._displayName === 'Transcriber') {
            setState((prev) => ({
              ...prev,
              isTranscriberEnabled: true,
            }));
          }
          return;
        }

        const alreadyKnownParticipant = knownParticipantIdsRef.current.has(participantId);
        knownParticipantIdsRef.current.add(participantId);
        if (!joinToastReadyRef.current || alreadyKnownParticipant) {
          if (user?._displayName === 'Transcriber') {
            setState((prev) => ({
              ...prev,
              isTranscriberEnabled: true,
            }));
          }
          return;
        }

        const userDisplayName = user?.displayName || user?._displayName || 'User';
        const myUserId = normalizeParticipantId(room?.myUserId?.());
        if (
          myUserId &&
          participantId !== myUserId &&
          userDisplayName !== 'Transcriber' &&
          userDisplayName !== 'Recorder'
        ) {
          handleAlert({ text: `${userDisplayName} joined the meeting`, type: 'info' });
        }
        if (user?._displayName === 'Transcriber') {
          setState((prev) => ({
            ...prev,
            isTranscriberEnabled: true,
          }));
        }
      });

      room.on(window.JitsiMeetJS.events.conference.CONFERENCE_LEFT, () => {
        if (!room) {
          return;
        }
        joinToastReadyRef.current = false;
        knownParticipantIdsRef.current = new Set();
        try {
          room.removeCommandListener(WHITEBOARD_COMMAND, whiteboardCommandListener);
        } catch {
          room.removeCommandListener(WHITEBOARD_COMMAND);
        }
        setAudioLevels({});
        const connection = latestStateRef.current?.jitsiConnection;
        void (async () => {
          await cleanupLocalMediaTracks();
          try {
            await connection?.disconnect?.();
          } catch (error) {
            console.log('Error disconnecting after CONFERENCE_LEFT', error);
          }
          if (!isProviderMountedRef.current) return;
          setState((prev: any) => ({
            ...prev,
            roomCode: '',
            roomInstance: null,
            jitsiConnection: null,
            isRoomJoined: false,
            isLobbyJoined: false,
            waitingRoomJoined: false,
            cameraDeviceId: null,
            micDeviceId: null,
            isJitsiConnection: false,
            isInConference: false,
            remoteTracks: {},
            connectionQuality: {},
            whiteBoardState: {},
            isMeetingEnded: prev.isMeetingEnded?.value
              ? prev.isMeetingEnded
              : { value: true, reason: 'Meeting has ended.' },
          }));
        })();
      });
      room.on(window.JitsiMeetJS.events.conference.SUBJECT_CHANGED, (newSubject: string) => {
        setState((prev) => ({ ...prev, meetingName: newSubject }));
      });

      room.on(window.JitsiMeetJS.events.conference.USER_LEFT, (id: string, user: any) => {
        const participantId = normalizeParticipantId(id);
        const participantProperties = user?._properties;
        const isRecorder = participantProperties?.get?.('iAmRecorder') === 'true';
        const isKicked = participantProperties?.get?.('isKicked') === 'true';
        if (isRecorder) return;
        if (!participantId) return;

        setState((prev: any) => {
          const ids = new Set(prev?.participantsIds || []);
          ids.delete(participantId);

          const participantListing = Array.isArray(prev?.participantsListing)
            ? prev.participantsListing.filter(
                (participant: any) => participant?._id !== participantId,
              )
            : [];

          const currentActiveScreenShareId =
            prev?.currentActiveScreenShareId === participantId
              ? ''
              : prev?.currentActiveScreenShareId;

          const remoteTracks = { ...(prev?.remoteTracks || {}) };
          delete remoteTracks[participantId];

          const connectionQuality = { ...(prev?.connectionQuality || {}) };
          delete connectionQuality[participantId];

          const whiteBoardOwnerLeft =
            prev?.whiteBoardState?.isWhiteBoardopen &&
            normalizeParticipantId(prev?.whiteBoardState?.startedBy) === participantId;

          return {
            ...prev,
            participantsIds: ids,
            participantsListing: participantListing,
            remoteTracks,
            connectionQuality,
            roomAccessRequests: handleRemoveUserRequest(user, prev.roomAccessRequests),
            currentActiveScreenShareId: currentActiveScreenShareId,
            whiteBoardState: whiteBoardOwnerLeft
              ? { ...prev?.whiteBoardState, isWhiteBoardopen: false, updatedAt: Date.now() }
              : prev?.whiteBoardState,
          };
        });

        setAudioLevels((prev) => {
          if (!Object.prototype.hasOwnProperty.call(prev, participantId)) return prev;
          const next = { ...prev };
          delete next[participantId];
          return next;
        });

        const myUserId = normalizeParticipantId(room?.myUserId?.());
        const isJibri = typeof user?._statsID === 'string' && user?._statsID.includes('jibri');
        if (
          myUserId &&
          participantId !== myUserId &&
          !isJibri &&
          user?._displayName !== 'Transcriber'
        ) {
          handleAlert({
            text: isKicked
              ? `${user?._displayName ?? 'User'} has been kicked out of the meeting`
              : `${user?._displayName ?? 'User'} left the meeting`,
            type: 'info',
          });
        }
      });
      /* The JVB link dropping is not the same as leaving: lib-jitsi-meet keeps
         the conference object and reconnects on its own. Without these two the
         meeting simply freezes with no explanation, which reads as a crash. */
      room.on(window.JitsiMeetJS.events.conference.LOCK_STATE_CHANGED, (locked: boolean) => {
        setState((prev) => ({ ...prev, isRoomLocked: Boolean(locked) }));
      });

      room.on(window.JitsiMeetJS.events.conference.CONNECTION_INTERRUPTED, () => {
        console.warn('CONNECTION_INTERRUPTED');
        setState((prev) => ({ ...prev, isConnectionInterrupted: true }));
      });

      room.on(window.JitsiMeetJS.events.conference.CONNECTION_RESTORED, () => {
        console.warn('CONNECTION_RESTORED');
        setState((prev) => ({ ...prev, isConnectionInterrupted: false }));
      });

      room.on(window.JitsiMeetJS.events.conference.DOMINANT_SPEAKER_CHANGED, (id: string) => {
        console.log('DOMINANT_SPEAKER_CHANGED', id);
        setState((prev) => ({ ...prev, dominantSpeaker: id }));
      });

      room.on(window.JitsiMeetJS.events.conference.TRACK_MUTE_CHANGED, (track: any) => {
        console.log('track update ========>', track);
        if (track.isLocal()) {
          return;
        }

        const pId = track.getParticipantId();
        const trackType = track.getType();
        const videoType = track.videoType;

        setState((prev) => {
          const remoteTracks = { ...prev.remoteTracks };
          remoteTracks[pId] = {
            ...remoteTracks[pId],
            [videoType || trackType]: track,
          };

          const nextState: any = {
            ...prev,
            remoteTracks,
          };

          // If a remote desktop track is muted/stopped, clear the active screen share ID
          if (
            videoType === 'desktop' &&
            track.isMuted() &&
            prev.currentActiveScreenShareId === pId
          ) {
            nextState.currentActiveScreenShareId = '';
          } else if (videoType === 'desktop' && !track.isMuted()) {
            nextState.currentActiveScreenShareId = pId;
          }

          return nextState;
        });
      });
      room.on(
        window.JitsiMeetJS.events.conference.DISPLAY_NAME_CHANGED,
        (userID: string, displayName: string) => {
          console.log('DISPLAY_NAME_CHANGED', userID, displayName);
        },
      );

      const connectionQualityEvents = window?.JitsiMeetJS?.events?.connectionQuality;
      if (connectionQualityEvents?.LOCAL_STATS_UPDATED) {
        room.on(connectionQualityEvents.LOCAL_STATS_UPDATED, (stats: any) => {
          const localParticipantIdRaw = room?.myUserId?.();
          const localParticipantId = normalizeParticipantId(localParticipantIdRaw);
          if (!localParticipantId) return;
          updateParticipantConnectionQuality(localParticipantIdRaw, stats, 'local');
        });
      }
      if (connectionQualityEvents?.REMOTE_STATS_UPDATED) {
        room.on(connectionQualityEvents.REMOTE_STATS_UPDATED, (id: string, stats: any) => {
          const participantId = normalizeParticipantId(id);
          if (!participantId) return;
          updateParticipantConnectionQuality(id, stats, 'remote');
        });
      }

      if (window?.JitsiMeetJS?.events?.conference?.ENDPOINT_STATS_RECEIVED) {
        room.on(
          window.JitsiMeetJS.events.conference.ENDPOINT_STATS_RECEIVED,
          (idOrPayload: any, statsOrUndefined?: any) => {
            const participantId = normalizeParticipantId(idOrPayload);
            const stats =
              statsOrUndefined && typeof statsOrUndefined === 'object'
                ? statsOrUndefined
                : idOrPayload;

            if (!participantId || !stats || typeof stats !== 'object') return;
            updateParticipantConnectionQuality(idOrPayload, stats, 'endpoint');
          },
        );
      }
      room.on(
        window.JitsiMeetJS.events.conference.TRACK_AUDIO_LEVEL_CHANGED,
        (id: string, lvl: any) => {
          const participantId = normalizeParticipantId(id);
          if (!participantId || typeof lvl !== 'number' || Number.isNaN(lvl)) return;
          // Improved audio level calculation for better sensitivity
          // lvl is typically 0-1, we scale to 0-30 with better resolution
          const audioLevel = Math.min(30, Math.round(lvl * 100)); // More sensitive scaling
          setAudioLevels((prev) => {
            // Update only if there's a meaningful change (reduces re-renders)
            if (
              prev[participantId] !== undefined &&
              Math.abs(prev[participantId] - audioLevel) < 1
            ) {
              return prev;
            }
            return {
              ...prev,
              [participantId]: audioLevel,
            };
          });
        },
      );

      room.on(window.JitsiMeetJS.events.conference.KICKED, (id: string, reason: string) => {
        console.log('KICKED', id, reason);

        endMeetingForSelf(false, reason || 'You have been removed from the meeting.', false, true);

        // // Dispose of local tracks when kicked
        // setState((prev: any) => {
        //   if (prev.localVideoTrack) {
        //     prev.localVideoTrack.dispose();
        //   }
        //   if (prev.localAudioTrack) {
        //     prev.localAudioTrack.dispose();
        //   }
        //   return {
        //     ...prev,
        //     localVideoTrack: null,
        //     localAudioTrack: null,
        //     isMeetingEnded: {
        //       value: true,
        //       reason: reason || 'You have been removed from the meeting',
        //     },
        //   };
        // });

        // // Leave the room
        // if (room && room.isJoined()) {
        //   room.leave();
        // }
      });
      room.on(
        window.JitsiMeetJS.events.conference.PARTICIPANT_KICKED,
        (guiltyId: string, victimId: string, reason: string) => {
          console.log('PARTICIPANT_KICKED', { guiltyId, victimId, reason });

          // Check if the current user is the one being kicked
          if (victimId === room?.myUserId?.()) {
            void endMeetingForSelf(
              false,
              reason || 'You have been removed from the meeting.',
              false,
              true,
            );
          }
        },
      );
      room.on(
        window.JitsiMeetJS.events.conference.MESSAGE_RECEIVED,
        (id: string, msg: string, ts: string) => {
          console.log('MESSAGE_RECEIVED', id, msg, ts);

          // Check if message contains transcript URL
          if (msg.includes('Transcript will be saved in') && msg.includes('transcripts')) {
            // Extract URL from message: "Transcript will be saved in [URL]"
            const urlMatch = msg.match(/https:\/\/[^\s]+/);
            const transcriptUrl = urlMatch ? urlMatch[0] : '';

            if (transcriptUrl) {
              setState((prev) => ({
                ...prev,
                transcriptFileUrl: transcriptUrl,
              }));

              // Emit save-video-transcription event only once and only if user is HOST
              if (!transcriptionEmittedRef.current && socketEventsManager && state.isHost) {
                // socketEventsManager.emit('save-video-transcription', {
                //   doc: {
                //     fileUrl: transcriptUrl,
                //     meetingId: roomCode,
                //     timestamp: new Date().toISOString(),
                //   },
                // });
                transcriptionEmittedRef.current = true;
              }
            }
          }
        },
      );
      room.on(
        window.JitsiMeetJS.events.conference.PRIVATE_MESSAGE_RECEIVED,
        (id: string, text: string) => {
          console.log('PRIVATE_MESSAGE_RECEIVED', id, text);
        },
      );
      room.on(
        window.JitsiMeetJS.events.conference.ENDPOINT_MESSAGE_RECEIVED,
        async (participant: any, message: any) => {
          const { msg = '', type = '' } = message;
          /* Actions on someone else (mute, stop video, remove, make host,
             screen-share rules, lobby decisions) are requests each browser
             carries out on itself, so they were obeyed from anyone. Only a
             host's (or co-host's) request counts now. */
          const isLobbyDecision = type === 'LOBBY_APPROVED' && (msg === 'APPROVED' || msg === 'REJECTED');
          if ((HOST_ONLY_MESSAGE_TYPES.has(type) || isLobbyDecision) && !isHostParticipant(participant)) {
            console.warn(`Ignored "${type}" from a participant who is not a host`);
            return;
          }
          if (type === KICK_PREPARE_MESSAGE_TYPE) {
            try {
              if (room?.isJoined?.()) {
                room.setLocalParticipantProperty('isKicked', 'true');
              }

              const senderId = normalizeParticipantId(participant);
              if (senderId && room?.isJoined?.()) {
                room.sendEndpointMessage(senderId, {
                  type: KICK_PREPARE_ACK_MESSAGE_TYPE,
                  msg: 'READY',
                });
              }
            } catch (err) {
              console.log('Failed to set isKicked from endpoint message', err);
            }
            return;
          }
          if (type === 'LOBBY_APPROVED') {
            if (msg === 'APPROVED') {
              setState((prev) => ({
                ...prev,
                isRoomJoined: true,
                isLobbyJoined: false,
                isInConference: true,
              }));
              return;
            }

            if (msg === 'REJECTED') {
              endMeetingForSelf(
                false,
                'Host has denied your request to join the video meeting.',
                true,
              );
              return;
            }

            if (msg === 'REQUESTED') {
              setState((prev) => ({
                ...prev,
                roomAccessRequests: handleRoomReqUsers(participant, prev.roomAccessRequests),
                lobbyRequestNotification: participant,
              }));

              // Show browser notification to host when user requests to join from lobby
              if (state.isHost && document.visibilityState !== 'visible') {
                showPushNotification({
                  /* A meeting pop-up, not governed by My Account ›
                     Notifications: shows as it always has. */
                  category: 'meetings',
                  title: 'New Lobby Request',
                  body: `${participant._displayName || 'A participant'} is requesting to join the meeting`,
                  icon: mainSiteInfo?.fav_icon || mainSiteInfo?.small_logo,
                  onClick: () => {
                    window.focus();
                  },
                });
              }
              return;
            }
          }
          if (type === 'GROUP_CHAT') {
            setState((prev) => ({
              ...prev,
              chatList: chatRecievedListener(prev, message),
            }));
          }
          //   if (type === 'MESSAGE_READ') {
          //     setState((prev) => ({
          //       ...prev,
          //       chatList: messageReadListener(prev, message?.uId, participant?._id),
          //     }));
          //   }
          if (type === 'ASSIGN_HOST') {
            if (msg === 'ASSIGN') {
              if (room?.isJoined?.()) {
                room.setLocalParticipantProperty('isHost', `${true}`);
              }
              setState((prev) => ({
                ...prev,
                isHost: true,
                hostID: room.myUserId(),
              }));
              handleAlert({ type: 'success', text: `My role changed, new role: Host` });
            }
          }
          if (type === 'MUTE_SINGLE_MIC') {
            try {
              setState((prev: any) => {
                try {
                  prev.localAudioTrack.mute();
                  return {
                    ...prev,
                    isLocalAudioMuted: true,
                  };
                } catch (e) {
                  console.log(e);
                  return {
                    ...prev,
                    isLocalAudioMuted: false,
                  };
                }
              });
            } catch (e) {
              console.log(e);
            }
          }
          if (type === 'MUTE_SINGLE_CAM') {
            try {
              setState((prev) => {
                prev.localVideoTrack.mute();
                return { ...prev, isLocalVideoMuted: true };
              });
            } catch (e) {
              console.log(e);
              setState((prev) => ({
                ...prev,
                isLocalVideoMuted: false,
              }));
            }
          }
          if (type === 'MUTE_ALL_MIC') {
            try {
              setState((prev) => {
                prev.localAudioTrack.mute();
                return {
                  ...prev,
                  isLocalAudioMuted: true,
                };
              });
            } catch (e) {
              console.log(e);
              setState((prev) => ({
                ...prev,
                isLocalAudioMuted: false,
              }));
            }
          }
          if (type === 'EMOJI_REACTION') {
            try {
              setState((prev) => ({
                ...prev,
                emojiReactions: emojiReactionReceivedListener(prev, msg),
              }));
            } catch (e) {
              console.log(e);
            }
          }
          if (type === 'ALLOW_SCREENSHARE') {
            try {
              setState((prev) => ({
                ...prev,
                participantPermissions: {
                  ...prev.participantPermissions,
                  allowScreenshare: true,
                },
              }));
              if (room?.isJoined?.()) {
                room.setLocalParticipantProperty('ALLOW_SCREENSHARE', 'true');
              }
              handleAlert({ type: 'success', text: 'Screenshare permission granted!' });
            } catch (e) {
              console.log(e);
            }
          }
          if (type === 'FORBID_SCREENSHARE') {
            try {
              setState((prev) => ({
                ...prev,
                participantPermissions: {
                  ...prev.participantPermissions,
                  allowScreenshare: false,
                },
              }));
              if (room?.isJoined?.()) {
                room.setLocalParticipantProperty('ALLOW_SCREENSHARE', 'false');
              }
              handleAlert({ type: 'error', text: 'Screenshare permission revoked!' });
            } catch (e) {
              console.log(e);
            }
          }

          if (type === 'WHITEBOARD_ACTION') {
            applyWhiteboardAction(message?.action);
          }
        },
      );
      room.on(
        window.JitsiMeetJS.events.conference.PARTICIPANT_PROPERTY_CHANGED,
        async (user: any, key: string, old: string, newKey: string) => {
          const participantProperties = user?._properties;
          const isRecorder = participantProperties?.get?.('iAmRecorder') === 'true';
          console.log('PARTICIPANT_PROPERTY_CHANGED', user, user?._properties, old);
          const userId = user?._id;
          if (key === 'isHost' && newKey === 'true') {
            if (state.isHostJoined) {
              setState((prev) => ({
                ...prev,
                hostID: user?._id,
              }));
            } else {
              setState((prev) => ({
                ...prev,
                isHostJoined: true,
                hostID: user?._id,
              }));
            }
          }
          if (key === 'ISJOINED' && newKey === 'true' && !isRecorder) {
            setState((prev) => {
              const ids = new Set(prev.participantsIds);
              if (ids.has(userId)) return prev;
              ids.add(userId);
              return {
                ...prev,
                participantsIds: ids,
                participantsListing: [...prev.participantsListing, user],
              };
            });
          }
          if (key === 'SCREEN_SHARE_RESTRICTED') {
            const restricted = newKey === 'true';
            const senderIsHost = participantProperties?.get?.('isHost') === 'true';
            if (senderIsHost) {
              setState((prev) => ({ ...prev, isScreenShareRestricted: restricted }));
            }
          }
          if (key === 'HAND_RAISED') {
            setState((prev) => ({
              ...prev,
              remoteHandRaised: handleHandRaised(prev, user, newKey),
            }));
          }
          if (key === BROWSER_RECORDING_PROPERTY) {
            const recorderName =
              String(user?._displayName || user?.getDisplayName?.() || '').trim() || 'Someone';
            if (newKey === 'on') {
              remoteRecorderRef.current = { id: userId, name: recorderName };
              isActiveRecordingRef.current = true;
              setState((prev) => ({ ...prev, isActiveRecording: true }));
              if (old !== 'on') {
                handleAlert({ text: `${recorderName} started recording`, type: 'success' });
              }
            } else if (remoteRecorderRef.current?.id === userId) {
              remoteRecorderRef.current = null;
              if (!browserRecorderRef.current) {
                isActiveRecordingRef.current = false;
                setState((prev) => ({ ...prev, isActiveRecording: false, recordingTime: 0 }));
              }
              handleAlert({ text: `${recorderName} stopped recording`, type: 'success' });
            }
          }
        },
      );
      /* A recorder who drops out (tab closed, network) never sends 'off'. */
      room.on(window.JitsiMeetJS.events.conference.USER_LEFT, (id: string) => {
        if (!remoteRecorderRef.current || remoteRecorderRef.current.id !== id) return;
        remoteRecorderRef.current = null;
        if (!browserRecorderRef.current) {
          isActiveRecordingRef.current = false;
          setState((prev) => ({ ...prev, isActiveRecording: false, recordingTime: 0 }));
        }
      });

      setState((prev) => {
        room.setDisplayName(prev.userName);
        return prev;
      });
      resolve({ success: true });
    });
  };

  const muteParticipantMic = useCallback(
    (id = '') => {
      console.log(id, state.roomInstance);

      if (state.roomInstance && state.roomInstance.isJoined() && id) {
        try {
          state.roomInstance.sendMessage({ type: 'MUTE_SINGLE_MIC' }, id);
        } catch (err) {
          console.log(err);
        }
      }
    },
    [state.roomInstance, state.isRoomJoined],
  );
  const muteParticipantCam = useCallback(
    (id = '') => {
      if (state.roomInstance && state.roomInstance.isJoined() && id) {
        try {
          state.roomInstance.sendMessage({ type: 'MUTE_SINGLE_CAM' }, id);
        } catch (err) {
          console.log(err);
        }
      }
    },
    [state.roomInstance],
  );

  /* Mute every other participant at once. Each client already listens for
     MUTE_ALL_MIC and mutes its own track, so this only has to fan the message
     out; the host is not in participantsIds and so stays unmuted, which is the
     behaviour people expect from "mute everyone". */
  const muteEveryone = useCallback(() => {
    if (!state.roomInstance || !state.roomInstance.isJoined()) return;

    const ids = Array.from(state.participantsIds || []);
    if (!ids.length) {
      handleAlert({ type: 'info', text: 'There is nobody else in the meeting to mute' });
      return;
    }

    let sent = 0;
    ids.forEach((id) => {
      try {
        state.roomInstance.sendMessage({ type: 'MUTE_ALL_MIC' }, id);
        sent += 1;
      } catch (err) {
        console.error('Failed to send MUTE_ALL_MIC', id, err);
      }
    });

    if (sent) {
      handleAlert({
        type: 'success',
        text: `Muted ${sent} participant${sent === 1 ? '' : 's'}`,
      });
    } else {
      handleAlert({ type: 'error', text: 'Could not mute participants. Please try again.' });
    }
  }, [state.roomInstance, state.participantsIds]);

  /* The ASSIGN_HOST receiver was already written and working - it sets the
     recipient's isHost property and flips their local role - but nothing ever
     sent the message. This is the missing half. */
  const assignCoHost = useCallback(
    (id = '') => {
      if (!state.roomInstance || !state.roomInstance.isJoined?.() || !id) return;

      try {
        state.roomInstance.sendMessage({ type: 'ASSIGN_HOST', msg: 'ASSIGN' }, id);
        handleAlert({
          type: 'success',
          text: 'Co-host added. They can admit people from the lobby and manage the meeting.',
        });
      } catch (err) {
        console.error('Failed to send ASSIGN_HOST', id, err);
        handleAlert({ type: 'error', text: 'Could not add a co-host. Please try again.' });
      }
    },
    [state.roomInstance],
  );

  /* Applied immediately as well as stored, so the change is visible without
     waiting for the next participant join to re-run the ladder. */
  const setVideoQualityPreference = useCallback(
    (preference: VideoQualityPreference) => {
      setState((prev) => ({ ...prev, videoQualityPreference: preference }));

      const room = state.roomInstance;
      if (!room || !room.isJoined?.()) return;

      if (preference === 'auto') {
        handleAlert({ type: 'success', text: 'Video quality set to automatic.' });
        return;
      }

      const height = VIDEO_QUALITY_HEIGHTS[preference];
      try {
        if (room.getLocalTracks().some((t: any) => t.getType() === 'video')) {
          room.setSenderVideoConstraint(height);
        }
        room.setReceiverVideoConstraint(height);
        setState((prev) => ({ ...prev, currentMaxFrameHeight: height }));
        handleAlert({ type: 'success', text: `Video quality set to ${height}p.` });
      } catch (err) {
        console.error('Failed to set video quality', err);
        handleAlert({ type: 'error', text: 'Could not change video quality.' });
      }
    },
    [state.roomInstance],
  );

  const toggleSelfView = useCallback(() => {
    setState((prev) => ({ ...prev, isSelfViewHidden: !prev.isSelfViewHidden }));
  }, []);

  /* XMPP has no "locked" flag of its own - a locked room is one with a password.
     Locking with a secret nobody was given is therefore how "nobody else may
     join" is expressed. The meeting password used at the green room is checked
     by our own API and never reaches Prosody, so this cannot collide with it.

     room.lock() rejects unless the caller is the XMPP moderator, and our isHost
     is an app-level flag rather than a token claim, so the two can disagree.
     The rejection is surfaced verbatim rather than swallowed. */
  const toggleRoomLock = useCallback(async () => {
    const room = state.roomInstance;
    if (!room || !room.isJoined?.()) return;

    const nextLocked = !state.isRoomLocked;

    try {
      if (nextLocked) {
        const secret = `lk-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
        await room.lock(secret);
      } else {
        await room.unlock();
      }

      setState((prev) => ({ ...prev, isRoomLocked: nextLocked }));
      handleAlert({
        type: 'success',
        text: nextLocked
          ? 'Meeting locked. Nobody new can join.'
          : 'Meeting unlocked. People can join again.',
      });
    } catch (err: any) {
      const reason = String(err?.message || err || '');
      handleAlert({
        type: 'error',
        text: reason.toLowerCase().includes('moderator')
          ? 'Only the meeting moderator can lock this meeting.'
          : 'Could not change the meeting lock. Please try again.',
      });
    }
  }, [state.roomInstance, state.isRoomLocked]);

  /* Announced as a participant property so it survives late joiners: anyone
     arriving reads the host's current value off the roster rather than needing
     to have been present when it was set. */
  const toggleScreenShareRestriction = useCallback(() => {
    const room = state.roomInstance;
    if (!room || !room.isJoined?.()) return;

    const next = !state.isScreenShareRestricted;
    try {
      room.setLocalParticipantProperty('SCREEN_SHARE_RESTRICTED', `${next}`);
      setState((prev) => ({ ...prev, isScreenShareRestricted: next }));
      handleAlert({
        type: 'success',
        text: next ? 'Only you can share the screen now.' : 'Anyone can share the screen now.',
      });
    } catch (err) {
      console.error('Failed to set SCREEN_SHARE_RESTRICTED', err);
      handleAlert({ type: 'error', text: 'Could not change screen sharing. Please try again.' });
    }
  }, [state.roomInstance, state.isScreenShareRestricted]);

  const initConference = useCallback(
    async (subject: string, options?: { withVideo?: boolean }) => {
      let room: any;
      const mediaGeneration = mediaGenerationRef.current;
      try {
        if (typeof options?.withVideo === 'boolean') {
          const shouldMuteVideo = !options.withVideo;
          const shouldMuteAudio = false;
          initialVideoTrackEnabledRef.current = options.withVideo;
          preJoinVideoMutedRef.current = shouldMuteVideo;
          preJoinAudioMutedRef.current = shouldMuteAudio;
          setState((prev: any) => ({
            ...prev,
            isLocalVideoMuted: shouldMuteVideo,
            isLocalAudioMuted: shouldMuteAudio,
            isAVVideoMuted: shouldMuteVideo,
            isAVAudioMuted: shouldMuteAudio,
            isVideoCall: options.withVideo,
          }));
        }

        if (
          !state.jitsiConnection ||
          typeof state.jitsiConnection.initJitsiConference !== 'function'
        ) {
          /* This returned silently, which is what "I press Join and nothing
             happens" was: the button is enabled off the app's presence socket,
             but joining needs the XMPP connection, and the two are not the same
             thing. The caller now hears about it and so does the person. */
          console.warn('Jitsi connection not ready yet. Skipping join attempt.', {
            roomCode,
            hasConnection: Boolean(state.jitsiConnection),
            isJitsiConnection: state.isJitsiConnection,
          });
          handleAlert({
            type: 'error',
            text: 'Not connected to the meeting server yet. Wait a moment and try again, or reload.',
          });
          return false;
        }
        // room = state.jitsiConnection.initJitsiConference(roomCode, config);
        room = state.jitsiConnection.initJitsiConference(
          `${getEnv()?.VITE_APP_SLUG}_${roomCode}`,
          config,
        );
        console.log('JITSI CONFERENCE', `${getEnv()?.VITE_APP_SLUG}_${roomCode}`, config);
        joinToastReadyRef.current = false;
        knownParticipantIdsRef.current = new Set();
        if (room?.setLocalParticipantProperty) {
          room.setLocalParticipantProperty('isHost', `${state.isHost}`);

          room.setLocalParticipantProperty('isMember', state?.isMember?.toString());
        }
        await initializingConferenceListeners(room);
        if (
          mediaGeneration !== mediaGenerationRef.current ||
          !isProviderMountedRef.current ||
          latestStateRef.current?.roomCode !== roomCode
        ) {
          try {
            if (room?.isJoined?.()) await room.leave();
          } catch {
            // The conference was invalidated before it finished joining.
          }
          return false;
        }
        if (room) {
          room.join();
          // Emit nats-meet-invite-accept — same as connect-web after conference.join()
          handleMeetAccept({
            chatId: roomCode,
            userID: meetingActorUuid,
            jid: room.myUserId(),
          });
          if (subject && room) {
            try {
              room.setSubject(subject);
            } catch (e) {
              console.error('setting meet topic', e);
            }
          }
          setState((prev) => ({
            ...prev,
            roomInstance: room,
            userID: room.myUserId(),
          }));
          return true;
        }
        return false;
      } catch (err) {
        console.error('Joining conference error', err);
        handleAlert({
          type: 'error',
          text: 'Could not join the meeting. Please try again, or reload the page.',
        });
        return false;
      }
    },
    [
      handleMeetAccept,
      meetingActorUuid,
      roomCode,
      state.isJitsiConnection,
      state.jitsiConnection,
      state.isHost,
      state.isMember,
    ],
  );

  const sendChatMessage = useCallback(
    ({ personal = false, msg = '', id = '' }: { personal: boolean; msg: string; id: string }) => {
      return new Promise((resolve, reject) => {
        if (personal && !id) {
          reject(
            new Error(
              "'For sending personal message please give user id of participant you want to send message to.'",
            ),
          );
        }
        if (!personal && !id) {
          const msgObj = {
            type: 'GROUP_CHAT',
            uId: 'id' + Math.random().toString(16).slice(2),
            msg: msg,
            senderId: state.roomInstance.myUserId(),
            receivers: Array.from(state.participantsIds),
            readers: [],
            timestamp: moment().utc().format('YYYY-MM-DD HH:mm:ss'),
            user_name: state.userName,
          };
          setState((prev) => ({
            ...prev,
            chatList: chatRecievedListener(prev, msgObj),
          }));
          Array.from(state.participantsIds).forEach((id) => {
            state.roomInstance.sendMessage(msgObj, id);
          });
        }
        resolve({ success: true });
      });
    },
    [state.roomInstance],
  );

  const sendHandRaisedEvent = useCallback(() => {
    if (state.roomInstance && state.roomInstance.isJoined()) {
      try {
        state.roomInstance.setLocalParticipantProperty('HAND_RAISED', `${!state.isHandRaised}`);
        setState((prev) => ({ ...prev, isHandRaised: !prev.isHandRaised }));
      } catch (err) {
        console.log(err);
      }
    }
  }, [state.roomInstance, state.isHandRaised]);

  const sendEmojiReaction = useCallback(
    (reactionString = '') => {
      const msgObj = {
        type: 'EMOJI_REACTION',
        uId: 'id' + Math.random().toString(16).slice(2),
        msg: reactionString,
        senderId: state.roomInstance.myUserId(),
        receivers: Array.from(state.participantsIds),
        readers: [],
        timestamp: moment().utc().format('YYYY-MM-DD HH:mm:ss'),
        user_name: state.userName,
      };

      setState((prev) => ({
        ...prev,
        emojiReactions: emojiReactionReceivedListener(prev, msgObj),
      }));

      Array.from(state.participantsIds).forEach((id) => {
        state.roomInstance.sendEndpointMessage(id, {
          type: 'EMOJI_REACTION',
          msg: reactionString,
        });
      });
    },
    [state.participantsIds?.size, state.roomInstance],
  );

  /*
   * Recording happens in this browser (services/jitsi/browser-recorder): the
   * deployment has no Jibri, so room.startRecording() always failed with
   * item-not-found. Stopping waits for the file and starts the upload to
   * Recordings; the upload carries on in the background while the page is
   * open (the page warns before closing meanwhile).
   */
  const requestRecordingStop = useCallback(
    async ({ waitForRecorderOff = false }: { waitForRecorderOff?: boolean } = {}) => {
      const active = browserRecorderRef.current;
      if (!active) {
        const other = remoteRecorderRef.current;
        if (other && !waitForRecorderOff) {
          handleAlert({
            type: 'info',
            text: `${other.name} is recording from their browser; only they can stop it.`,
          });
        }
        setState((prev) => ({ ...prev, recordingLoader: false }));
        return false;
      }

      if (!active.stopping) {
        setState((prev) => ({ ...prev, recordingLoader: true }));
        active.stopping = (async () => {
          const result = await active.recorder.stop();
          browserRecorderRef.current = null;
          try {
            latestStateRef.current?.roomInstance?.setLocalParticipantProperty?.(
              BROWSER_RECORDING_PROPERTY,
              'off',
            );
          } catch (err) {
            console.warn('Could not clear the recording flag', err);
          }
          const someoneElseRecording = Boolean(remoteRecorderRef.current);
          isActiveRecordingRef.current = someoneElseRecording;
          setState((prev) => ({
            ...prev,
            recordingLoader: false,
            isActiveRecording: someoneElseRecording,
            activeRecorderSessionId: '',
            recordingTime: 0,
          }));
          localStorage.removeItem('activeRecorderSessionId');
          /* Kicked off, not awaited: it holds the page open itself, so the
             recording-time hold can be released right after. */
          void uploadMeetingRecording({
            blob: result.blob,
            meetCode: active.meetCode,
            companyUuid: active.companyUuid,
            durationSeconds: result.durationSeconds,
            startedAt: active.startedAt,
          });
          active.releasePage();
        })();
      }

      await active.stopping;
      return true;
    },
    [],
  );
  requestRecordingStopRef.current = () => requestRecordingStop();

  /* Every way out of the room (leave, end, kick, the meeting ended elsewhere,
     a dropped conference) resets the room state; if a recording is still
     running then, finish it and upload it with the code taken at start. */
  const wasRoomJoinedRef = useRef(false);
  useEffect(() => {
    const joined = Boolean(state.isRoomJoined && roomCode);
    if (wasRoomJoinedRef.current && !joined && browserRecorderRef.current) {
      void requestRecordingStop({ waitForRecorderOff: true });
    }
    wasRoomJoinedRef.current = joined;
  }, [state.isRoomJoined, roomCode, requestRecordingStop]);

  const startRecording = useCallback(async () => {
    const room = latestStateRef.current?.roomInstance;
    if (!room || !room.isJoined?.()) {
      return { status: 'error', message: 'Join the meeting before recording.' };
    }
    if (browserRecorderRef.current) {
      return { status: 'success' };
    }
    if (!isBrowserRecordingSupported()) {
      return {
        status: 'error',
        message: 'This browser cannot record meetings. Please update it or use another browser.',
      };
    }
    const meetCode = String(latestStateRef.current?.roomCode || '');
    const companyUuid = String(user?.company_info?.uuid || (user as any)?.company_uuid || '');

    setState((prev) => ({ ...prev, recordingLoader: true }));
    const recorder = new BrowserMeetingRecorder({
      getSources: () => buildRecordingSources(latestStateRef.current),
      getMicTrack: () => getLocalMicTrack(latestStateRef.current?.localAudioTrack),
      // The recorder failed on its own: save what it has like a normal stop.
      onEnded: () => {
        void requestRecordingStopRef.current?.();
      },
    });

    try {
      await recorder.start();
    } catch (err: any) {
      setState((prev) => ({ ...prev, recordingLoader: false }));
      console.error('Could not start the browser recording', err);
      return {
        status: 'error',
        message: err?.message ? `Could not start recording: ${err.message}` : 'Could not start recording.',
        data: err,
      };
    }

    const sessionId = `browser-${Date.now()}`;
    browserRecorderRef.current = {
      recorder,
      sessionId,
      startedAt: new Date(),
      meetCode,
      companyUuid,
      releasePage: holdPageOpen(),
    };
    isActiveRecordingRef.current = true;
    activeRecorderSessionIdRef.current = sessionId;
    try {
      room.setLocalParticipantProperty?.(BROWSER_RECORDING_PROPERTY, 'on');
    } catch (err) {
      console.warn('Could not announce the recording to participants', err);
    }
    setState((prev) => ({
      ...prev,
      recordingLoader: false,
      isActiveRecording: true,
      activeRecorderSessionId: sessionId,
    }));
    handleAlert({
      type: 'success',
      text: 'Recording started. Keep this page open until it has been saved.',
    });
    return { status: 'success' };
  }, [user]);

  const stopRecording = useCallback(() => {
    void requestRecordingStop();
  }, [requestRecordingStop]);

  const endMeetingForSelf = useCallback(
    async (withNavigate = true, reason = '', isGoHome = false, isKicked = false) => {
      try {
        /* Leaving while recording: finish the file and start its upload
           before the room goes away. */
        if (browserRecorderRef.current) {
          await requestRecordingStop({ waitForRecorderOff: true });
        }
        if (state.isScreenShareEnabled) {
          await disableScreenShare();
        }

        if (state.roomInstance) {
          if (state.roomInstance.isJoined()) {
            if (isKicked) {
              state.roomInstance?.setLocalParticipantProperty?.('isKicked', 'true');
            }
            await state.roomInstance.leave().catch((err: any) => {
              console.log('Error leaving room instance', err);
            });
          }
        }
      } catch (err) {
        console.log({ err });
      } finally {
        await cleanupLocalMediaTracks();
        setAudioLevels({});

        try {
          await state.jitsiConnection?.disconnect?.();
        } catch (connectionErr) {
          console.log('Error disconnecting Jitsi connection', connectionErr);
        }

        if (withNavigate) {
          window.close();
        }
        if (isGoHome) {
          handleAlert({ text: reason || 'You have been removed from the meeting', type: 'error' });
          navigate(getMeetingExitRoute());
        }
        /* A host used to be sent away here, so they never saw the rating and
           feedback screen; everyone now lands on it (its Skip/Done leave). */
        setState((prev) => ({
          ...prev,
          roomCode: '',
          roomInstance: null,
          jitsiConnection: null,
          isRoomJoined: false,
          isLobbyJoined: false,
          waitingRoomJoined: false,
          isJitsiConnection: false,
          isMeetingEnded: { value: true, reason: reason },
          participantsIds: new Set(),
          participantsListing: [],
          remoteTracks: {},
          connectionQuality: {},
          isInConference: false,
        }));
      }
    },
    [
      disableScreenShare,
      cleanupLocalMediaTracks,
      getMeetingExitRoute,
      navigate,
      requestRecordingStop,
      state.isScreenShareEnabled,
      state.jitsiConnection,
      state.roomInstance,
    ],
  );

  const kickParticipant = useCallback(
    (id: string, reason: string = '') => {
      if (state.roomInstance && state.roomInstance.isJoined()) {
        const room = state.roomInstance;
        let hasKicked = false;

        const finalizeKick = () => {
          if (hasKicked) return;
          hasKicked = true;
          if (room && room.isJoined()) {
            room.kickParticipant(id, reason);
          }
        };

        const ackListener = (fromParticipant: any, ackMessage: any) => {
          const fromParticipantId = normalizeParticipantId(fromParticipant);
          const targetId = normalizeParticipantId(id);
          if (
            ackMessage?.type === KICK_PREPARE_ACK_MESSAGE_TYPE &&
            fromParticipantId &&
            targetId &&
            fromParticipantId === targetId
          ) {
            try {
              room.off(window.JitsiMeetJS.events.conference.ENDPOINT_MESSAGE_RECEIVED, ackListener);
            } catch (err) {
              console.log('Failed to remove pre-kick ack listener', err);
            }
            finalizeKick();
          }
        };

        room.on(window.JitsiMeetJS.events.conference.ENDPOINT_MESSAGE_RECEIVED, ackListener);

        try {
          room.sendEndpointMessage(id, { type: KICK_PREPARE_MESSAGE_TYPE, msg: reason || '' });
        } catch (err) {
          console.log('Failed to send pre-kick message', err);
        }

        window.setTimeout(() => {
          try {
            room.off(window.JitsiMeetJS.events.conference.ENDPOINT_MESSAGE_RECEIVED, ackListener);
          } catch (err) {
            console.log('Failed to cleanup pre-kick ack listener', err);
          }
          finalizeKick();
        }, KICK_PREPARE_DELAY_MS);
      }
    },
    [state.roomInstance],
  );

  const endMeetingForAll = useCallback(
    async (reason: string = '') => {
      try {
        if (state?.roomInstance && state?.roomInstance?.isJoined()) {
          /* Stops this browser's recording and waits for the file and the
             start of its upload before everyone is removed. */
          if (browserRecorderRef.current) {
            await requestRecordingStop({ waitForRecorderOff: true });
          }

          for (let index = 0; index < state?.roomInstance?.getParticipants()?.length; index++) {
            const participant = state?.roomInstance?.getParticipants()[index];
            kickParticipant(participant?._id, reason || 'ALL');
          }
          await new Promise((resolve) => {
            window.setTimeout(resolve, KICK_PREPARE_DELAY_MS + 100);
          });
          await state?.roomInstance?.leave().catch((err: any) => {
            console.log('Error leaving room instance for all', err);
          });
        }
      } catch (err: any) {
        console.log(err);
        window.close();
        return;
      } finally {
        await cleanupLocalMediaTracks();
        setAudioLevels({});

        try {
          await state.jitsiConnection?.disconnect?.();
        } catch (connectionErr) {
          console.log('Error disconnecting Jitsi connection', connectionErr);
        }

        setState((prev) => ({
          ...prev,
          roomCode: '',
          roomInstance: null,
          jitsiConnection: null,
          isRoomJoined: false,
          isLobbyJoined: false,
          waitingRoomJoined: false,
          isJitsiConnection: false,
          isMeetingEnded: { value: true, reason: reason },
          participantsIds: new Set(),
          participantsListing: [],
          remoteTracks: {},
          connectionQuality: {},
          isInConference: false,
        }));
      }
    },
    [
      cleanupLocalMediaTracks,
      getMeetingExitRoute,
      kickParticipant,
      navigate,
      requestRecordingStop,
      state?.roomInstance,
      state.jitsiConnection,
    ],
  );

  async function joinMeetHandler(subject: string, options?: { withVideo?: boolean }) {
    return Boolean(await initConference(subject, options));
  }

  // Simplified endMeeting for AV call components (backward compat with AvCallJitsiContext)
  const endMeeting = useCallback(
    async (withNavigate = false, reason = '') => {
      try {
        if (state.roomInstance && state.roomInstance.isJoined()) {
          await state.roomInstance.leave().then(() => {
            closeAvCallModal();
          });
        }
      } catch (err) {
        console.log({ err });
      } finally {
        await cleanupLocalMediaTracks();
        setAudioLevels({});

        try {
          await state.jitsiConnection?.disconnect?.();
        } catch (connectionErr) {
          console.log('Error disconnecting Jitsi connection', connectionErr);
        }

        setState((prev: any) => ({
          ...prev,
          roomCode: '',
          isRoomJoined: false,
          isLobbyJoined: false,
          waitingRoomJoined: false,
          localAudioTrack: null,
          localVideoTrack: null,
          cameraDeviceId: '',
          micDeviceId: '',
          isJitsiConnection: false,
          isInConference: false,
          roomInstance: null,
          jitsiConnection: null,
          isMeetingEnded: { value: true, reason: reason },
          participantsIds: new Set(),
          participantsListing: [],
          remoteTracks: {},
          connectionQuality: {},
        }));

        if (withNavigate && state?.isHost) {
          navigate(getMeetingExitRoute());
        }
      }
    },
    [
      cleanupLocalMediaTracks,
      getMeetingExitRoute,
      navigate,
      state.roomInstance,
      state.jitsiConnection,
    ],
  );

  const normalizeLanguageCode = (language: string = '') =>
    language.split(/[-_]/)[0]?.trim().toLowerCase();

  const updateSubtitleMessage = useCallback((newSubtitleMessage: any) => {
    setState((prev: any) => {
      const subtitlesData = [...(prev.subtitlesData || [])];
      const index = subtitlesData.findIndex(
        (msg: any) => msg?.participant === newSubtitleMessage?.participant,
      );
      if (index !== -1) {
        subtitlesData[index] = newSubtitleMessage;
      } else {
        subtitlesData.push(newSubtitleMessage);
      }

      return {
        ...prev,
        subtitlesData,
      };
    });
  }, []);

  const subtitlesListener = useCallback(
    (_participant: any, data: any) => {
      if (!data?.type) return;

      const selectedLanguage = subtitleLanguageRef.current || 'en';
      const selectedLanguageBase = normalizeLanguageCode(
        COUNTRY_CODES[selectedLanguage]?.[0] || 'en',
      );
      const dataLanguageBase = normalizeLanguageCode(data?.language || '');
      const isTranslationResult = data?.type === JSON_TYPE_TRANSLATION_RESULT;
      const isTranscriptionResult = data?.type === JSON_TYPE_TRANSCRIPTION_RESULT;

      if (isTranslationResult && dataLanguageBase === selectedLanguageBase) {
        updateSubtitleMessage({
          participant: data?.participant?.id,
          username: data?.participant?.name,
          message_id: data?.message_id,
          text: data?.text || '',
          language: data?.language,
          timestamp: data?.timestamp,
        });
        return;
      }

      if (!isTranscriptionResult || dataLanguageBase !== selectedLanguageBase) {
        return;
      }

      if (Number(data?.stability || 0) <= STABLE_SUBTITLE_FACTOR) {
        return;
      }

      const transcriptText = data?.transcript?.[0]?.text || '';
      updateSubtitleMessage({
        participant: data?.participant?.id,
        username: data?.participant?.name,
        message_id: data?.message_id,
        text: transcriptText,
        language: data?.language,
        timestamp: data?.timestamp,
      });
    },
    [updateSubtitleMessage],
  );

  const setLocalParticipantSubtitleLanguage = useCallback(
    (language: SubtitleLanguage = 'en') => {
      const roomInstance = state.roomInstance;
      const languageCodes = COUNTRY_CODES[language] || COUNTRY_CODES.en;
      roomInstance?.setLocalParticipantProperty(P_NAME_TRANSCRIPTION_LANGUAGE, languageCodes[1]);
      roomInstance?.setLocalParticipantProperty(P_NAME_TRANSLATION_LANGUAGE, languageCodes[0]);
    },
    [state.roomInstance],
  );

  const requestSubtitlesChange = useCallback(
    (enabled: boolean, language: SubtitleLanguage = 'en') => {
      const roomInstance = state.roomInstance;
      if (!roomInstance) return;

      if (!enabled) {
        if (roomInstance?.isJoined?.()) {
          roomInstance.setLocalParticipantProperty(P_NAME_REQUESTING_TRANSCRIPTION, false);
        }
        return;
      }

      setLocalParticipantSubtitleLanguage(language);

      if (
        roomInstance.getTranscriptionStatus() ===
        window.JitsiMeetJS.constants.transcriptionStatus.OFF
      ) {
        const randomDelay = Math.floor(Math.random() * 1500) + 500;
        setTimeout(() => {
          const isStillOff =
            roomInstance?.getTranscriptionStatus() ===
            window.JitsiMeetJS.constants.transcriptionStatus.OFF;

          if (!isStillOff) {
            roomInstance?.setLocalParticipantProperty(P_NAME_REQUESTING_TRANSCRIPTION, true);
            return;
          }

          const alreadyRequested = (roomInstance?.getParticipants?.() || []).some(
            (participant: any) => {
              const requestedValue = participant?.getProperty?.(P_NAME_REQUESTING_TRANSCRIPTION);
              return requestedValue === true || requestedValue === 'true';
            },
          );

          roomInstance?.setLocalParticipantProperty(P_NAME_REQUESTING_TRANSCRIPTION, true);
          if (!alreadyRequested) {
            roomInstance?.dial(TRANSCRIBER_DIAL_NUMBER).catch((error: any) => {
              console.error('Error dialing', error, 'FAILED TO START TRANSCRIPTION');
            });
          }
        }, randomDelay);
        return;
      }

      if (roomInstance?.isJoined?.()) {
        roomInstance.setLocalParticipantProperty(P_NAME_REQUESTING_TRANSCRIPTION, true);
      }
    },
    [setLocalParticipantSubtitleLanguage, state.roomInstance],
  );

  const enableSubtitles = useCallback(
    (language: SubtitleLanguage = 'en') => {
      const roomInstance = state.roomInstance;
      if (!roomInstance) return;

      subtitleLanguageRef.current = language;
      if (roomCode) {
        updateMeetingSubtitleLanguage(roomCode, language);
        updateMeetingSubtitleEnabled(roomCode, true);
      }
      setState((prev) => ({
        ...prev,
        subtitleLanguage: language,
        isUserSubtitlesOn: true,
      }));

      requestSubtitlesChange(true, language);
      roomInstance.off(
        window.JitsiMeetJS.events.conference.ENDPOINT_MESSAGE_RECEIVED,
        subtitlesListener,
      );
      roomInstance.on(
        window.JitsiMeetJS.events.conference.ENDPOINT_MESSAGE_RECEIVED,
        subtitlesListener,
      );
    },
    [
      requestSubtitlesChange,
      roomCode,
      state.roomInstance,
      subtitlesListener,
      updateMeetingSubtitleLanguage,
      updateMeetingSubtitleEnabled,
    ],
  );

  const disableSubtitles = useCallback(() => {
    const roomInstance = state.roomInstance;
    if (!roomInstance) return;

    requestSubtitlesChange(false);
    roomInstance.off(
      window.JitsiMeetJS.events.conference.ENDPOINT_MESSAGE_RECEIVED,
      subtitlesListener,
    );

    setState((prev) => ({
      ...prev,
      isUserSubtitlesOn: false,
    }));
    if (roomCode) {
      updateMeetingSubtitleEnabled(roomCode, false);
    }
  }, [
    requestSubtitlesChange,
    roomCode,
    state.roomInstance,
    subtitlesListener,
    updateMeetingSubtitleEnabled,
  ]);

  const enableTranscription = useCallback(() => {
    enableSubtitles('en');
    setState((prev) => ({
      ...prev,
      isUserTranscriptionOn: true,
    }));
  }, [enableSubtitles]);

  const disableTranscription = useCallback(() => {
    disableSubtitles();
    setState((prev) => ({
      ...prev,
      isUserTranscriptionOn: false,
    }));
  }, [disableSubtitles]);

  const handleWhiteBoard = useCallback(
    (payload: any) => {
      const roomInstance = state.roomInstance;
      if (!roomInstance || !roomInstance.isJoined()) return;

      if (
        payload?.isWhiteBoardopen &&
        (state.isScreenShareEnabled || state.currentActiveScreenShareId)
      ) {
        handleAlert({ text: 'Cannot open whiteboard while screen is being shared', type: 'error' });
        return;
      }

      const actionPayload = {
        ...payload,
        startedBy:
          normalizeParticipantId(payload?.startedBy || roomInstance.myUserId?.()) ||
          payload?.startedBy ||
          '',
        startedByName: payload?.startedByName || state.userName || '',
        updatedAt: Date.now(),
      };

      try {
        roomInstance.sendCommand(WHITEBOARD_COMMAND, {
          value: JSON.stringify(actionPayload),
        });
        if (!actionPayload?.isWhiteBoardopen) {
          roomInstance.removeCommand(WHITEBOARD_COMMAND);
        }
      } catch (err) {
        console.log('WHITEBOARD_COMMAND sync failed', err);
      }

      setState((prev) => ({
        ...prev,
        whiteBoardState: actionPayload,
      }));
    },
    [state.roomInstance, state.userName],
  );

  /* currentActiveScreenShareId carries two different meanings: who is really
     sharing a desktop, and who the viewer clicked to enlarge. RemoteTrackContainer
     hides whoever it names, so leaving presentation view without clearing a
     click-focus made that participant's tile disappear from the gallery
     entirely. Only a focus with no live desktop track behind it is a click, so
     only that one is safe to clear - a real screen share must stay focused. */
  const clearPresentationFocus = useCallback(() => {
    setState((prev) => {
      const id = prev.currentActiveScreenShareId;
      if (!id) return prev;

      const desktop = prev.remoteTracks?.[id]?.desktop;
      const isRealScreenShare = Boolean(desktop) && !desktop?.muted && !desktop?.isMuted?.();
      if (isRealScreenShare) return prev;

      return { ...prev, currentActiveScreenShareId: '' };
    });
  }, []);

  const handlePresentatingView = (id: string = '') => {
    setState((prev) => ({
      ...prev,
      currentActiveScreenShareId: id,
    }));
  };

  const setVirtualBackgroundOptions = (options: any) => {
    setState((prev) => ({
      ...prev,
      virtualBackgroundOptions: options,
    }));
  };

  return (
    <JitsiContext.Provider
      value={{
        isJitsiLoaded,
        roomCode,
        setIsMember,
        createConnection,
        setRoomCode,
        setWaitingScreen,
        setLobbyRequestNotification,
        joinMeetHandler,
        handleTestMic,
        updateLocalVideoTrack,
        updateLocalAudioTrack,
        muteAVVideoTrack,
        muteAVAudioTrack,
        destroyAVTracks,
        initializeSystemAVConfig,
        handleAVVideoPreview,
        handleAVAudioPreview,
        handleChangeSpeakerDevice,
        getAVPermissions,
        setIsHost,
        setUserName,
        setUserEmail,
        setDisplayName,
        muteLocalVideoTrack,
        muteLocalAudioTrack,
        enableScreenShare,
        disableScreenShare,
        muteParticipantMic,
        muteParticipantCam,
        muteEveryone,
        toggleSelfView,
        assignCoHost,
        setVideoQualityPreference,
        toggleRoomLock,
        toggleScreenShareRestriction,
        clearPresentationFocus,
        sendChatMessage,
        sendHandRaisedEvent,
        sendEmojiReaction,
        startRecording,
        stopRecording,
        endMeetingForSelf,
        endMeetingForAll,
        enableTranscription,
        disableTranscription,
        enableSubtitles,
        disableSubtitles,
        requestRoomAccessFromLobby,
        requestNotificationPermission,
        setLobbyScreen,
        approveRoomAccessFromLobby,
        declineRoomAccessFromLobby,
        handleWhiteBoard,
        handlePresentatingView,
        setVirtualBackgroundOptions,
        kickParticipant,
        endMeeting,
        setState,
        cleanupLocalMediaTracks,
        setMicDeviceId,
        setSpeakerDeviceId,
        setCameraDeviceId,
        ...state,
        audioLevels,
      }}
    >
      {children}
    </JitsiContext.Provider>
  );
};
