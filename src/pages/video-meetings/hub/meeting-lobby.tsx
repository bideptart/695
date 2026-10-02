import { useCallback, useEffect, useRef, useState } from 'react';
import moment from 'moment';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  Ban,
  Copy,
  Eye,
  EyeOff,
  Headphones,
  Image as ImageIcon,
  Lock,
  Mic,
  MicOff,
  PictureInPicture2,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { createMeeting } from '@/services/api';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import { playTestTone, useStreamLevel } from '@/lib/media-preview';
import { meetingTabUrl, saveJoinPrefs } from '@/lib/meeting-join-prefs';
import {
  pipSupported,
  togglePictureInPicture,
  usePictureInPictureActive,
} from '@/lib/picture-in-picture';
import {
  DEFAULT_ADJUSTMENTS,
  adjustmentsActive,
  mediaPrefs,
  type VideoAdjustments,
} from '@/lib/meeting-media-prefs';
import { getVirtualBackgroundList } from '@/services/jitsi/virtual-background/constants';
import { createCameraEffect } from '@/services/jitsi/virtual-background/toggleBackgroundsEffect';
import {
  BLUR_BACKGROUND,
  NO_BACKGROUND,
  imageBackground,
} from '@/pages/meetings/video-section/during-meet/meet-footer/widgets/VirtualBackgroundModal';
import { describeMediaError } from '@/pages/meetings/video-section/utils';
import { getApiErrorMessage } from '../lib/list-feedback';
import { copyMeetingLink } from './meeting-utils';
import './meeting-lobby.css';

/*
 * Start / join popup (prototype "Start Meeting" lobby, #startModalOverlay).
 * Devices, mic/camera, background and Video Enhancements are chosen here on
 * the browser's own media; the primary button opens the meeting in a new tab
 * that joins straight away with these choices (lib/meeting-join-prefs, and
 * the auto-join in video-section/pre-meet/av-modal).
 */

type Mode = 'start' | 'join';
type DeviceLists = {
  mics: MediaDeviceInfo[];
  cams: MediaDeviceInfo[];
  speakers: MediaDeviceInfo[];
};
type Background = Record<string, any>;

const METER_BARS = 10;
const START_TIMEOUT_MS = 10000;
const EMPTY_DEVICES: DeviceLists = { mics: [], cams: [], speakers: [] };
const APPEARANCE = ['Off', 'Low', 'Medium', 'High'] as const;
const SLIDERS: Array<{ key: keyof VideoAdjustments; label: string; min: number; max: number }> = [
  { key: 'smoothness', label: 'Smoothness', min: 0, max: 100 },
  { key: 'brightness', label: 'Brightness', min: -50, max: 50 },
  { key: 'contrast', label: 'Contrast', min: -50, max: 50 },
  { key: 'saturation', label: 'Saturation', min: -50, max: 50 },
  { key: 'sharpness', label: 'Sharpness', min: -50, max: 50 },
  { key: 'warmth', label: 'Warmth', min: -50, max: 50 },
  { key: 'exposure', label: 'Exposure', min: -50, max: 50 },
];

const stopStream = (stream: MediaStream | null | undefined) =>
  stream?.getTracks().forEach((t) => t.stop());

const withTimeout = <T,>(promise: Promise<T>, ms: number) =>
  new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' })),
      ms,
    );
    promise.then(
      (v) => {
        window.clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        window.clearTimeout(timer);
        reject(e);
      },
    );
  });

const describeStartError = (err: any) =>
  err?.name === 'TimeoutError'
    ? "The camera didn't start. Close other apps or tabs using it, then press Retry."
    : describeMediaError(err);

const browserTimezone = () => {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return tz === 'Asia/Calcutta' ? 'Asia/Kolkata' : tz;
};

const makePassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
};

const deviceLabel = (d: MediaDeviceInfo, i: number, kind: string) => d.label || `${kind} ${i + 1}`;

/** The browser's "default" entry if it offers one, else the first device. */
const pickDefault = (list: MediaDeviceInfo[]) =>
  (list.find((d) => d.deviceId === 'default') || list[0])?.deviceId || '';

