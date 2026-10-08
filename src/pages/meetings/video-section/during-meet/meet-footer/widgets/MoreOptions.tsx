import { useJitsi } from '@/hooks/use-jitsi';
import { handleAlert } from '@/lib/utils';
import {
  Captions,
  ChevronRight,
  CircleDot,
  Copy,
  Fullscreen,
  Gauge,
  Hand,
  Image as ImageIcon,
  Info,
  Lock,
  Mic,
  PenLine,
  SlidersHorizontal,
  UserLock,
  UserPlus,
  EyeOff,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useRoom } from '../../room-context';
import { LiveSwitch } from '../../room-ui';
import { normalizeParticipantId } from '../../room-utils';
import { RECORDING_START_EXPLAINER } from '../use-recording';
import EmojiReaction from './EmojiReaction';

const videoQualityOptions: Array<{
  label: string;
  hint: string;
  value: 'auto' | 'low' | 'standard' | 'high';
}> = [
  { label: 'Auto', hint: 'Adjusts with meeting size', value: 'auto' },
  { label: 'Low', hint: '180p · saves data', value: 'low' },
  { label: 'Standard', hint: '360p', value: 'standard' },
  { label: 'High', hint: '720p', value: 'high' },
];

const subtitleLanguageOptions: Array<{ label: string; value: 'en' | 'hi' | 'es' }> = [
  { label: 'English', value: 'en' },
  { label: 'Hindi', value: 'hi' },
  { label: 'Spanish', value: 'es' },
];

const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <div className={`live-more-card ${className}`}>{children}</div>
);

const RowButton = ({
  icon,
  title,
  desc,
  onClick,
  disabled = false,
}: {
  icon: ReactNode;
  title: string;
  desc: string;
  onClick: () => void;
  disabled?: boolean;
}) => (
  <button type="button" className="live-row-btn" onClick={onClick} disabled={disabled}>
    <span className="live-more-icon">{icon}</span>
    <span className="live-row-text">
      <span className="live-more-title">{title}</span>
      <span className="live-desc">{desc}</span>
    </span>
    <ChevronRight className="live-muted h-4 w-4 shrink-0" />
  </button>
);

/*
 * "More options" side-panel content (prototype #liveMoreMenu), grouped as
 * Meeting / Audio / Video / Accessibility. Everything here is wired to the
 * Jitsi context; prototype-only cards (Q&A, Notes & Coach, participant
 * permission toggles, demo controls) have no backend and are left out.
 */
