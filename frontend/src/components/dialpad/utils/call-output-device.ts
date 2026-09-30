export type CallOutputDevice = {
  kind: string;
  deviceId: string;
  label: string;
};

export type CallOutputRoute = {
  speakerId: string;
  headphoneId: string;
};

const HEADPHONE_OUTPUT = /headphone|headset|earphone|earbud|airpod|hands-free|handset/i;
const SPEAKER_OUTPUT = /speaker|built-in output|internal audio/i;

const isRealOutput = (device: CallOutputDevice) => {
  if (device.kind !== 'audiooutput') return false;
  const deviceId = device.deviceId.trim();
  return Boolean(deviceId) && deviceId !== 'default' && deviceId !== 'communications';
};

/* Headphones stay the private output. The other output is the speaker the
   Speaker button should select, even when its label is the laptop name. */
export const classifyCallOutputs = (devices: CallOutputDevice[]): CallOutputRoute => {
  const outputs = devices.filter(isRealOutput);
  const headphones = outputs.filter((device) => HEADPHONE_OUTPUT.test(device.label));
  const namedSpeaker = outputs.find(
    (device) => SPEAKER_OUTPUT.test(device.label) && !HEADPHONE_OUTPUT.test(device.label),
  );
  const speaker =
    namedSpeaker ||
    (headphones.length
      ? outputs.find((device) => !HEADPHONE_OUTPUT.test(device.label))
      : undefined);

  return {
    speakerId: speaker?.deviceId || '',
    headphoneId: headphones[0]?.deviceId || '',
  };
};

const canChooseOutput = () =>
  typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

/* Without setSinkId a call can't be moved between devices, so report no
   separate outputs and the Speaker button falls back to muting. */
export const readCallOutputs = async (): Promise<CallOutputRoute> => {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices?.enumerateDevices ||
    !canChooseOutput()
  ) {
    return { speakerId: '', headphoneId: '' };
  }

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return classifyCallOutputs(devices);
  } catch {
    return { speakerId: '', headphoneId: '' };
  }
};

export const setAudioSink = async (audio: HTMLAudioElement, sinkId: string): Promise<boolean> => {
  const element = audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
  if (!sinkId || typeof element.setSinkId !== 'function') return false;
  try {
    await element.setSinkId(sinkId);
    return true;
  } catch {
    return false;
  }
};
