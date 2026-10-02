/* The Jitsi host this build talks to. This portal uses its own meet2 instance
   rather than the shared meet. host, so a change here cannot affect the other
   stack's meetings. Set VITE_JITSI_DOMAIN to point a build somewhere else
   without editing code - the recorder portal already takes its host that way.

   Only the host is configurable: `conference.` and `focus.` are prosody's
   internal XMPP domains, always derived from it, and are not DNS records. */
const JITSI_HOST = String(import.meta.env.VITE_JITSI_DOMAIN || '').trim() || 'meet2.mycountrymobile.com';

export const DOMAIN = JITSI_HOST;
export const MUC = `conference.${JITSI_HOST}`;
export const FOCUS = `focus.${JITSI_HOST}`;
export const SERVICEURL = `wss://${JITSI_HOST}/xmpp-websocket`;
export const WEBSOCKETKEEPALIVEURL = `https://${JITSI_HOST}/_unlock`;
/* Jicofo's HTTP conference-request endpoint. Off unless VITE_JITSI_CONFERENCE_REQUEST
   is set: on 2 Oct 2026 meet2 answered it with 502 and lib-jitsi-meet then gave
   up joining ("Could not join the meeting"), while asking focus over the XMPP
   connection - lib-jitsi-meet's default when this is unset - joined fine. */
export const CONFERENCE_REQUEST_URL =
  String(import.meta.env.VITE_JITSI_CONFERENCE_REQUEST || '').trim() === 'true'
    ? `https://${JITSI_HOST}/conference-request/v1`
    : undefined;
export const DEFAULT_MEETING_URL = `https://${JITSI_HOST}`;

interface JitsiConfig {
  applicationName: string;
  serviceUrl?: string;
  hosts: {
    domain: string;
    muc: string;
    focus: string;
  };
  disableSimulcast: boolean;
  constraints: {
    video: {
      height: {
        ideal: number;
        max: number;
        min: number;
      };
    };
  };
  enableP2P: boolean;
  p2p: {
    enabled: boolean;
    enableUnifiedOnChrome: boolean;
    disableH264: boolean;
    useStunTurn: boolean;
  };
  transcription: {
    enabled: boolean;
    useAppLanguage: boolean;
    preferredLanguage: string;
    autoTranscribeOnRecord: boolean;
    translationLanguages: string[];
    translationLanguagesHead: string[];
  };
  useStunTurn: boolean;
  useTurnUdp: boolean;
  bosh: string;
  websocket: string;
  websocketKeepAliveUrl: string;
  conferenceRequestUrl?: string;
  clientNode: string;
  desktopSharingSources: string[];
  desktopSharingChromeSources: string[];
  enableLipSync: boolean;
  enableSaveLogs: boolean;
  disableRtx: boolean;
  enableScreenshotCapture: boolean;
  channelLastN: number;
  videoQuality: {
    maxBitratesVideo: {
      low: number;
      standard: number;
      high: number;
    };
    minHeightForQualityLvl: {
      [key: number]: 'standard' | 'high';
    };
  };
  useNewBandwidthAllocationStrategy: boolean;
  startBitrate: string;
  disableAudioLevels: boolean;
  audioLevelsInterval: number;
  fileRecordingsEnabled: boolean;
  localRecording: {
    disable: boolean;
    notifyAllParticipants: boolean;
  };
  stereo: boolean;
  audioQuality: {
    stereo: boolean;
    opusMaxAverageBitrate: number;
  };
  forceJVB121Ratio: number;
  enableTalkWhileMuted: boolean;
  mouseMoveCallbackInterval: number;
  enableNoAudioDetection: boolean;
  enableNoisyMicDetection: boolean;
  disableLocalVideoFlip: boolean;
  enableUserRolesBasedOnToken: boolean;
  enableLayerSuspension: boolean;
  enableUnifiedOnChrome: boolean;
  enableWelcomePage: boolean;
  enableInsecureRoomNameWarning: boolean;
  hiddenDomain: string;
  e2eping: {
    pingInterval: number;
  };
  abTesting: Record<string, unknown>;
  testing: {
    callStatsThreshold: number;
    capScreenshareBitrate: number;
  };
  enableReactions: boolean;
  disableVirtualBackground: boolean;
  enableBackgroundAlpha: boolean;
  disabledSounds: string[];
  disableModeratorIndicator: boolean;
}

