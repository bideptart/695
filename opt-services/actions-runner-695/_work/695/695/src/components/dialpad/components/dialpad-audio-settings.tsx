import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Headphones, Loader2, Mic, Network, RefreshCw, Volume2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { buildWebRtcPeerConfiguration } from '@/context/dialpad-context';
import { useDialpad } from '@/hooks/use-dialpad';
import {
  microphoneConstraint,
  readWebRtcAudioDevicePreferences,
  reconcileWebRtcAudioDevicePreferences,
  setAudioOutputDevice,
  writeWebRtcAudioDevicePreferences,
  type WebRtcAudioDevicePreferences,
} from '@/lib/webrtc-audio-devices';
import { readNotificationPrefs, scaleVolume } from '@/lib/notification-prefs';

type Props = { open: boolean; onOpenChange: (open: boolean) => void };
type Check = { label: string; ok: boolean; detail: string };

const deviceLabel = (device: MediaDeviceInfo, index: number) =>
  device.label || `${device.kind === 'audioinput' ? 'Microphone' : 'Speaker'} ${index + 1}`;

const gatherIceCandidateTypes = async (configuration: RTCConfiguration) => {
  const connection = new RTCPeerConnection(configuration);
  const types = new Set<string>();
  try {
    connection.createDataChannel('readiness');
    connection.addEventListener('icecandidate', (event) => {
      const type = event.candidate?.candidate.match(/ typ ([a-z]+)/i)?.[1];
      if (type) types.add(type.toLowerCase());
    });
    const offer = await connection.createOffer();
    await connection.setLocalDescription(offer);
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 8000);
      const done = () => {
        if (connection.iceGatheringState !== 'complete') return;
        window.clearTimeout(timer);
        resolve();
      };
      connection.addEventListener('icegatheringstatechange', done);
      done();
    });
    return types;
  } finally {
    connection.close();
  }
};

