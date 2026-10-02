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
  RefreshCw,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react';
import { createMeeting } from '@/services/api';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import { playTestTone, useStreamLevel } from '@/lib/media-preview';
import { meetingTabUrl, saveJoinPrefs } from '@/lib/meeting-join-prefs';
import { getVirtualBackgroundList } from '@/services/jitsi/virtual-background/constants';
import { createVirtualBackgroundEffect } from '@/services/jitsi/virtual-background/toggleBackgroundsEffect';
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
 * Devices, mic/camera and background are chosen here on the browser's own
 * media; the primary button then opens the meeting in a new tab, which joins
 * straight away with these choices (see lib/meeting-join-prefs and the
 * auto-join in video-section/pre-meet/av-modal).
 */

type Mode = 'start' | 'join';
type DeviceLists = { mics: MediaDeviceInfo[]; cams: MediaDeviceInfo[]; speakers: MediaDeviceInfo[] };
type Background = Record<string, any>;

const METER_BARS = 10;
const EMPTY_DEVICES: DeviceLists = { mics: [], cams: [], speakers: [] };

const stopStream = (stream: MediaStream | null | undefined) =>
  stream?.getTracks().forEach((t) => t.stop());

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
  const [mediaError, setMediaError] = useState('');
  const [rawVideo, setRawVideo] = useState<MediaStream | null>(null);
  const [shownVideo, setShownVideo] = useState<MediaStream | null>(null);
  const [audio, setAudio] = useState<MediaStream | null>(null);
  const [backgrounds, setBackgrounds] = useState<Array<{ uuid: string; background: string }>>([]);
  const [background, setBackground] = useState<Background>(NO_BACKGROUND);
  const [bgBusy, setBgBusy] = useState(false);
  const [needPassword, setNeedPassword] = useState(false);
  const [password, setPassword] = useState(makePassword);
  const [showPassword, setShowPassword] = useState(false);
  const [speakerTest, setSpeakerTest] = useState<'' | 'playing' | 'done' | 'failed'>('');
  const [busy, setBusy] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamsRef = useRef<{ raw: MediaStream | null; audio: MediaStream | null; effect: any }>({
    raw: null,
    audio: null,
    effect: null,
  });

  /* ---------- devices ---------- */
  const refreshDevices = useCallback(async () => {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const lists: DeviceLists = {
        mics: all.filter((d) => d.kind === 'audioinput' && d.deviceId),
        cams: all.filter((d) => d.kind === 'videoinput' && d.deviceId),
        speakers: all.filter((d) => d.kind === 'audiooutput' && d.deviceId),
      };
      setDevices(lists);
      setMicId((id) => (lists.mics.some((d) => d.deviceId === id) ? id : lists.mics[0]?.deviceId || ''));
      setCamId((id) => (lists.cams.some((d) => d.deviceId === id) ? id : lists.cams[0]?.deviceId || ''));
      setSpeakerId((id) =>
        lists.speakers.some((d) => d.deviceId === id) ? id : lists.speakers[0]?.deviceId || '',
      );
    } catch {
      setDevices(EMPTY_DEVICES);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    // Ask once for both, so device labels are filled in, then list them.
    navigator.mediaDevices
      ?.getUserMedia({ audio: true, video: true })
      .then((probe) => {
        stopStream(probe);
        if (!cancelled) setMediaError('');
      })
      .catch((err) => !cancelled && setMediaError(describeMediaError(err)))
      .finally(() => !cancelled && void refreshDevices());
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);
    getVirtualBackgroundList().then((res: any) => {
      if (!cancelled && res?.status === 200) setBackgrounds(res.data || []);
    });
    return () => {
      cancelled = true;
      navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices);
    };
  }, [refreshDevices]);

  /* ---------- camera ---------- */
  useEffect(() => {
    if (!camOn || !camId) {
      setRawVideo(null);
      return;
    }
    let cancelled = false;
    let stream: MediaStream | null = null;
    navigator.mediaDevices
      .getUserMedia({ video: { deviceId: { exact: camId }, width: { ideal: 1280 }, height: { ideal: 720 } } })
      .then((s) => {
        if (cancelled) return stopStream(s);
        stream = s;
        streamsRef.current.raw = s;
        setRawVideo(s);
      })
      .catch((err) => !cancelled && setMediaError(describeMediaError(err)));
    return () => {
      cancelled = true;
      stopStream(stream);
      if (streamsRef.current.raw === stream) streamsRef.current.raw = null;
    };
  }, [camOn, camId]);

  /* ---------- microphone (meter only; muting just disables the track) ---------- */
  useEffect(() => {
    if (!micId) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    navigator.mediaDevices
      .getUserMedia({ audio: { deviceId: { exact: micId } } })
      .then((s) => {
        if (cancelled) return stopStream(s);
        stream = s;
        streamsRef.current.audio = s;
        setAudio(s);
      })
      .catch(() => !cancelled && setAudio(null));
    return () => {
      cancelled = true;
      stopStream(stream);
      if (streamsRef.current.audio === stream) streamsRef.current.audio = null;
    };
  }, [micId]);

  useEffect(() => {
    audio?.getAudioTracks().forEach((t) => (t.enabled = micOn));
  }, [audio, micOn]);

  /* ---------- background effect on the preview ---------- */
  useEffect(() => {
    if (!rawVideo) {
      setShownVideo(null);
      return;
    }
    if (!background?.backgroundEffectEnabled) {
      setShownVideo(rawVideo);
      return;
    }
    let cancelled = false;
    let effect: any = null;
    setBgBusy(true);
    createVirtualBackgroundEffect(background)
      .then((fx: any) => {
        if (cancelled || !fx) {
          if (!fx && !cancelled) setShownVideo(rawVideo);
          return;
        }
        effect = fx;
        streamsRef.current.effect = fx;
        setShownVideo(fx.startEffect(rawVideo));
      })
      .catch(() => !cancelled && setShownVideo(rawVideo))
      .finally(() => !cancelled && setBgBusy(false));
    return () => {
      cancelled = true;
      try {
        effect?.stopEffect?.();
      } catch {
        // already stopped
      }
      if (streamsRef.current.effect === effect) streamsRef.current.effect = null;
    };
  }, [rawVideo, background]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = shownVideo;
    if (shownVideo) void el.play().catch(() => null);
  }, [shownVideo]);

  const releaseMedia = useCallback(() => {
    const { raw, audio: mic, effect } = streamsRef.current;
    try {
      effect?.stopEffect?.();
    } catch {
      // already stopped
    }
    stopStream(raw);
    stopStream(mic);
    streamsRef.current = { raw: null, audio: null, effect: null };
  }, []);

  useEffect(() => releaseMedia, [releaseMedia]);

  /* ---------- actions ---------- */
  const micLevel = useStreamLevel(audio, micOn && Boolean(audio));
  const litBars = Math.round(micLevel * METER_BARS);
  const passwordValid = !needPassword || /^[A-Za-z0-9@#$%&*!_-]{4,12}$/.test(password.trim());
  const meetingCode = String(meeting?.meetingId || '');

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
      handleAlert({ type: 'error', text: 'The password must be 4 to 12 letters, numbers or symbols.' });
      return;
    }
    /* Opened synchronously, inside the click, so pop-up blockers allow it;
       it is pointed at the meeting once the room code is known. */
    const tab = window.open('', '_blank');
    try {
      tab?.document.write('<title>Opening meeting…</title><p style="font-family:sans-serif">Opening meeting…</p>');
    } catch {
      // cross-origin or blocked: harmless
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
        micOn,
        camOn: camOn && !mediaError,
        micId,
        camId,
        speakerId,
        background: background?.backgroundEffectEnabled ? background : null,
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
        text: getApiErrorMessage(error, error?.message || "Couldn't start the meeting. Please try again."),
      });
    } finally {
      setBusy(false);
    }
  };

  const selectedBg = background?.backgroundEffectEnabled ? String(background.selectedThumbnail) : 'none';
  const cameraLive = camOn && Boolean(shownVideo);
  const initials =
    fullName
      .split(/\s+/)
      .map((p: string) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'ME';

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
                  className={cameraLive ? '' : 'is-hidden'}
                  autoPlay
                  playsInline
                  muted
                />
                {!cameraLive && (
                  <div className="vmx-lobby-face">
                    <span className="vmx-lobby-avatar">{initials}</span>
                    <span>{mediaError ? 'Camera unavailable' : camOn ? 'Starting camera…' : 'Your camera is off'}</span>
                  </div>
                )}
                <span className="vmx-lobby-badge">
                  <span className={`vmx-lobby-dot${cameraLive ? ' is-on' : ''}`} aria-hidden="true" />
                  {cameraLive ? 'Camera is on' : 'Camera is off'}
                  {bgBusy ? ' · applying background…' : ''}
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
                    onClick={() => setCamOn((v) => !v)}
                  >
                    {camOn ? <Video size={18} /> : <VideoOff size={18} />}
                    <span>Camera</span>
                  </button>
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
                    <span className="vmx-lobby-swatch" style={{ backgroundImage: `url(${img.background})` }} />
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
                <label className="vmx-label" htmlFor="vmxLobbyMic">
                  Microphone
                </label>
                <select
                  id="vmxLobbyMic"
                  className="vmx-select"
                  value={micId}
                  onChange={(e) => setMicId(e.target.value)}
                  disabled={!devices.mics.length}
                >
                  {devices.mics.length ? (
                    devices.mics.map((d, i) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {deviceLabel(d, i, 'Microphone')}
                      </option>
                    ))
                  ) : (
                    <option value="">No microphone found</option>
                  )}
                </select>
                <div className="vmx-lobby-meter" aria-hidden="true">
                  {Array.from({ length: METER_BARS }, (_, i) => (
                    <span key={i} className={i < litBars ? 'is-lit' : ''} />
                  ))}
                  <em>
                    {!audio
                      ? 'No microphone'
                      : !micOn
                        ? 'Muted'
                        : micLevel > 0.08
                          ? 'Mic is working'
                          : 'Say something to test'}
                  </em>
                </div>

                <label className="vmx-label" htmlFor="vmxLobbyCam">
                  Camera
                </label>
                <select
                  id="vmxLobbyCam"
                  className="vmx-select"
                  value={camId}
                  onChange={(e) => setCamId(e.target.value)}
                  disabled={!devices.cams.length}
                >
                  {devices.cams.length ? (
                    devices.cams.map((d, i) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {deviceLabel(d, i, 'Camera')}
                      </option>
                    ))
                  ) : (
                    <option value="">No camera found</option>
                  )}
                </select>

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
                {speakerTest === 'failed' && <p className="vmx-lobby-hint">Couldn't play on that speaker.</p>}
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
                    <button
                      type="button"
                      role="switch"
                      aria-checked={needPassword}
                      aria-label="Require meeting password"
                      className={`vmx-lobby-switch${needPassword ? ' is-on' : ''}`}
                      onClick={() => setNeedPassword((v) => !v)}
                    >
                      <span />
                    </button>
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
            </section>
          </div>

          <footer className="vmx-lobby-foot">
            <span className="vmx-lobby-hint">The meeting opens in a new tab with these settings.</span>
            <button type="button" className="vmx-btn vmx-btn-outline" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="vmx-btn vmx-btn-primary" onClick={() => void go()} disabled={busy}>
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