const MoreOptions = () => {
  const {
    localVideoTrack,
    isLocalVideoMuted,
    handleWhiteBoard,
    whiteBoardState,
    userID,
    userName,
    isUserSubtitlesOn,
    subtitleLanguage,
    enableSubtitles,
    disableSubtitles,
    isSelfViewHidden,
    toggleSelfView,
    isRoomLocked,
    toggleRoomLock,
    isScreenShareRestricted,
    toggleScreenShareRestriction,
    videoQualityPreference,
    setVideoQualityPreference,
    isScreenShareEnabled,
    currentActiveScreenShareId,
    remoteTracks,
    participantsListing,
    devices,
    micDeviceId,
    speakerDeviceId,
    setMicDeviceId,
    setSpeakerDeviceId,
    updateLocalAudioTrack,
  } = useJitsi();
  const {
    access,
    canInvite,
    canModerate,
    canRecord,
    canMeetingSettings,
    setInvite,
    setDialog,
    setViewType,
    copy,
    meetingLink,
    toggleFullscreen,
    isFullscreen,
    confirm,
    recording,
  } = useRoom();
  const [audioOpen, setAudioOpen] = useState(false);
  const [captionLanguage, setCaptionLanguage] = useState<'en' | 'hi' | 'es'>(
    (subtitleLanguage as 'en' | 'hi' | 'es') || 'en',
  );

  /* Whiteboard rules from the old More menu: only its starter can close it,
     and it cannot open while someone shares a screen. */
  const isWhiteboardActive = Boolean(whiteBoardState?.isWhiteBoardopen);
  const isWhiteboardOwner =
    normalizeParticipantId(whiteBoardState?.startedBy || '') ===
    normalizeParticipantId(userID || '');
  const remoteDesktop = currentActiveScreenShareId
    ? remoteTracks?.[currentActiveScreenShareId]?.desktop
    : null;
  const isAnyoneSharingScreen =
    isScreenShareEnabled || Boolean(remoteDesktop && !remoteDesktop?.muted);
  const screenSharingName = isScreenShareEnabled
    ? 'You are'
    : `${participantsListing?.find((p: any) => p?._id === currentActiveScreenShareId)?._displayName || 'Another participant'} is`;
  const isWhiteboardDisabled =
    (isWhiteboardActive && !isWhiteboardOwner) || (!isWhiteboardActive && isAnyoneSharingScreen);

  const toggleWhiteboard = () => {
    if (isWhiteboardActive && !isWhiteboardOwner) {
      setViewType('whiteboard');
      return;
    }
    if (isWhiteboardDisabled) return;
    handleWhiteBoard({
      isWhiteBoardopen: !isWhiteboardActive,
      startedBy: userID,
      startedByName: userName,
    });
    setViewType(isWhiteboardActive ? 'grid' : 'whiteboard');
  };

  const openEffects = () => {
    if (!localVideoTrack?.stream || isLocalVideoMuted) {
      handleAlert({ type: 'error', text: 'Please turn on your camera' });
      return;
    }
    setDialog('effects');
  };

  const onLockChange = (next: boolean) => {
    if (!next) {
      void toggleRoomLock();
      return;
    }
    confirm({
      title: 'Lock this meeting?',
      text: 'No one else will be able to join, including people waiting in the lobby.',
      confirmLabel: 'Lock meeting',
      onConfirm: () => toggleRoomLock(),
    });
  };

  const micOptions = (devices?.micDevices || []).map((d: any) => ({
    id: d.deviceId,
    label: d.label || 'Unknown Microphone',
  }));
  const speakerOptions = (devices?.speakerDevices || []).map((d: any) => ({
    id: d.deviceId,
    label: d.label || 'Unknown Speaker',
  }));

  return (
    <div className="live-more-scroll">
      <Card className="live-xs-only-block">
        <div className="live-more-title">Quick controls</div>
        <EmojiReaction showRaiseHand={false} />
        <div className="live-quick-row">
          {access.RAISE_HAND ? <QuickHand /> : null}
          <button type="button" className="live-mini-btn" onClick={() => setDialog('info')}>
            <Info className="h-3.5 w-3.5" />
            Info
          </button>
          {canRecord ? (
            <button
              type="button"
              className="live-mini-btn"
              disabled={recording.recordingLoader}
              onClick={() =>
                recording.isActiveRecording
                  ? confirm({
                      title: 'Stop recording?',
                      text: 'The recording will be saved to this meeting.',
                      confirmLabel: 'Stop recording',
                      danger: true,
                      onConfirm: () => recording.handleRecordingToggle(),
                    })
                  : confirm({
                      title: 'Start recording?',
                      text: RECORDING_START_EXPLAINER,
                      confirmLabel: 'Start recording',
                      onConfirm: () => recording.handleRecordingToggle(),
                    })
              }
            >
              <CircleDot className="h-3.5 w-3.5" />
              {recording.isActiveRecording ? 'Stop recording' : 'Start recording'}
            </button>
          ) : null}
        </div>
      </Card>

      <h3 className="live-dlg-h live-more-sec">Meeting</h3>
      <Card>
        <div className="live-perm-row">
          <RowButton
            icon={<Info className="h-4 w-4" />}
            title="Meeting information"
            desc="Meeting ID, link and duration"
            onClick={() => setDialog('info')}
          />
        </div>
        <div className="live-perm-row">
          <RowButton
            icon={<Fullscreen className="h-4 w-4" />}
            title={isFullscreen ? 'Exit full screen' : 'Full screen'}
            desc="Fill your screen with the meeting"
            onClick={toggleFullscreen}
          />
        </div>
      </Card>

      {canInvite ? (
        <Card>
          <div className="live-card-head">
            <span className="live-more-icon">
              <UserPlus className="h-4 w-4" />
            </span>
            <div className="live-row-text">
              <div className="live-more-title">Invite participants</div>
              <div className="live-desc">Add more users to this meeting</div>
            </div>
          </div>
          <div className="live-card-actions">
            <button
              type="button"
              className="live-mini-btn live-mini-primary"
              onClick={() => setInvite('members')}
            >
              Invite Members
            </button>
            <button
              type="button"
              className="live-mini-btn live-mini-primary"
              onClick={() => setInvite('others')}
            >
              Invite Others
            </button>
            <button
              type="button"
              className="live-mini-btn"
              onClick={() => copy(meetingLink, 'Meeting link copied')}
            >
              <Copy className="h-3.5 w-3.5" />
              Copy meeting link
            </button>
          </div>
        </Card>
      ) : null}

      {access.WHITEBOARD ? (
        <Card>
          <RowButton
            icon={<PenLine className="h-4 w-4" />}
            title={
              isWhiteboardActive
                ? isWhiteboardOwner
                  ? 'Stop whiteboard'
                  : 'Open whiteboard'
                : 'Start whiteboard'
            }
            desc={
              isWhiteboardActive
                ? isWhiteboardOwner
                  ? 'Switch off the shared whiteboard'
                  : `${whiteBoardState?.startedByName || 'Another participant'} is sharing a whiteboard`
                : isAnyoneSharingScreen
                  ? `${screenSharingName} sharing a screen`
                  : 'Open collaborative whiteboard'
            }
            disabled={!isWhiteboardActive && isAnyoneSharingScreen}
            onClick={toggleWhiteboard}
          />
        </Card>
      ) : null}

      <Card>
        <div className="live-card-head">
          <span className="live-more-icon">
            <EyeOff className="h-4 w-4" />
          </span>
          <div className="live-row-text">
            <div className="live-more-title">
              {isSelfViewHidden ? 'Show my tile' : 'Hide my tile'}
            </div>
            <div className="live-desc">
              Remove your own video from the gallery. Others still see you.
            </div>
          </div>
          <button
            type="button"
            className="live-mini-btn"
            aria-pressed={Boolean(isSelfViewHidden)}
            onClick={() => toggleSelfView()}
          >
            {isSelfViewHidden ? 'Show' : 'Hide'}
          </button>
        </div>
      </Card>

      {canModerate ? (
        <>
          <Card>
            <div className="live-card-head">
              <span className="live-more-icon live-more-icon-warn">
                <Lock className="h-4 w-4" />
              </span>
              <div className="live-row-text">
                <label className="live-more-title" htmlFor="liveLockSwitch">
                  Lock meeting
                </label>
                <div className="live-desc">Stop anyone else from joining, including the lobby</div>
              </div>
              <LiveSwitch
                id="liveLockSwitch"
                label="Lock meeting"
                checked={Boolean(isRoomLocked)}
                onChange={onLockChange}
              />
            </div>
          </Card>
          <Card>
            <div className="live-card-head">
              <span className="live-more-icon">
                <UserLock className="h-4 w-4" />
              </span>
              <div className="live-row-text">
                <label className="live-more-title" htmlFor="liveOnlyShareSwitch">
                  Only I can share
                </label>
                <div className="live-desc">Stop participants from sharing their screen</div>
              </div>
              <LiveSwitch
                id="liveOnlyShareSwitch"
                label="Only I can share"
                checked={Boolean(isScreenShareRestricted)}
                onChange={() => toggleScreenShareRestriction()}
              />
            </div>
          </Card>
        </>
      ) : null}

      {canMeetingSettings ? (
        <Card>
          <RowButton
            icon={<SlidersHorizontal className="h-4 w-4" />}
            title="Meeting settings"
            desc="Meeting ID, link, host and duration"
            onClick={() => setDialog('info')}
          />
        </Card>
      ) : null}

      <h3 className="live-dlg-h live-more-sec">Audio</h3>
      <Card>
        <RowButton
          icon={<Mic className="h-4 w-4" />}
          title="Audio settings"
          desc="Choose your microphone and speaker"
          onClick={() => setAudioOpen((v) => !v)}
        />
        {audioOpen ? (
          <div className="live-audio-settings">
            <label className="live-field">
              <span className="live-desc">Microphone</span>
              <select
                className="live-select"
                value={micDeviceId || ''}
                onChange={(e) => {
                  setMicDeviceId(e.target.value);
                  updateLocalAudioTrack(e.target.value);
                }}
              >
                {micOptions.length ? (
                  micOptions.map((o: any) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))
                ) : (
                  <option value="">No microphone found</option>
                )}
              </select>
            </label>
            <label className="live-field">
              <span className="live-desc">Speaker</span>
              <select
                className="live-select"
                value={speakerDeviceId || ''}
                onChange={(e) => setSpeakerDeviceId(e.target.value)}
              >
                {speakerOptions.length ? (
                  speakerOptions.map((o: any) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))
                ) : (
                  <option value="">No speakers found</option>
                )}
              </select>
            </label>
          </div>
        ) : null}
      </Card>

      <h3 className="live-dlg-h live-more-sec">Video</h3>
      <Card>
        <RowButton
          icon={<ImageIcon className="h-4 w-4" />}
          title="Background & effects"
          desc="Blur or replace your background"
          onClick={openEffects}
        />
      </Card>
      <Card>
        <div className="live-card-head">
          <span className="live-more-icon">
            <Gauge className="h-4 w-4" />
          </span>
          <div className="live-row-text">
            <div className="live-more-title">Video quality</div>
            <div className="live-desc">
              {videoQualityPreference === 'auto'
                ? 'Automatic — drops as the meeting grows'
                : `Fixed at ${videoQualityOptions.find((o) => o.value === videoQualityPreference)?.hint || ''}`}
            </div>
          </div>
        </div>
        <div className="live-seg live-seg-purple" role="group" aria-label="Video quality">
          {videoQualityOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              title={option.hint}
              aria-pressed={videoQualityPreference === option.value}
              className={videoQualityPreference === option.value ? 'active' : ''}
              onClick={() => setVideoQualityPreference(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </Card>

      {access.TRANSCRIPTION ? (
        <>
          <h3 className="live-dlg-h live-more-sec">Accessibility</h3>
          <Card>
            <div className="live-card-head">
              <span className="live-more-icon">
                <Captions className="h-4 w-4" />
              </span>
              <div className="live-row-text">
                <label className="live-more-title" htmlFor="liveCaptionsSwitch">
                  Captions
                </label>
                <div className="live-desc">
                  {isUserSubtitlesOn
                    ? `On · ${String(subtitleLanguage || 'en').toUpperCase()}`
                    : 'Show live captions over the video'}
                </div>
              </div>
              <LiveSwitch
                id="liveCaptionsSwitch"
                label="Captions"
                checked={Boolean(isUserSubtitlesOn)}
                onChange={(next) => (next ? enableSubtitles(captionLanguage) : disableSubtitles())}
              />
            </div>
            <label className="live-field live-field-row">
              <span className="live-desc">Caption language</span>
              <select
                className="live-select"
                value={captionLanguage}
                onChange={(e) => {
                  const next = e.target.value as 'en' | 'hi' | 'es';
                  setCaptionLanguage(next);
                  if (isUserSubtitlesOn) enableSubtitles(next);
                }}
              >
                {subtitleLanguageOptions.map((language) => (
                  <option key={language.value} value={language.value}>
                    {language.label}
                  </option>
                ))}
              </select>
            </label>
          </Card>
        </>
      ) : null}
    </div>
  );
};

const QuickHand = () => {
  const { isHandRaised, sendHandRaisedEvent } = useJitsi();
  return (
    <button
      type="button"
      className={`live-mini-btn${isHandRaised ? ' on' : ''}`}
      aria-pressed={Boolean(isHandRaised)}
      onClick={() => sendHandRaisedEvent()}
    >
      <Hand className="h-3.5 w-3.5" />
      {isHandRaised ? 'Lower hand' : 'Raise hand'}
    </button>
  );
};

export default MoreOptions;