const DialpadAudioSettings = ({ open, onOpenChange }: Props) => {
  const { isRegistered, uaStatus, sipCredentials } = useDialpad();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [preferences, setPreferences] = useState<WebRtcAudioDevicePreferences>(
    readWebRtcAudioDevicePreferences,
  );
  const [micLevel, setMicLevel] = useState(0);
  const [testingMic, setTestingMic] = useState(false);
  const [preflightRunning, setPreflightRunning] = useState(false);
  const [checks, setChecks] = useState<Check[]>([]);
  const micTestCleanupRef = useRef<(() => void) | null>(null);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const nextDevices = await navigator.mediaDevices.enumerateDevices();
    setDevices(nextDevices);
    const reconciled = reconcileWebRtcAudioDevicePreferences(
      readWebRtcAudioDevicePreferences(),
      nextDevices,
    );
    setPreferences(reconciled);
    if (JSON.stringify(reconciled) !== JSON.stringify(readWebRtcAudioDevicePreferences())) {
      writeWebRtcAudioDevicePreferences(reconciled);
    }
  }, []);

  useEffect(() => {
    if (open) void refreshDevices();
  }, [open, refreshDevices]);

  useEffect(() => {
    const handleDeviceChange = () => void refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', handleDeviceChange);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
  }, [refreshDevices]);

  useEffect(() => () => micTestCleanupRef.current?.(), []);

  const updatePreference = (key: keyof WebRtcAudioDevicePreferences, value: string) => {
    const next = { ...preferences, [key]: value };
    setPreferences(next);
    writeWebRtcAudioDevicePreferences(next);
  };

  const inputs = useMemo(() => devices.filter((device) => device.kind === 'audioinput'), [devices]);
  const outputs = useMemo(() => devices.filter((device) => device.kind === 'audiooutput'), [devices]);
  const canChooseOutput = typeof (HTMLMediaElement.prototype as any).setSinkId === 'function';

  const testMicrophone = async () => {
    micTestCleanupRef.current?.();
    setTestingMic(true);
    setMicLevel(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: microphoneConstraint(preferences.inputId),
        video: false,
      });
      await refreshDevices();
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.frequencyBinCount);
      let animation = 0;
      const stop = () => {
        window.cancelAnimationFrame(animation);
        stream.getTracks().forEach((track) => track.stop());
        void context.close();
        setTestingMic(false);
      };
      micTestCleanupRef.current = stop;
      const tick = () => {
        analyser.getByteFrequencyData(samples);
        const average = samples.reduce((sum, value) => sum + value, 0) / samples.length;
        setMicLevel(Math.min(100, Math.round((average / 90) * 100)));
        animation = window.requestAnimationFrame(tick);
      };
      tick();
      window.setTimeout(() => {
        if (micTestCleanupRef.current === stop) {
          stop();
          micTestCleanupRef.current = null;
        }
      }, 5000);
    } catch {
      setTestingMic(false);
      setMicLevel(0);
    }
  };

  const playTestTone = async (deviceId: string, ringtone = false) => {
    const audio = new Audio(ringtone ? '/tones/incoming-call.ogg' : undefined);
    /* The ringtone test plays at the "Phone ringer" level from My Account ›
       Notifications (100% = the 0.65 it always used), so it sounds like the
       real ring. Not muted by "Mute all": somebody pressing Test wants to hear
       it. The speaker tone and the device choice are untouched. */
    audio.volume = ringtone ? scaleVolume(0.65, readNotificationPrefs().sounds.volume.ringer) : 0.65;
    await setAudioOutputDevice(audio, deviceId).catch(() => false);
    if (ringtone) {
      await audio.play();
      window.setTimeout(() => {
        audio.pause();
        audio.remove();
      }, 2500);
      return;
    }
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const destination = context.createMediaStreamDestination();
    oscillator.frequency.value = 440;
    gain.gain.value = 0.12;
    oscillator.connect(gain).connect(destination);
    audio.srcObject = destination.stream;
    oscillator.start();
    await audio.play();
    window.setTimeout(() => {
      oscillator.stop();
      audio.pause();
      void context.close();
    }, 1200);
  };

  const runPreflight = async () => {
    setPreflightRunning(true);
    const next: Check[] = [
      {
        label: 'Secure browser connection',
        ok: window.isSecureContext,
        detail: window.isSecureContext ? 'HTTPS is active.' : 'Open Unified over HTTPS.',
      },
      {
        label: 'Browser phone registration',
        ok: isRegistered,
        detail: isRegistered ? 'SIP is registered.' : `SIP is ${uaStatus}.`,
      },
    ];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: microphoneConstraint(preferences.inputId),
        video: false,
      });
      stream.getTracks().forEach((track) => track.stop());
      next.push({ label: 'Microphone access', ok: true, detail: 'The selected microphone opened.' });
      await refreshDevices();
    } catch (error: any) {
      next.push({
        label: 'Microphone access',
        ok: false,
        detail: error?.name === 'NotAllowedError' ? 'Allow microphone access in browser settings.' : 'The microphone could not be opened.',
      });
    }
    if (sipCredentials) {
      try {
        const candidateTypes = await gatherIceCandidateTypes(
          buildWebRtcPeerConfiguration(sipCredentials),
        );
        const hasRelay = candidateTypes.has('relay');
        next.push({
          label: 'TURN media relay',
          ok: hasRelay,
          detail: hasRelay
            ? 'A relay candidate was gathered; restrictive networks are supported.'
            : `No relay candidate was gathered${candidateTypes.size ? ` (${Array.from(candidateTypes).join(', ')})` : ''}.`,
        });
      } catch {
        next.push({ label: 'TURN media relay', ok: false, detail: 'ICE gathering failed.' });
      }
    } else {
      next.push({ label: 'TURN media relay', ok: false, detail: 'Phone credentials are not loaded.' });
    }
    setChecks(next);
    setPreflightRunning(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[min(94vw,42rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Phone audio & readiness</DialogTitle>
          <DialogDescription>
            Pick devices, test what you will hear, and check the network before a customer call.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <section className="space-y-3 rounded-xl border border-gray-200 p-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900"><Headphones className="h-4 w-4" /> Audio devices</h3>
              <Button type="button" variant="outline" size="sm" onClick={() => void refreshDevices()}><RefreshCw className="mr-1 h-3.5 w-3.5" />Refresh</Button>
            </div>
            <label className="block text-xs font-medium text-gray-700">Microphone
              <select className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm" value={preferences.inputId} onChange={(event) => updatePreference('inputId', event.target.value)}>
                <option value="">System default</option>
                {inputs.filter((device) => device.deviceId !== 'default').map((device, index) => <option key={device.deviceId} value={device.deviceId}>{deviceLabel(device, index)}</option>)}
              </select>
            </label>
            <div className="flex items-center gap-3">
              <Button type="button" variant="outline" size="sm" onClick={() => void testMicrophone()} disabled={testingMic}><Mic className="mr-1 h-3.5 w-3.5" />{testingMic ? 'Listening…' : 'Test microphone'}</Button>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${micLevel}%` }} /></div>
            </div>
            <label className="block text-xs font-medium text-gray-700">Call speaker
              <select disabled={!canChooseOutput} className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm disabled:bg-gray-100" value={preferences.outputId} onChange={(event) => updatePreference('outputId', event.target.value)}>
                <option value="">System default</option>
                {outputs.filter((device) => device.deviceId !== 'default').map((device, index) => <option key={device.deviceId} value={device.deviceId}>{deviceLabel(device, index)}</option>)}
              </select>
            </label>
            <Button type="button" variant="outline" size="sm" onClick={() => void playTestTone(preferences.outputId)}><Volume2 className="mr-1 h-3.5 w-3.5" />Test speaker</Button>
            <label className="block text-xs font-medium text-gray-700">Ringing device
              <select disabled={!canChooseOutput} className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm disabled:bg-gray-100" value={preferences.ringerId} onChange={(event) => updatePreference('ringerId', event.target.value)}>
                <option value="">System default</option>
                {outputs.filter((device) => device.deviceId !== 'default').map((device, index) => <option key={device.deviceId} value={device.deviceId}>{deviceLabel(device, index)}</option>)}
              </select>
            </label>
            <Button type="button" variant="outline" size="sm" onClick={() => void playTestTone(preferences.ringerId, true)}>Test ringer</Button>
            {!canChooseOutput ? <p className="text-xs text-amber-700">This browser does not allow a website to choose speakers. Calls use the system output.</p> : null}
          </section>

          <section className="space-y-3 rounded-xl border border-gray-200 p-4">
            <div className="flex items-center justify-between gap-3">
              <div><h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900"><Network className="h-4 w-4" /> Network preflight</h3><p className="mt-1 text-xs text-gray-500">Checks the real microphone, SIP registration and TURN relay.</p></div>
              <Button type="button" variant="primary" size="sm" onClick={() => void runPreflight()} disabled={preflightRunning}>{preflightRunning ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}{preflightRunning ? 'Checking…' : 'Run check'}</Button>
            </div>
            {checks.length ? <div className="space-y-2">{checks.map((check) => <div key={check.label} className="flex items-start gap-2 rounded-lg bg-gray-50 p-2.5">{check.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />}<div><p className="text-xs font-semibold text-gray-800">{check.label}</p><p className="text-xs text-gray-600">{check.detail}</p></div></div>)}</div> : null}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default DialpadAudioSettings;