const videoConstraints = (camId: string, hd: boolean): MediaTrackConstraints => ({
  ...(camId ? { deviceId: { exact: camId } } : {}),
  width: { ideal: hd ? 1280 : 640 },
  height: { ideal: hd ? 720 : 360 },
  frameRate: { ideal: 30, max: 30 },
});

const Switch = ({
  on,
  onChange,
  label,
  disabled = false,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    disabled={disabled}
    className={`vmx-lobby-switch${on ? ' is-on' : ''}`}
    onClick={() => onChange(!on)}
  >
    <span />
  </button>
);

const MeetingLobby = ({
  mode,
  meeting,
  onClose,
  onOpened,
}: {
  mode: Mode;
  meeting?: any;
  onClose: () => void;
  onOpened?: () => void;
}) => {
  const { user } = useUser() || ({} as any);
  const firstName = user?.user_info?.first_name || user?.first_name || '';
  const fullName = `${firstName} ${user?.user_info?.last_name || ''}`.trim() || 'You';

  const [name, setName] = useState(firstName ? `${firstName}'s Meeting` : 'Instant Meeting');
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [devices, setDevices] = useState<DeviceLists>(EMPTY_DEVICES);
  const [micId, setMicId] = useState('');
  const [camId, setCamId] = useState('');
  const [speakerId, setSpeakerId] = useState('');
  const [startState, setStartState] = useState<'starting' | 'ready' | 'failed'>('starting');
  const [mediaError, setMediaError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [rawVideo, setRawVideo] = useState<MediaStream | null>(null);
  const [shownVideo, setShownVideo] = useState<MediaStream | null>(null);
  const [audio, setAudio] = useState<MediaStream | null>(null);
  const [backgrounds, setBackgrounds] = useState<Array<{ uuid: string; background: string }>>([]);
  const [background, setBackground] = useState<Background>(NO_BACKGROUND);
  const [fxBusy, setFxBusy] = useState(false);
  const [noiseSuppression, setNoiseSuppression] = useState(true);
  const [mirror, setMirror] = useState(true);
  const [hd, setHd] = useState(true);
  const [adjust, setAdjust] = useState<VideoAdjustments>({ ...DEFAULT_ADJUSTMENTS });
  const [needPassword, setNeedPassword] = useState(false);
  const [password, setPassword] = useState(makePassword);
  const [showPassword, setShowPassword] = useState(false);
  const [speakerTest, setSpeakerTest] = useState<'' | 'playing' | 'done' | 'failed'>('');
  const [busy, setBusy] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pipActive = usePictureInPictureActive(videoRef);
  const live = useRef<{ video: MediaStream | null; audio: MediaStream | null; effect: any }>({
    video: null,
    audio: null,
    effect: null,
  });

  /* The preview's effect reads the adjustments every frame from this module
     state, so slider moves show without rebuilding the effect. */
  useEffect(() => {
    mediaPrefs.adjustments = adjust;
  }, [adjust]);
  const adjustOn = adjustmentsActive(adjust);

  /* ---------- devices ---------- */
  const listDevices = useCallback(async () => {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const lists: DeviceLists = {
        mics: all.filter((d) => d.kind === 'audioinput' && d.deviceId),
        cams: all.filter((d) => d.kind === 'videoinput' && d.deviceId),
        speakers: all.filter((d) => d.kind === 'audiooutput' && d.deviceId),
      };
      setDevices(lists);
      return lists;
    } catch {
      setDevices(EMPTY_DEVICES);
      return EMPTY_DEVICES;
    }
  }, []);

  const setVideoStream = (stream: MediaStream | null) => {
    if (live.current.video && live.current.video !== stream) stopStream(live.current.video);
    live.current.video = stream;
    setRawVideo(stream);
  };
  const setAudioStream = (stream: MediaStream | null) => {
    if (live.current.audio && live.current.audio !== stream) stopStream(live.current.audio);
    live.current.audio = stream;
    setAudio(stream);
  };

  /* Start: one request for camera and microphone with no device pinned, the
     form browsers handle most reliably; the "Default" entries are then
     selected. A camera another app holds can leave the request hanging, so
     it gives up after 10 s and offers Retry instead of spinning forever. */
  useEffect(() => {
    let cancelled = false;
    setStartState('starting');
    setMediaError('');
    const start = async () => {
      let stream: MediaStream | null = null;
      try {
        stream = await withTimeout(
          navigator.mediaDevices.getUserMedia({ audio: true, video: videoConstraints('', true) }),
          START_TIMEOUT_MS,
        );
      } catch (err) {
        // Camera trouble should not cost the microphone, and vice versa.
        if (cancelled) return;
        setMediaError(describeStartError(err));
        try {
          stream = await withTimeout(
            navigator.mediaDevices.getUserMedia({ audio: true }),
            START_TIMEOUT_MS,
          );
        } catch {
          stream = null;
        }
      }
      if (cancelled) return stopStream(stream);
      const lists = await listDevices();
      if (cancelled) return stopStream(stream);
      const videoTrack = stream?.getVideoTracks()[0];
      const audioTrack = stream?.getAudioTracks()[0];
      setVideoStream(videoTrack ? new MediaStream([videoTrack]) : null);
      setAudioStream(audioTrack ? new MediaStream([audioTrack]) : null);
      const openedCam = videoTrack?.getSettings().deviceId || '';
      setCamId(
        lists.cams.some((d) => d.deviceId === openedCam) ? openedCam : pickDefault(lists.cams),
      );
      setMicId(pickDefault(lists.mics));
      setSpeakerId(pickDefault(lists.speakers));
      setStartState(videoTrack || audioTrack ? 'ready' : 'failed');
      if (videoTrack) setMediaError('');
    };
    void start();
    navigator.mediaDevices?.addEventListener?.('devicechange', listDevices);
    getVirtualBackgroundList().then((res: any) => {
      if (!cancelled && res?.status === 200) setBackgrounds(res.data || []);
    });
    return () => {
      cancelled = true;
      navigator.mediaDevices?.removeEventListener?.('devicechange', listDevices);
    };
  }, [attempt, listDevices]);

  /* A device picked in a list, the camera switch or HD: reopen just that one. */
  const reopenCamera = useCallback(async (id: string, wantHd: boolean) => {
    try {
      const s = await withTimeout(
        navigator.mediaDevices.getUserMedia({ video: videoConstraints(id, wantHd) }),
        START_TIMEOUT_MS,
      );
      setVideoStream(s);
      setMediaError('');
    } catch (err) {
      setVideoStream(null);
      setMediaError(describeStartError(err));
    }
  }, []);

  const reopenMic = useCallback(async (id: string) => {
    try {
      const s = await withTimeout(
        navigator.mediaDevices.getUserMedia({ audio: id ? { deviceId: { exact: id } } : true }),
        START_TIMEOUT_MS,
      );
      setAudioStream(s);
    } catch {
      setAudioStream(null);
    }
  }, []);

  const pickCamera = (id: string) => {
    setCamId(id);
    if (camOn) void reopenCamera(id, hd);
  };
  const toggleCamera = () => {
    const next = !camOn;
    setCamOn(next);
    if (next) void reopenCamera(camId, hd);
    else setVideoStream(null);
  };
  const toggleHd = (next: boolean) => {
    setHd(next);
    if (camOn) void reopenCamera(camId, next);
  };
  const pickMic = (id: string) => {
    setMicId(id);
    void reopenMic(id);
  };

  useEffect(() => {
    audio?.getAudioTracks().forEach((t) => (t.enabled = micOn));
  }, [audio, micOn]);

  /* ---------- background + adjustments on the preview ---------- */
  useEffect(() => {
    if (!rawVideo) {
      setShownVideo(null);
      return;
    }
    if (!background?.backgroundEffectEnabled && !adjustOn) {
      setShownVideo(rawVideo);
      return;
    }
    let cancelled = false;
    let effect: any = null;
    setFxBusy(true);
    createCameraEffect(background)
      .then((fx: any) => {
        if (cancelled) return;
        if (!fx) {
          setShownVideo(rawVideo);
          return;
        }
        effect = fx;
        live.current.effect = fx;
        setShownVideo(fx.startEffect(rawVideo));
      })
      .catch(() => !cancelled && setShownVideo(rawVideo))
      .finally(() => !cancelled && setFxBusy(false));
    return () => {
      cancelled = true;
      try {
        effect?.stopEffect?.();
      } catch {
        // already stopped
      }
      if (live.current.effect === effect) live.current.effect = null;
    };
  }, [rawVideo, background, adjustOn]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = shownVideo;
    if (shownVideo) void el.play().catch(() => null);
  }, [shownVideo]);

  const releaseMedia = useCallback(() => {
    if (document.pictureInPictureElement === videoRef.current)
      void document.exitPictureInPicture().catch(() => null);
    try {
      live.current.effect?.stopEffect?.();
    } catch {
      // already stopped
    }
    stopStream(live.current.video);
    stopStream(live.current.audio);
    live.current = { video: null, audio: null, effect: null };
  }, []);

  useEffect(() => releaseMedia, [releaseMedia]);

  /* ---------- actions ---------- */
  const micLevel = useStreamLevel(audio, micOn && Boolean(audio));
  const litBars = Math.round(micLevel * METER_BARS);
  const passwordValid = !needPassword || /^[A-Za-z0-9@#$%&*!_-]{4,12}$/.test(password.trim());
  const meetingCode = String(meeting?.meetingId || '');
  const setAdj = <K extends keyof VideoAdjustments>(key: K, value: VideoAdjustments[K]) =>
    setAdjust((prev) => ({ ...prev, [key]: value }));

  const testSpeaker = async () => {
    setSpeakerTest('playing');
    setSpeakerTest((await playTestTone(speakerId)) ? 'done' : 'failed');
  };

  const go = async () => {
    if (busy) return;
    if (mode === 'start' && !name.trim()) {
      handleAlert({ type: 'error', text: 'Give the meeting a name.' });
      return;
    }
    if (!passwordValid) {
      handleAlert({
        type: 'error',
        text: 'The password must be 4 to 12 letters, numbers or symbols.',
      });
      return;
    }
    /* Opened synchronously, inside the click, so pop-up blockers allow it;
       it is pointed at the meeting once the room code is known. */
    const tab = window.open('', '_blank');
    try {
      tab?.document.write(
        '<title>Opening meeting…</title><body style="margin:0;background:#0a0f1e;color:#93a0bd;font:14px sans-serif;display:flex;align-items:center;justify-content:center;height:100vh">Opening meeting…</body>',
      );
    } catch {
      // blocked: harmless
    }
    setBusy(true);
    try {
      let code = meetingCode;
      if (mode === 'start') {
        const res: any = await createMeeting({
          name: name.trim(),
          startTime: moment().format('YYYY-MM-DD HH:mm:ss'),
          allowHost: 'Y',
          timezone: browserTimezone(),
          meetingType: 'INSTANT',
          mode: 'VIDEO',
          duration: 0,
          ...(needPassword ? { password: password.trim() } : {}),
        });
        code = String(res?.data?.data?.result?.meetingId || '');
        if (!code) throw new Error('The meeting was created but returned no room code.');
      }
      saveJoinPrefs({
        meetCode: code,
        micOn: micOn && Boolean(audio),
        camOn: camOn && Boolean(rawVideo),
        micId,
        camId,
        speakerId,
        background: background?.backgroundEffectEnabled ? background : null,
        media: { noiseSuppression, mirror, hd, adjustments: adjust },
      });
      // Free the camera and mic before the meeting tab asks for them.
      releaseMedia();
      const url = meetingTabUrl(code, true);
      if (tab && !tab.closed) {
        tab.location.href = url;
      } else if (!window.open(url, '_blank')) {
        handleAlert({
          type: 'error',
          text: 'Your browser blocked the new tab. Allow pop-ups for this site and try again.',
        });
        return;
      }
      handleAlert({ type: 'success', text: 'Your meeting opened in a new tab.' });
      onOpened?.();
      onClose();
    } catch (error: any) {
      tab?.close();
      handleAlert({
        type: 'error',
        text: getApiErrorMessage(
          error,
          error?.message || "Couldn't start the meeting. Please try again.",
        ),
      });
    } finally {
      setBusy(false);
    }
  };

  const selectedBg = background?.backgroundEffectEnabled
    ? String(background.selectedThumbnail)
    : 'none';
  const cameraLive = camOn && Boolean(shownVideo);
  const initials =
    fullName
      .split(/\s+/)
      .map((p: string) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'ME';
  const stageCaption =
    startState === 'starting'
      ? 'Starting camera…'
      : !camOn
        ? 'Your camera is off'
        : mediaError
          ? 'Camera unavailable'
          : 'Starting camera…';
  const fxStatus = !audio
    ? 'Microphone access is blocked, so noise suppression can’t run.'
    : noiseSuppression
      ? 'Noise suppression enabled.'
      : 'Noise suppression is off.';

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="vmx-overlay" />
        <DialogPrimitive.Content
          className="vmx vmx-modal vmx-lobby"
          aria-describedby="vmxLobbySub"
          onInteractOutside={(e) => e.preventDefault()}
        >
          <header className="vmx-lobby-head">
            <span className="vmx-modal-icon" aria-hidden="true">
              <Video size={18} />
            </span>
            <div className="vmx-lobby-titles">
              <DialogPrimitive.Title className="vmx-modal-title">
                {mode === 'start' ? 'Video Meeting' : 'Ready to join?'}
              </DialogPrimitive.Title>
              <p className="vmx-modal-subtitle" id="vmxLobbySub">
                {mode === 'start'
                  ? 'Check and adjust your audio, video, and background before joining'
                  : `${meeting?.name || 'Meeting'}${meeting?.hostName ? ` · Hosted by ${meeting.hostName}` : ''}`}
              </p>
            </div>
            {mode === 'start' ? (
              <input
                className="vmx-input vmx-lobby-name"
                value={name}
                maxLength={200}
                aria-label="Meeting name"
                onChange={(e) => setName(e.target.value)}
              />
            ) : (
              <>
                <span className="vmx-lobby-id">ID {meetingCode}</span>
                <button
                  type="button"
                  className="vmx-btn vmx-btn-outline vmx-btn-sm"
                  onClick={() => copyMeetingLink(meeting)}
                >
                  <Copy size={14} aria-hidden="true" />
                  Copy link
                </button>
              </>
            )}
            <DialogPrimitive.Close asChild>
              <button type="button" className="vmx-modal-close" aria-label="Close" disabled={busy}>
                <X size={16} />
              </button>
            </DialogPrimitive.Close>
          </header>

          <div className="vmx-lobby-body">
            <section className="vmx-lobby-left" aria-label="Preview">
              <div className="vmx-lobby-stage">
                <video
                  ref={videoRef}
                  className={`${cameraLive ? '' : 'is-hidden'}${mirror ? ' is-mirrored' : ''}`}
                  autoPlay
                  playsInline
                  muted
                />
                {!cameraLive && (
                  <div className="vmx-lobby-face">
                    <span className="vmx-lobby-avatar">{initials}</span>
                    <span>{stageCaption}</span>
                    {startState !== 'starting' && camOn && mediaError && (
                      <button
                        type="button"
                        className="vmx-btn vmx-btn-outline vmx-btn-sm"
                        onClick={() => setAttempt((n) => n + 1)}
                      >
                        <RotateCcw size={14} aria-hidden="true" />
                        Retry
                      </button>
                    )}
                  </div>
                )}
                <span className="vmx-lobby-badge">
                  <span
                    className={`vmx-lobby-dot${cameraLive ? ' is-on' : ''}`}
                    aria-hidden="true"
                  />
                  {cameraLive ? 'Camera is on' : 'Camera is off'}
                  {fxBusy ? ' · applying effects…' : ''}
                </span>
                <span className="vmx-lobby-namebadge">{fullName}</span>
                <div className="vmx-lobby-controls" role="group" aria-label="Microphone and camera">
                  <button
                    type="button"
                    className={`vmx-lobby-ctl${micOn ? '' : ' is-off'}`}
                    aria-pressed={!micOn}
                    onClick={() => setMicOn((v) => !v)}
                  >
                    {micOn ? <Mic size={18} /> : <MicOff size={18} />}
                    <span>Mic</span>
                  </button>
                  <button
                    type="button"
                    className={`vmx-lobby-ctl${camOn ? '' : ' is-off'}`}
                    aria-pressed={!camOn}
                    onClick={toggleCamera}
                  >
                    {camOn ? <Video size={18} /> : <VideoOff size={18} />}
                    <span>Camera</span>
                  </button>
                  {pipSupported() && (
                    <>
                      <span className="vmx-lobby-ctl-sep" aria-hidden="true" />
                      <button
                        type="button"
                        className={`vmx-lobby-ctl is-pip${pipActive ? ' is-active' : ''}`}
                        aria-pressed={pipActive}
                        disabled={!cameraLive}
                        title={
                          cameraLive
                            ? 'Picture-in-picture'
                            : 'Turn the camera on to use picture-in-picture'
                        }
                        onClick={() => void togglePictureInPicture(videoRef.current)}
                      >
                        <PictureInPicture2 size={18} />
                        <span>PiP</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
              {mediaError && <p className="vmx-lobby-error">{mediaError}</p>}

              <h4 className="vmx-lobby-section">
                <ImageIcon size={15} aria-hidden="true" />
                Background
              </h4>
              <div className="vmx-lobby-bgs" role="group" aria-label="Background">
                <button
                  type="button"
                  className={`vmx-lobby-bg${selectedBg === 'none' ? ' is-active' : ''}`}
                  aria-pressed={selectedBg === 'none'}
                  onClick={() => setBackground(NO_BACKGROUND)}
                >
                  <span className="vmx-lobby-swatch is-none">
                    <Ban size={16} aria-hidden="true" />
                  </span>
                  None
                </button>
                <button
                  type="button"
                  className={`vmx-lobby-bg${selectedBg === 'blur' ? ' is-active' : ''}`}
                  aria-pressed={selectedBg === 'blur'}
                  disabled={!camOn}
                  onClick={() => setBackground(BLUR_BACKGROUND)}
                >
                  <span className="vmx-lobby-swatch is-blur" />
                  Blur
                </button>
                {backgrounds.map((img, i) => (
                  <button
                    key={img.uuid}
                    type="button"
                    className={`vmx-lobby-bg${selectedBg === img.uuid ? ' is-active' : ''}`}
                    aria-pressed={selectedBg === img.uuid}
                    disabled={!camOn}
                    onClick={() => setBackground(imageBackground(img))}
                  >
                    <span
                      className="vmx-lobby-swatch"
                      style={{ backgroundImage: `url(${img.background})` }}
                    />
                    {`Picture ${i + 1}`}
                  </button>
                ))}
              </div>
            </section>

            <section className="vmx-lobby-right">
              <div className="vmx-lobby-card">
                <h4 className="vmx-lobby-card-title">
                  <Headphones size={16} aria-hidden="true" />
                  Audio &amp; Video Devices
                </h4>
                <div className="vmx-lobby-field">
                  <label className="vmx-label" htmlFor="vmxLobbyMic">
                    Microphone
                  </label>
                  <select
                    id="vmxLobbyMic"
                    className="vmx-select"
                    value={micId}
                    onChange={(e) => pickMic(e.target.value)}
                    disabled={!devices.mics.length}
                  >
                    {devices.mics.length ? (
                      devices.mics.map((d, i) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {deviceLabel(d, i, 'Microphone')}
                        </option>
                      ))
                    ) : (
                      <option value="">
                        {startState === 'starting'
                          ? 'Looking for microphones…'
                          : 'No microphone found'}
                      </option>
                    )}
                  </select>
                </div>
                <div className="vmx-lobby-meter" aria-hidden="true">
                  {Array.from({ length: METER_BARS }, (_, i) => (
                    <span key={i} className={i < litBars ? 'is-lit' : ''} />
                  ))}
                  <em>
                    {startState === 'starting'
                      ? 'Starting microphone…'
                      : !audio
                        ? 'No microphone'
                        : !micOn
                          ? 'Muted'
                          : micLevel > 0.08
                            ? 'Mic is working'
                            : 'Say something to test'}
                  </em>
                </div>

                <div className="vmx-lobby-field">
                  <label className="vmx-label" htmlFor="vmxLobbyCam">
                    Camera
                  </label>
                  <select
                    id="vmxLobbyCam"
                    className="vmx-select"
                    value={camId}
                    onChange={(e) => pickCamera(e.target.value)}
                    disabled={!devices.cams.length}
                  >
                    {devices.cams.length ? (
                      devices.cams.map((d, i) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {deviceLabel(d, i, 'Camera')}
                        </option>
                      ))
                    ) : (
                      <option value="">
                        {startState === 'starting' ? 'Looking for cameras…' : 'No camera found'}
                      </option>
                    )}
                  </select>
                </div>

                <div className="vmx-lobby-field">
                  <label className="vmx-label" htmlFor="vmxLobbySpeaker">
                    Speaker
                  </label>
                  <div className="vmx-lobby-row">
                    <select
                      id="vmxLobbySpeaker"
                      className="vmx-select"
                      value={speakerId}
                      onChange={(e) => setSpeakerId(e.target.value)}
                      disabled={!devices.speakers.length}
                    >
                      {devices.speakers.length ? (
                        devices.speakers.map((d, i) => (
                          <option key={d.deviceId} value={d.deviceId}>
                            {deviceLabel(d, i, 'Speaker')}
                          </option>
                        ))
                      ) : (
                        <option value="">System default</option>
                      )}
                    </select>
                    <button
                      type="button"
                      className="vmx-btn vmx-btn-outline vmx-btn-sm"
                      onClick={() => void testSpeaker()}
                      disabled={speakerTest === 'playing'}
                    >
                      <Volume2 size={14} aria-hidden="true" />
                      {speakerTest === 'playing' ? 'Playing…' : 'Test'}
                    </button>
                  </div>
                </div>
                {speakerTest === 'failed' && (
                  <p className="vmx-lobby-hint">Couldn't play on that speaker.</p>
                )}
              </div>

              {mode === 'start' && (
                <div className="vmx-lobby-card">
                  <div className="vmx-lobby-switchrow">
                    <div>
                      <h4 className="vmx-lobby-card-title">
                        <Lock size={15} aria-hidden="true" />
                        Meeting Security
                      </h4>
                      <p className="vmx-lobby-hint">Require a password to join this meeting.</p>
                    </div>
                    <Switch
                      on={needPassword}
                      onChange={setNeedPassword}
                      label="Require meeting password"
                    />
                  </div>
                  {needPassword && (
                    <div className="vmx-lobby-row">
                      <input
                        className="vmx-input"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        maxLength={12}
                        aria-label="Meeting password"
                        aria-invalid={!passwordValid}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        className="vmx-btn vmx-btn-outline vmx-btn-sm"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowPassword((v) => !v)}
                      >
                        {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                      <button
                        type="button"
                        className="vmx-btn vmx-btn-outline vmx-btn-sm"
                        onClick={() => setPassword(makePassword())}
                      >
                        <RefreshCw size={14} aria-hidden="true" />
                        Generate
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="vmx-lobby-card">
                <div className="vmx-lobby-switchrow">
                  <h4 className="vmx-lobby-card-title">
                    <Sparkles size={15} aria-hidden="true" />
                    Video Enhancements
                  </h4>
                  <Popover>
                    <PopoverTrigger asChild>
                      <button type="button" className="vmx-btn vmx-btn-outline vmx-btn-sm">
                        <SlidersHorizontal size={14} aria-hidden="true" />
                        Adjust
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="end" side="top" className="vmx vmx-lobby-adjust">
                      <p className="vmx-label">Appearance enhancement</p>
                      <div
                        className="vmx-lobby-seg"
                        role="radiogroup"
                        aria-label="Appearance enhancement"
                      >
                        {APPEARANCE.map((label, i) => (
                          <button
                            key={label}
                            type="button"
                            role="radio"
                            aria-checked={adjust.appearance === i}
                            className={adjust.appearance === i ? 'is-active' : ''}
                            onClick={() =>
                              setAdj('appearance', i as VideoAdjustments['appearance'])
                            }
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      {SLIDERS.map((s) => (
                        <label key={s.key} className="vmx-lobby-slider">
                          <span>{s.label}</span>
                          <input
                            type="range"
                            min={s.min}
                            max={s.max}
                            value={adjust[s.key] as number}
                            onChange={(e) => setAdj(s.key, Number(e.target.value) as never)}
                          />
                          <em>{adjust[s.key] as number}</em>
                        </label>
                      ))}
                      <div className="vmx-lobby-fxrow">
                        <span>Low-light enhancement</span>
                        <Switch
                          on={adjust.lowLight}
                          onChange={(v) => setAdj('lowLight', v)}
                          label="Low-light enhancement"
                        />
                      </div>
                      <div className="vmx-lobby-fxrow">
                        <span>HD camera</span>
                        <Switch on={hd} onChange={toggleHd} label="HD camera" />
                      </div>
                      <button
                        type="button"
                        className="vmx-btn vmx-btn-ghost vmx-btn-sm"
                        onClick={() => {
                          setAdjust({ ...DEFAULT_ADJUSTMENTS });
                          if (!hd) toggleHd(true);
                        }}
                      >
                        <RotateCcw size={14} aria-hidden="true" />
                        Reset
                      </button>
                    </PopoverContent>
                  </Popover>
                </div>
                <div className="vmx-lobby-fxgrid">
                  <div className="vmx-lobby-fxrow">
                    <div>
                      <strong>Noise suppression</strong>
                      <span>Reduce background noise</span>
                    </div>
                    <Switch
                      on={noiseSuppression}
                      onChange={setNoiseSuppression}
                      label="Noise suppression"
                    />
                  </div>
                  <div className="vmx-lobby-fxrow">
                    <div>
                      <strong>Touch up my appearance</strong>
                      <span>Slightly enhance appearance</span>
                    </div>
                    <Switch
                      on={adjust.touchUp}
                      onChange={(v) => setAdj('touchUp', v)}
                      label="Touch up my appearance"
                    />
                  </div>
                  <div className="vmx-lobby-fxrow">
                    <div>
                      <strong>Auto adjust lighting</strong>
                      <span>Optimize for low light</span>
                    </div>
                    <Switch
                      on={adjust.autoLighting}
                      onChange={(v) => setAdj('autoLighting', v)}
                      label="Auto adjust lighting"
                    />
                  </div>
                  <div className="vmx-lobby-fxrow">
                    <div>
                      <strong>Mirror my video</strong>
                      <span>Show a mirrored view</span>
                    </div>
                    <Switch on={mirror} onChange={setMirror} label="Mirror my video" />
                  </div>
                </div>
                <p className="vmx-lobby-hint vmx-lobby-fxstatus">
                  <span
                    className={`vmx-lobby-dot${audio && noiseSuppression ? ' is-on' : ''}`}
                    aria-hidden="true"
                  />
                  {fxStatus}
                </p>
              </div>
            </section>
          </div>

          <footer className="vmx-lobby-foot">
            <span className="vmx-lobby-hint">
              The meeting opens in a new tab with these settings.
            </span>
            <button
              type="button"
              className="vmx-btn vmx-btn-outline"
              onClick={onClose}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="button"
              className="vmx-btn vmx-btn-primary"
              onClick={() => void go()}
              disabled={busy}
            >
              <Video size={15} aria-hidden="true" />
              {busy ? 'Opening…' : mode === 'start' ? 'Start Meeting' : 'Join Meeting'}
            </button>
          </footer>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

export default MeetingLobby;
