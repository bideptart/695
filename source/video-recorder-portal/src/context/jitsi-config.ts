import { getEnv } from "@/lib/utils";

export const DOMAIN = getEnv()?.VITE_APP_DOMAIN;
export const MUC = getEnv()?.VITE_APP_MUC;
export const FOCUS = getEnv()?.VITE_APP_FOCUS;
export const SERVICEURL = getEnv()?.VITE_APP_SERVICEURL;
export const WEBSOCKETKEEPALIVEURL = getEnv()?.VITE_APP_WEBSOCKETKEEPALIVEURL;

export const jitsiConfig: Record<string, any> = {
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
  useStunTurn: true,
  useTurnUdp: false,
  bosh: `https://${DOMAIN}/http-bind`,
  websocket: SERVICEURL,
  websocketKeepAliveUrl: WEBSOCKETKEEPALIVEURL,
  clientNode: WEBSOCKETKEEPALIVEURL,
  desktopSharingSources: ["screen", "window"],
  desktopSharingChromeSources: ["screen", "window", "tab"],
  enableNoAudioDetection: true,
  enableNoisyMicDetection: true,
  disableLocalVideoFlip: false,
  enableUserRolesBasedOnToken: false,
  enableLayerSuspension: true,
  enableUnifiedOnChrome: true,
  enableWelcomePage: false,
  enableInsecureRoomNameWarning: false,
  hiddenDomain: "",
  e2eping: { pingInterval: -1 },
  abTesting: {},
  testing: { callStatsThreshold: 1, capScreenshareBitrate: 1 },
  disableModeratorIndicator: true,
};

export const initOptions = {
  disableAudioLevels: false,
  disableSimulcast: false,
};
