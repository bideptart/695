import '@/styles/video-redesign.css';
import '../../room.css';
import { useJitsi } from '@/hooks/use-jitsi';
import { useUser } from '@/hooks/use-user';
import { validateMeetingPassword } from '@/services/api';
import { getVirtualBackgroundList } from '@/services/jitsi/virtual-background/constants';
import { toggleBackgroundEffect } from '@/services/jitsi/virtual-background/toggleBackgroundsEffect';
import { useMutation } from '@tanstack/react-query';
import {
  Check,
  Copy,
  Headphones,
  Image as ImageIcon,
  KeyRound,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { describeMediaError } from '../../utils';
import { BackgroundPicker } from '../../during-meet/meet-footer/widgets/VirtualBackgroundModal';
import { copyToClipboard, initialsOf, meetingLinkFor } from '../../during-meet/room-utils';
import { joinPrefs } from '../../room-prefs';
import { playTestTone, useStreamLevel } from '@/lib/media-preview';
import { AUTOJOIN_PARAM, takeJoinPrefs, type MeetingJoinPrefs } from '@/lib/meeting-join-prefs';
import { DEFAULT_ADJUSTMENTS, mediaPrefs } from '@/lib/meeting-media-prefs';

let removeListener: any = () => null;

/* Choices handed over by the Meetings page's join popup (?autojoin=1). Read
   once per meeting code and kept here, so a second render cannot lose them. */
let autoJoinCache: { code: string; prefs: MeetingJoinPrefs | null } | null = null;
const readAutoJoinPrefs = (): MeetingJoinPrefs | null => {
  const params = new URLSearchParams(window.location.search);
  if (params.get(AUTOJOIN_PARAM) !== '1') return null;
  const code = params.get('meetCode') || '';
  if (!code) return null;
  if (autoJoinCache?.code !== code) {
    autoJoinCache = { code, prefs: takeJoinPrefs(code) };
    /* Video Enhancements from the popup, in place before the room creates its
       tracks (noise suppression, HD, adjustments, mirror). */
    const media = autoJoinCache.prefs?.media;
    if (media) {
      Object.assign(mediaPrefs, media, {
        adjustments: { ...DEFAULT_ADJUSTMENTS, ...(media.adjustments || {}) },
      });
    }
  }
  return autoJoinCache.prefs;
};

const getFriendlyPasswordError = (error: any) => {
  const safeParseJson = (value: string) => {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  };

  const extractMessageFromObject = (value: any) => {
    if (!value || typeof value !== 'object') return '';

    return (
      value?.message ||
      value?.error?.message ||
      value?.data?.message ||
      value?.result?.message ||
      ''
    );
  };

  const candidates = [
    error?.response?.data?.error?.message,
    error?.response?.data?.message,
    error?.message,
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;

    if (typeof candidate === 'object') {
      const nestedMessage = extractMessageFromObject(candidate);
      if (nestedMessage) return nestedMessage;
      continue;
    }

    if (typeof candidate === 'string') {
      const parsed = safeParseJson(candidate) || safeParseJson(candidate.replace(/\\"/g, '"'));
      const nestedMessage = extractMessageFromObject(parsed);
      if (nestedMessage) return nestedMessage;

      if (candidate.includes('","data":')) {
        return candidate
          .split('","data":')[0]
          ?.replace(/^\{"message":"?/, '')
          .trim();
      }

      return candidate;
    }
  }

  return 'Unable to validate meeting password right now.';
};

const METER_BARS = 10;


/*
 * Pre-join lobby (prototype Start Meeting / pre-join, spec 1.7-1.8): camera
 * preview with mic/camera toggles and backgrounds, device pickers with a live
 * mic meter, the password when the meeting needs one, then join.
 *
 * Every readiness rule of the old screen is kept: join waits for the
 * presence socket, the XMPP connection, an identity and the 3.5s setup
 * settle; a stalled setup says what it is waiting for; the preview is torn
 * down only after a successful join.
 */
const AVModal = ({ meetState, setMeetState }: { meetState: any; setMeetState: any }) => {
  const { user } = useUser();
  const navigate = useNavigate();
  const meetingActorUuid = user?.uuid || user?.guest_info?.uuid || '';
  const { isSocketConnected } = useSocketEvents();
  const [meetingPassword, setMeetingPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [isJoining, setIsJoining] = useState(false);
  const [isSetupComplete, setIsSetupComplete] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [linkCopied, setLinkCopied] = useState(false);
  const [speakerTest, setSpeakerTest] = useState<'' | 'playing' | 'done' | 'failed'>('');
  const [backgroundList, setBackgroundList] = useState<any[]>([]);
  const [isStageFull, setIsStageFull] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  /* Setup waits on the presence socket and on having an identity, and both can
     simply never arrive. Before this the join buttons sat disabled reading
     "Connecting…" for as long as the tab was left open, with nothing saying
     what was being waited for or that anything was wrong. */
  const [isSetupStalled, setIsSetupStalled] = useState(false);
  /* pending: joining by itself with the popup's choices; failed: show this
     screen as usual (password needed, setup stalled, join refused, or the
     person cancelled). */
  const [autoPrefs] = useState(readAutoJoinPrefs);
  const [autoState, setAutoState] = useState<'idle' | 'pending' | 'failed' | 'done'>(
    autoPrefs ? 'pending' : 'idle',
  );
  const autoTriedRef = useRef(false);

  useEffect(() => {
    if (isSetupComplete) {
      setIsSetupStalled(false);
      return;
    }
    const stallTimer = setTimeout(() => setIsSetupStalled(true), 15000);
    return () => clearTimeout(stallTimer);
  }, [isSetupComplete, isSocketConnected, meetingActorUuid]);

  useEffect(() => {
    if (meetingActorUuid && isSocketConnected) {
      const timer = setTimeout(() => {
        setIsSetupComplete(true);
      }, 3500);
      return () => clearTimeout(timer);
    } else {
      setIsSetupComplete(false);
    }
  }, [meetingActorUuid, isSocketConnected]);

  const guestName = user?.guest_info?.name || '';
  const nameSegments = guestName.trim().split(/\s+/).filter(Boolean);
  const guestFirstName = nameSegments[0] || '';
  const guestLastName = nameSegments.slice(1).join(' ');
  const displayFirstName = user?.user_info?.first_name || guestFirstName || 'Guest';
  const displayLastName = user?.user_info?.last_name || guestLastName || '';
  const displayName = `${displayFirstName} ${displayLastName}`.trim();

  const { mutateAsync: validateMeetingPasswordMutate, isPending: isValidatingPassword } =
    useMutation({
      mutationFn: validateMeetingPassword,
      mutationKey: ['validateMeetingPassword'],
    });

  const {
    errors,
    AVVideoTrack,
    AVAudioTrack,
    devices,
    isTestingMic,
    handleTestMic,
    joinMeetHandler,
    destroyAVTracks,
    handleAVVideoPreview,
    handleAVAudioPreview,
    handleChangeSpeakerDevice,
    initializeSystemAVConfig,
    cameraDeviceId,
    micDeviceId,
    speakerDeviceId,
    setCameraDeviceId,
    setMicDeviceId,
    setSpeakerDeviceId,
    isAVVideoMuted,
    isAVAudioMuted,
    muteAVVideoTrack,
    muteAVAudioTrack,
    isHost,
    isJitsiConnection,
    virtualBackgroundOptions,
    setVirtualBackgroundOptions,
  } = useJitsi();

  /* After initializeSystemAVConfig, which fills in default devices from a
     snapshot of state: applied any earlier, the popup's choices would be
     overwritten by those defaults. Devices that have gone away are skipped. */
  const applyAutoJoinPrefs = async () => {
    if (!autoPrefs) return;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const has = (kind: MediaDeviceKind, id?: string) =>
        Boolean(id) && all.some((d) => d.kind === kind && d.deviceId === id);
      if (has('audioinput', autoPrefs.micId)) setMicDeviceId(autoPrefs.micId);
      if (has('videoinput', autoPrefs.camId)) setCameraDeviceId(autoPrefs.camId);
      if (has('audiooutput', autoPrefs.speakerId)) setSpeakerDeviceId(autoPrefs.speakerId);
    } catch {
      // Keep the defaults.
    }
    if (autoPrefs.background) setVirtualBackgroundOptions(autoPrefs.background);
  };

  useEffect(() => {
    navigator.mediaDevices
      .getUserMedia({
        audio: true,
        video: true,
      })
      .then((response) => {
        setMediaError('');
        response?.getTracks()?.forEach((track) => {
          track.stop();
        });
        (async () => {
          removeListener = await initializeSystemAVConfig();
          await applyAutoJoinPrefs();
        })();
      })
      .catch((err) => {
        setMediaError(describeMediaError(err));
        (async () => {
          removeListener = await initializeSystemAVConfig();
          await applyAutoJoinPrefs();
        })();
      });

    getVirtualBackgroundList().then((response: any) => {
      if (response?.status === 200) setBackgroundList(response.data || []);
    });

    return () => {
      destroyAVTracks();
      removeListener();
    };
  }, []);

  /* The device pickers drive these three effects: changing a select sets the
     context's device id, which rebuilds the preview track (or routes audio
     output) exactly as the old screen meant to. */
  useEffect(() => {
    handleAVVideoPreview();
  }, [cameraDeviceId]);

  useEffect(() => {
    handleAVAudioPreview();
  }, [micDeviceId]);

  useEffect(() => {
    handleChangeSpeakerDevice();
  }, [speakerDeviceId]);

  const attachPreview = () => {
    const video = videoRef.current;
    if (!video || !AVVideoTrack?.stream) return;
    try {
      video.srcObject = AVVideoTrack.stream;
      const vidPromise = video.play();
      if (vidPromise !== undefined) vidPromise.catch(() => video.pause());
    } catch (err) {
      console.warn('AV MODAL', err);
    }
  };

  const hasPreview = Boolean(
    AVVideoTrack?.stream?.active && !errors?.['avVideo'] && !mediaError && !isAVVideoMuted,
  );

  useEffect(() => {
    if (hasPreview) attachPreview();
  }, [AVVideoTrack, isAVVideoMuted, hasPreview]);

  /* The chosen background follows the preview track (a camera change makes
     a new one) and is re-applied to the real camera once in the call. */
  const appliedPreviewRef = useRef<any>(null);
  useEffect(() => {
    if (!AVVideoTrack || appliedPreviewRef.current === AVVideoTrack) return;
    appliedPreviewRef.current = AVVideoTrack;
    if (!virtualBackgroundOptions?.backgroundEffectEnabled) return;
    void toggleBackgroundEffect(virtualBackgroundOptions, AVVideoTrack).then(attachPreview);
  }, [AVVideoTrack]);

  const pickBackground = async (options: any) => {
    setVirtualBackgroundOptions(options);
    if (!AVVideoTrack) return;
    await toggleBackgroundEffect(options, AVVideoTrack);
    attachPreview();
  };

  useEffect(() => {
    const onChange = () => setIsStageFull(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleStageFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await stageRef.current?.requestFullscreen?.();
    } catch (err) {
      console.warn('Preview fullscreen failed', err);
    }
  };

  const micLevel = useStreamLevel(AVAudioTrack?.stream, Boolean(AVAudioTrack) && !isAVAudioMuted);
  const litBars = Math.round(micLevel * METER_BARS);

  const isPasswordValidationRequired = Boolean(
    meetState?.isPasswordRequired && !meetState?.isPasswordAuth && !isHost,
  );

  const proceedToJoinMeeting = async ({
    withVideo = false,
    micOff,
  }: {
    withVideo?: boolean;
    micOff?: boolean;
  }): Promise<boolean> => {
    if (
      isJoining ||
      !isSocketConnected ||
      !isJitsiConnection ||
      !meetingActorUuid ||
      !isSetupComplete
    )
      return false;
    try {
      setIsJoining(true);
      /* The Jitsi join always starts with the mic live; the room mutes it
         straight after if it was off here. */
      joinPrefs.micOff = micOff ?? Boolean(isAVAudioMuted);
      const didJoin = await joinMeetHandler(meetState?.meetName, { withVideo });
      /* Only tear the preview down once we are actually in. Doing it
         unconditionally meant a failed join also killed the camera, so the
         screen you were left on could no longer show you yourself either. */
      if (didJoin) destroyAVTracks();
      else joinPrefs.micOff = false;
      return didJoin;
    } finally {
      setIsJoining(false);
    }
  };

  const handleValidateMeetingPassword = async (withVideo: boolean) => {
    const password = meetingPassword.trim();
    const meetingId = String(meetState?.meetUniqueKey || '').trim();

    if (!password) {
      setPasswordError('Password is required.');
      return;
    }

    if (!meetingId) {
      setPasswordError('Meeting ID is missing.');
      return;
    }

    try {
      await validateMeetingPasswordMutate({ meetingId, password });
      setPasswordError('');
      setMeetingPassword('');
      setMeetState((prev: any) => ({ ...prev, isPasswordAuth: true }));
      await proceedToJoinMeeting({ withVideo });
    } catch (error: any) {
      setPasswordError(getFriendlyPasswordError(error));
    }
  };

  const handleSubmitForm = async ({ withVideo = false }: { withVideo?: boolean }) => {
    if (isJoining) return;
    if (isPasswordValidationRequired) {
      setPasswordError('');
      await handleValidateMeetingPassword(withVideo);
      return;
    }
    await proceedToJoinMeeting({ withVideo });
  };

  /* isSocketConnected is the app's own presence socket. Joining needs the XMPP
     connection to the meeting server, which is a different thing entirely, and
     was never checked - so the buttons went live while a join could still do
     nothing at all. */
  const isReadyToJoin =
    isSocketConnected && isJitsiConnection && meetingActorUuid && isSetupComplete;
  const isJoinBlocked = isJoining || isValidatingPassword || !isReadyToJoin;
  const joinButtonLabel = (fallback: string) =>
    !isReadyToJoin
      ? 'Connecting…'
      : isValidatingPassword
        ? 'Checking password…'
        : isJoining
          ? 'Joining…'
          : fallback;

  const meetingId = String(meetState?.meetUniqueKey || '');
  const meetingLink = meetingLinkFor(meetingId);
  const copyLink = async () => {
    if (await copyToClipboard(meetingLink)) {
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    }
  };

  const testSpeaker = async () => {
    setSpeakerTest('playing');
    const ok = await playTestTone(speakerDeviceId);
    setSpeakerTest(ok ? 'done' : 'failed');
  };

  const canPreviewVideo = !errors?.['avVideo'] && !mediaError;
  const cameraOn = canPreviewVideo && !isAVVideoMuted && Boolean(AVVideoTrack);
  /* "Join Meeting" brings the camera unless it was switched off here (or is
     unusable); "Join with mic only" never does. */
  const wantsVideo = canPreviewVideo && !isAVVideoMuted;
  const selectedBackground =
    !virtualBackgroundOptions?.backgroundEffectEnabled ||
    !virtualBackgroundOptions?.selectedThumbnail
      ? 'none'
      : String(virtualBackgroundOptions.selectedThumbnail);

  const cancel = () => navigate(user?.uuid ? '/video' : '/');

  const micStatus = !AVAudioTrack
    ? { text: 'No microphone', tone: 'bad' }
    : isAVAudioMuted
      ? { text: 'Muted', tone: 'bad' }
      : micLevel > 0.08
        ? { text: 'Mic is working', tone: 'good' }
        : { text: 'Say something to test', tone: '' };

  /* Auto-join from the Meetings page popup: go in as soon as the connection is
     ready, with the mic/camera chosen there. Anything that needs a person -
     a password, a stalled setup, a refused join - drops back to this screen. */
  useEffect(() => {
    if (autoState !== 'pending' || autoTriedRef.current) return;
    if (isPasswordValidationRequired || mediaError || isSetupStalled) {
      setAutoState('failed');
      return;
    }
    if (!isReadyToJoin) return;
    autoTriedRef.current = true;
    void (async () => {
      const ok = await proceedToJoinMeeting({
        withVideo: Boolean(autoPrefs?.camOn) && canPreviewVideo,
        micOff: !autoPrefs?.micOn,
      });
      setAutoState(ok ? 'done' : 'failed');
    })();
  }, [autoState, isReadyToJoin, isPasswordValidationRequired, mediaError, isSetupStalled]);

  if (autoState === 'pending' || autoState === 'done') {
    return (
      <div className="vmx-room vmx-lobby-page">
        <div className="lobby-card lobby-autojoin" role="status" aria-live="polite">
          <span className="lobby-header-icon" aria-hidden="true">
            <Video className="h-5 w-5" />
          </span>
          <h1 className="lobby-title">Joining {meetState?.meetName || 'the meeting'}…</h1>
          <p className="lobby-sub">Using the microphone, camera and background you picked.</p>
          <span className="lobby-autojoin-spinner" aria-hidden="true" />
          <button type="button" className="live-btn" onClick={() => setAutoState('failed')}>
            Show join options
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="vmx-room vmx-lobby-page">
      <div className="lobby-card" role="region" aria-labelledby="lobbyTitle">
        <div className="lobby-head">
          <div className="lobby-brand-col">
            <span className="lobby-header-icon" aria-hidden="true">
              <Video className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h1 className="lobby-title" id="lobbyTitle">
                Ready to join?
              </h1>
              <p className="lobby-sub live-ellipsis">
                {meetState?.meetName || 'Meeting'}
                {meetState?.hostName ? ` · Hosted by ${meetState.hostName}` : ''}
              </p>
            </div>
          </div>
          {meetingId ? (
            <div className="lobby-meta">
              <span className="lobby-id-badge" title={meetingId}>
                ID <strong>{meetingId}</strong>
              </span>
              <button
                type="button"
                className="live-btn live-btn-sm"
                onClick={copyLink}
                aria-label="Copy meeting link"
              >
                {linkCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {linkCopied ? 'Copied' : 'Copy link'}
              </button>
            </div>
          ) : null}
        </div>

        <div className="lobby-body">
          <div className="lobby-left">
            <div className="lobby-stage" ref={stageRef}>
              {hasPreview ? (
                <video
                  ref={videoRef}
                  className="lobby-video"
                  autoPlay
                  playsInline
                  muted
                  id="avPreviewVideo"
                />
              ) : (
                <div className="lobby-avatar" role="status">
                  {mediaError ? (
                    mediaError
                  ) : errors?.['avVideo'] ? (
                    'Camera preview is unavailable. Check your camera permissions and that no other app is using it.'
                  ) : (
                    <>
                      <span className="camera-off-avatar">
                        {initialsOf(displayName || 'Guest')}
                      </span>
                      <span>{isAVVideoMuted ? 'Your camera is off' : 'Starting camera…'}</span>
                    </>
                  )}
                </div>
              )}
              <span className="lobby-glass lobby-cam-badge">
                <span className={`status-dot-sm${cameraOn ? ' good' : ' bad'}`} />
                {cameraOn ? 'Camera is on' : 'Camera is off'}
              </span>
              <button
                type="button"
                className="lobby-glass lobby-fullscreen-btn"
                onClick={toggleStageFullscreen}
                aria-label={isStageFull ? 'Exit full screen preview' : 'Full screen preview'}
              >
                {isStageFull ? (
                  <Minimize2 className="h-4 w-4" />
                ) : (
                  <Maximize2 className="h-4 w-4" />
                )}
              </button>
              <span className="lobby-glass lobby-name-badge">{displayName || 'Guest'}</span>
              <div className="lobby-preview-controls" role="group" aria-label="Preview controls">
                <button
                  type="button"
                  className={`lobby-preview-ctrl${!isAVAudioMuted && AVAudioTrack ? ' active' : ''}`}
                  aria-pressed={!isAVAudioMuted && Boolean(AVAudioTrack)}
                  disabled={!AVAudioTrack}
                  onClick={() => muteAVAudioTrack()}
                >
                  <span className="lobby-ctrl-icon">
                    {!isAVAudioMuted && AVAudioTrack ? (
                      <Mic className="h-4 w-4" />
                    ) : (
                      <MicOff className="h-4 w-4" />
                    )}
                  </span>
                  Mic
                </button>
                <button
                  type="button"
                  className={`lobby-preview-ctrl${cameraOn ? ' active' : ''}`}
                  aria-pressed={cameraOn}
                  disabled={!canPreviewVideo || !AVVideoTrack}
                  onClick={() => muteAVVideoTrack()}
                >
                  <span className="lobby-ctrl-icon">
                    {cameraOn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                  </span>
                  Camera
                </button>
              </div>
            </div>
            <p className="lobby-hint">
              This preview is only visible to you. Nobody in the meeting sees it until you join.
            </p>

            <section aria-labelledby="lobbyBgTitle">
              <h2 className="lobby-section-title" id="lobbyBgTitle">
                <ImageIcon className="h-4 w-4" />
                Background
              </h2>
              <BackgroundPicker
                selected={selectedBackground}
                backgrounds={backgroundList}
                onPick={(options) => void pickBackground(options)}
                disabled={!cameraOn}
              />
            </section>
          </div>

          <div className="lobby-side">
            <section className="lobby-panel" aria-labelledby="lobbyDevicesTitle">
              <div className="lobby-panel-head">
                <h2 className="lobby-section-title" id="lobbyDevicesTitle">
                  <Headphones className="h-4 w-4" />
                  Audio &amp; Video Devices
                </h2>
                <button
                  type="button"
                  className="live-btn live-btn-sm"
                  onClick={handleTestMic}
                  aria-pressed={Boolean(isTestingMic)}
                >
                  {isTestingMic ? 'Stop mic test' : 'Test mic'}
                </button>
              </div>

              <div className="lobby-device">
                <span className="device-static-icon">
                  <Mic className="h-4 w-4" />
                </span>
                <div className="lobby-device-main">
                  <label className="lobby-label" htmlFor="lobbyMicSelect">
                    Microphone
                  </label>
                  <select
                    id="lobbyMicSelect"
                    className="live-select"
                    value={micDeviceId || ''}
                    onChange={(e) => setMicDeviceId(e.target.value)}
                  >
                    {devices?.micDevices?.length ? (
                      devices.micDevices.map((item: any) => (
                        <option key={item.deviceId} value={item.deviceId}>
                          {item.label || 'Microphone'}
                        </option>
                      ))
                    ) : (
                      <option value="">No microphone found</option>
                    )}
                  </select>
                  <div className="lobby-meter-row">
                    <div className="audio-meter" aria-hidden="true">
                      {Array.from({ length: METER_BARS }).map((_, i) => (
                        <span
                          key={i}
                          className={i < litBars ? 'lit' : ''}
                          style={{ height: `${i < litBars ? 30 + (i / METER_BARS) * 70 : 14}%` }}
                        />
                      ))}
                    </div>
                    <span className="lobby-status" role="status" aria-live="polite">
                      <span
                        className={`status-dot-sm${micStatus.tone ? ` ${micStatus.tone}` : ''}`}
                      />
                      {isTestingMic ? 'Say hi — you will hear your voice' : micStatus.text}
                    </span>
                  </div>
                </div>
              </div>

              <div className="lobby-device">
                <span className="device-static-icon">
                  <Video className="h-4 w-4" />
                </span>
                <div className="lobby-device-main">
                  <label className="lobby-label" htmlFor="lobbyCamSelect">
                    Camera
                  </label>
                  <div className="lobby-select-row">
                    <select
                      id="lobbyCamSelect"
                      className="live-select"
                      value={cameraDeviceId || ''}
                      onChange={(e) => setCameraDeviceId(e.target.value)}
                    >
                      {devices?.cameraDevices?.length ? (
                        devices.cameraDevices.map((item: any) => (
                          <option key={item.deviceId} value={item.deviceId}>
                            {item.label || 'Camera'}
                          </option>
                        ))
                      ) : (
                        <option value="">No camera found</option>
                      )}
                    </select>
                    {cameraOn ? <span className="lobby-hd">HD</span> : null}
                  </div>
                </div>
              </div>

              <div className="lobby-device">
                <span className="device-static-icon">
                  <Volume2 className="h-4 w-4" />
                </span>
                <div className="lobby-device-main">
                  <label className="lobby-label" htmlFor="lobbySpeakerSelect">
                    Speaker
                  </label>
                  <div className="lobby-select-row">
                    <select
                      id="lobbySpeakerSelect"
                      className="live-select"
                      value={speakerDeviceId || ''}
                      onChange={(e) => {
                        setSpeakerDeviceId(e.target.value);
                        setSpeakerTest('');
                      }}
                    >
                      {devices?.speakerDevices?.length ? (
                        devices.speakerDevices.map((item: any) => (
                          <option key={item.deviceId} value={item.deviceId}>
                            {item.label || 'Speaker'}
                          </option>
                        ))
                      ) : (
                        <option value="">System default</option>
                      )}
                    </select>
                    <button
                      type="button"
                      className="live-btn live-btn-sm"
                      onClick={testSpeaker}
                      disabled={speakerTest === 'playing'}
                    >
                      Test
                    </button>
                  </div>
                  {speakerTest ? (
                    <span className="lobby-status" role="status">
                      <span
                        className={`status-dot-sm${speakerTest === 'done' ? ' good' : speakerTest === 'failed' ? ' bad' : ''}`}
                      />
                      {speakerTest === 'playing'
                        ? 'Playing a test sound…'
                        : speakerTest === 'done'
                          ? 'Did you hear the tone?'
                          : 'Could not play on this speaker'}
                    </span>
                  ) : null}
                </div>
              </div>
            </section>

            {isPasswordValidationRequired ? (
              <section className="lobby-panel" aria-labelledby="lobbyPasswordTitle">
                <h2 className="lobby-section-title" id="lobbyPasswordTitle">
                  <KeyRound className="h-4 w-4" />
                  Meeting password
                </h2>
                <p className="lobby-sub">
                  This meeting is protected. The host can give you the password.
                </p>
                <label className="lobby-label mt-2" htmlFor="lobbyPasswordInput">
                  Password
                </label>
                <input
                  id="lobbyPasswordInput"
                  type="password"
                  className="lobby-input"
                  placeholder="Enter password"
                  value={meetingPassword}
                  maxLength={32}
                  autoComplete="off"
                  aria-invalid={Boolean(passwordError)}
                  aria-describedby={passwordError ? 'lobbyPasswordError' : undefined}
                  onChange={(event) => {
                    setMeetingPassword(event.target.value);
                    if (passwordError) setPasswordError('');
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !isJoinBlocked) {
                      void handleSubmitForm({ withVideo: wantsVideo });
                    }
                  }}
                />
                {passwordError ? (
                  <p className="lobby-error" id="lobbyPasswordError" role="alert">
                    {passwordError}
                  </p>
                ) : null}
              </section>
            ) : null}
          </div>
        </div>

        {mediaError ? (
          <div className="lobby-alert" role="alert">
            <span>{mediaError}</span>
            <button
              type="button"
              className="live-btn live-btn-sm"
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
            <span className="lobby-sub">
              You can still join with audio only if a microphone is available.
            </span>
          </div>
        ) : null}

        {isSetupStalled && !isSetupComplete ? (
          <div className="lobby-alert lobby-alert-warn" role="status">
            <span>
              {!isSocketConnected
                ? 'Still connecting to the server. Check your network, then reload.'
                : !isJitsiConnection
                  ? 'Still connecting to the meeting server. Check your network, then reload.'
                  : !meetingActorUuid
                    ? 'Your session could not be read. Reload, and sign in again if this continues.'
                    : 'This is taking longer than usual. Reload to try again.'}
            </span>
            <button
              type="button"
              className="live-btn live-btn-sm"
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
          </div>
        ) : null}

        <div className="lobby-foot">
          <p className="lobby-foot-note">
            {isJoinBlocked && !isJoining && !isValidatingPassword
              ? isSetupStalled
                ? 'Still waiting on the connection.'
                : 'Getting the meeting ready…'
              : meetState?.hostName
                ? `You are joining ${meetState?.hostName}'s meeting.`
                : 'You are ready to join.'}
          </p>
          <div className="lobby-foot-actions">
            <button type="button" className="live-btn" onClick={cancel}>
              Cancel
            </button>
            <button
              type="button"
              className="live-btn"
              disabled={isJoinBlocked}
              onClick={() => handleSubmitForm({ withVideo: false })}
            >
              <Mic className="h-4 w-4" />
              {joinButtonLabel('Join with mic only')}
            </button>
            {!errors?.['avVideo'] ? (
              <button
                type="button"
                className="live-btn live-btn-primary lobby-start-btn"
                disabled={isJoinBlocked}
                onClick={() => handleSubmitForm({ withVideo: wantsVideo })}
              >
                <Video className="h-4 w-4" />
                {joinButtonLabel('Join Meeting')}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AVModal;