export const config: JitsiConfig = {
  applicationName: 'mycountrymobile',
  hosts: {
    domain: DOMAIN,
    muc: MUC,
    focus: FOCUS,
  },
  disableSimulcast: false,
  constraints: {
    video: {
      height: { ideal: 720, max: 720, min: 240 },
    },
  },
  enableP2P: false,
  p2p: {
    enabled: false,
    enableUnifiedOnChrome: true,
    disableH264: true,
    useStunTurn: true,
  },
  transcription: {
    enabled: false,
    useAppLanguage: false,
    preferredLanguage: 'en-US',
    autoTranscribeOnRecord: false,
    // Must stay in step with subtitleLanguageOptions in MoreOptions.tsx: the
    // picker offers English, Hindi and Spanish, and a language the server was
    // never told about comes back with no translation at all.
    translationLanguages: ['en', 'hi', 'es'],
    translationLanguagesHead: ['en'],
  },
  useStunTurn: true,
  useTurnUdp: false,
  bosh: 'https://' + DOMAIN + '/http-bind',
  websocket: SERVICEURL,
  websocketKeepAliveUrl: WEBSOCKETKEEPALIVEURL,
  conferenceRequestUrl: CONFERENCE_REQUEST_URL,
  clientNode: 'http://jitsi.org/jitsimeet',
  desktopSharingSources: ['screen', 'window'],
  desktopSharingChromeSources: ['screen', 'window', 'tab'],
  enableLipSync: false,
  enableSaveLogs: false,
  disableRtx: false,
  enableScreenshotCapture: false,
  channelLastN: 25,
  videoQuality: {
    maxBitratesVideo: { low: 200000, standard: 500000, high: 1500000 },
    minHeightForQualityLvl: {
      360: 'standard',
      720: 'high',
    },
  },
  useNewBandwidthAllocationStrategy: true,
  startBitrate: '800',
  disableAudioLevels: false,
  audioLevelsInterval: 400,
  fileRecordingsEnabled: true,
  localRecording: {
    disable: false,
    notifyAllParticipants: true,
  },
  stereo: false,
  // Opus at 64 kbps for clear speech; the browser default is about 32 kbps.
  audioQuality: {
    stereo: false,
    opusMaxAverageBitrate: 64000,
  },
  forceJVB121Ratio: -1,
  enableTalkWhileMuted: true,
  mouseMoveCallbackInterval: 1000,
  enableNoAudioDetection: true,
  enableNoisyMicDetection: true,
  disableLocalVideoFlip: false,
  enableUserRolesBasedOnToken: false,
  enableLayerSuspension: true,
  enableUnifiedOnChrome: true,
  enableWelcomePage: true,
  enableInsecureRoomNameWarning: false,
  hiddenDomain: '',
  e2eping: { pingInterval: -1 },
  abTesting: {},
  testing: { callStatsThreshold: 1, capScreenshareBitrate: 1 },
  enableReactions: true,
  disableVirtualBackground: false,
  enableBackgroundAlpha: true,
  disabledSounds: [
    'ASKED_TO_UNMUTE_SOUND',
    'E2EE_OFF_SOUND',
    'E2EE_ON_SOUND',
    'INCOMING_MSG_SOUND',
    'KNOCKING_PARTICIPANT_SOUND',
    'LIVE_STREAMING_OFF_SOUND',
    'LIVE_STREAMING_ON_SOUND',
    'NO_AUDIO_SIGNAL_SOUND',
    'NOISY_AUDIO_INPUT_SOUND',
    'OUTGOING_CALL_EXPIRED_SOUND',
    'OUTGOING_CALL_REJECTED_SOUND',
    'OUTGOING_CALL_RINGING_SOUND',
    'OUTGOING_CALL_START_SOUND',
    'PARTICIPANT_JOINED_SOUND',
    'PARTICIPANT_LEFT_SOUND',
    'RAISE_HAND_SOUND',
    'REACTION_SOUND',
    'RECORDING_OFF_SOUND',
    'RECORDING_ON_SOUND',
    'TALK_WHILE_MUTED_SOUND',
  ],
  disableModeratorIndicator: true,
};
