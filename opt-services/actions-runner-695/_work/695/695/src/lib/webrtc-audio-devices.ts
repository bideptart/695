export type WebRtcAudioDevicePreferences = {
  inputId: string;
  outputId: string;
  ringerId: string;
};

export const WEBRTC_AUDIO_DEVICE_STORAGE_KEY = 'unified_webrtc_audio_devices_v1';
export const WEBRTC_AUDIO_DEVICE_EVENT = 'unified-webrtc-audio-devices-changed';

const EMPTY_PREFERENCES: WebRtcAudioDevicePreferences = {
  inputId: '',
  outputId: '',
  ringerId: '',
};

export const readWebRtcAudioDevicePreferences = (): WebRtcAudioDevicePreferences => {
  if (typeof window === 'undefined') return EMPTY_PREFERENCES;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(WEBRTC_AUDIO_DEVICE_STORAGE_KEY) || '{}');
    return {
      inputId: typeof parsed?.inputId === 'string' ? parsed.inputId : '',
      outputId: typeof parsed?.outputId === 'string' ? parsed.outputId : '',
      ringerId: typeof parsed?.ringerId === 'string' ? parsed.ringerId : '',
    };
  } catch {
    return EMPTY_PREFERENCES;
  }
};

export const writeWebRtcAudioDevicePreferences = (
  preferences: WebRtcAudioDevicePreferences,
) => {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(WEBRTC_AUDIO_DEVICE_STORAGE_KEY, JSON.stringify(preferences));
  window.dispatchEvent(
    new CustomEvent<WebRtcAudioDevicePreferences>(WEBRTC_AUDIO_DEVICE_EVENT, {
      detail: preferences,
    }),
  );
};

export const microphoneConstraint = (inputId?: string): MediaTrackConstraints | boolean =>
  inputId ? { deviceId: { exact: inputId } } : true;

type SinkCapableElement = HTMLMediaElement & {
  setSinkId?: (deviceId: string) => Promise<void>;
};

export const setAudioOutputDevice = async (
  element: HTMLMediaElement | null | undefined,
  deviceId: string,
): Promise<boolean> => {
  if (!element) return false;
  const sinkElement = element as SinkCapableElement;
  if (typeof sinkElement.setSinkId !== 'function') return false;
  await sinkElement.setSinkId(deviceId || 'default');
  return true;
};

export const reconcileWebRtcAudioDevicePreferences = (
  preferences: WebRtcAudioDevicePreferences,
  devices: MediaDeviceInfo[],
): WebRtcAudioDevicePreferences => {
  const inputIds = new Set(
    devices.filter((device) => device.kind === 'audioinput').map((device) => device.deviceId),
  );
  const outputIds = new Set(
    devices.filter((device) => device.kind === 'audiooutput').map((device) => device.deviceId),
  );
  return {
    inputId: preferences.inputId && inputIds.has(preferences.inputId) ? preferences.inputId : '',
    outputId:
      preferences.outputId && outputIds.has(preferences.outputId) ? preferences.outputId : '',
    ringerId: preferences.ringerId && outputIds.has(preferences.ringerId) ? preferences.ringerId : '',
  };
};
