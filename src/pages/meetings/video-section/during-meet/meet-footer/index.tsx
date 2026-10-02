import CustomTooltip from '@/components/custom/custom-tooltip';
import Loader from '@/components/custom/loader';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useJitsi } from '@/hooks/use-jitsi';
import {
  Check,
  ChevronUp,
  CircleDot,
  Ellipsis,
  Hand,
  Info,
  MessageSquareText,
  Mic,
  MicOff,
  MonitorUp,
  MonitorX,
  PhoneOff,
  Smile,
  Square,
  Users,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useRoom } from '../room-context';
import { ROOM_MENU } from '../room-ui';
import { RECORDING_START_EXPLAINER } from './use-recording';
import EmojiReaction from './widgets/EmojiReaction';

type DeviceOption = { id: string; label: string };

const toOptions = (list: any[] = [], fallback: string): DeviceOption[] =>
  (list || []).map((item: any) => ({ id: item.deviceId, label: item.label || fallback }));

const ToolLabel = ({ children }: { children: ReactNode }) => (
  <span className="live-tool-label">{children}</span>
);

/*
 * Bottom control bar (prototype .live-toolbar). Same actions as the old
 * footer: mic/camera mute and device switching, screen share, participants,
 * chat (unread from the socket), reactions and hand, browser recording with its
 * REST bookkeeping (useRecordingControl in the room context), more, leave.
 */
const MeetFooter = () => {
  const {
    isHost,
    isLocalAudioMuted,
    isLocalVideoMuted,
    isScreenShareEnabled,
    muteLocalAudioTrack,
    muteLocalVideoTrack,
    disableScreenShare,
    enableScreenShare,
    roomAccessRequests,
    devices,
    cameraDeviceId,
    micDeviceId,
    speakerDeviceId,
    setCameraDeviceId,
    setMicDeviceId,
    setSpeakerDeviceId,
    updateLocalVideoTrack,
    updateLocalAudioTrack,
    currentActiveScreenShareId,
    remoteTracks,
    whiteBoardState,
    participantsListing,
    isScreenShareRestricted,
    isHandRaised,
    sendHandRaisedEvent,
  } = useJitsi();
  const {
    access,
    panel,
    togglePanel,
    setDialog,
    canModerate,
    canRecord,
    recording,
    confirm,
    unreadCount,
  } = useRoom();

  const micOptions = toOptions(devices?.micDevices, 'Unknown Microphone');
  const speakerOptions = toOptions(devices?.speakerDevices, 'Unknown Speaker');
  const cameraOptions = toOptions(devices?.cameraDevices, 'Unknown Camera');

  /* Screen share availability, as the old footer worked it out, plus the
     host's "only I can share" switch (the context refuses it anyway). */
  const isWhiteboardActive = Boolean(whiteBoardState?.isWhiteBoardopen);
  const sharerDesktop = currentActiveScreenShareId
    ? remoteTracks?.[currentActiveScreenShareId]?.desktop
    : null;
  const isAnotherUserSharingScreen = Boolean(
    currentActiveScreenShareId && sharerDesktop && !sharerDesktop?.muted,
  );
  const screenSharingName =
    participantsListing?.find((p: any) => p?._id === currentActiveScreenShareId)?._displayName ||
    'Another participant';
  const isRestrictedForMe = Boolean(isScreenShareRestricted && !isHost);
  let shareBlockedReason = '';
  if (!isScreenShareEnabled) {
    if (isWhiteboardActive) {
      shareBlockedReason = `Screen share is off while the whiteboard is open (started by ${whiteBoardState?.startedByName || 'someone'})`;
    } else if (isAnotherUserSharingScreen) {
      shareBlockedReason = `${screenSharingName} is sharing their screen`;
    } else if (isRestrictedForMe) {
      shareBlockedReason = 'Only the host can share';
    }
  }

  const toggleScreenShare = () => {
    if (isScreenShareEnabled) {
      disableScreenShare();
      return;
    }
    if (shareBlockedReason) return;
    enableScreenShare();
  };

  const participantCount = (participantsListing?.length || 0) + 1;
  const lobbyCount = canModerate ? roomAccessRequests?.length || 0 : 0;

  const stopRecordingWithConfirm = () =>
    confirm({
      title: 'Stop recording?',
      text: 'The recording will be saved to this meeting.',
      confirmLabel: 'Stop recording',
      danger: true,
      onConfirm: () => recording.handleRecordingToggle(),
    });

  /* The share picker must open from this confirm click (a user gesture), and
     the person needs to know to pick this tab with its audio. */
  const startRecordingWithConfirm = () =>
    confirm({
      title: 'Start recording?',
      text: RECORDING_START_EXPLAINER,
      confirmLabel: 'Start recording',
      onConfirm: () => recording.handleRecordingToggle(),
    });

  const shareButton = (
    <button
      type="button"
      className={`live-tool${isScreenShareEnabled ? ' on share-on' : ''}${shareBlockedReason ? ' is-disabled' : ''}`}
      aria-pressed={isScreenShareEnabled}
      aria-disabled={Boolean(shareBlockedReason)}
      aria-label={isScreenShareEnabled ? 'Stop sharing' : 'Share screen'}
      onClick={toggleScreenShare}
    >
      {isScreenShareEnabled ? <MonitorX /> : <MonitorUp />}
      <ToolLabel>{isScreenShareEnabled ? 'Stop Sharing' : 'Share Screen'}</ToolLabel>
    </button>
  );

  return (
    <footer className="live-toolbar" role="toolbar" aria-label="Meeting controls">
      <button
        type="button"
        className="live-tool live-sm-up-flex"
        onClick={() => setDialog('info')}
        aria-label="Meeting information"
      >
        <Info />
        <ToolLabel>Info</ToolLabel>
      </button>
      <span className="live-tool-sep live-sm-up" aria-hidden="true" />

      {/* Microphone */}
      <div className="live-split">
        <button
          type="button"
          className={`live-tool${isLocalAudioMuted ? ' control-off' : ''}`}
          aria-pressed={!isLocalAudioMuted}
          aria-label={isLocalAudioMuted ? 'Unmute' : 'Mute'}
          onClick={() => muteLocalAudioTrack()}
        >
          {isLocalAudioMuted ? <MicOff /> : <Mic />}
          <ToolLabel>{isLocalAudioMuted ? 'Unmute' : 'Mute'}</ToolLabel>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger
            className="live-caret live-md-up-flex"
            aria-label="Choose microphone"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className={`${ROOM_MENU} live-device-menu`}>
            <DropdownMenuLabel className="live-menu-h">
              <Mic className="h-3.5 w-3.5" /> Microphone
            </DropdownMenuLabel>
            {micOptions.length ? (
              micOptions.map((mic) => (
                <DropdownMenuItem
                  key={mic.id}
                  onSelect={() => {
                    setMicDeviceId(mic.id);
                    updateLocalAudioTrack(mic.id);
                  }}
                >
                  <span className="live-ellipsis">{mic.label}</span>
                  <Check className={`ml-auto live-check${mic.id === micDeviceId ? ' on' : ''}`} />
                </DropdownMenuItem>
              ))
            ) : (
              <DropdownMenuItem disabled>No microphone found</DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="live-menu-h">
              <Volume2 className="h-3.5 w-3.5" /> Speaker
            </DropdownMenuLabel>
            {speakerOptions.length ? (
              speakerOptions.map((speaker) => (
                <DropdownMenuItem key={speaker.id} onSelect={() => setSpeakerDeviceId(speaker.id)}>
                  <span className="live-ellipsis">{speaker.label}</span>
                  <Check
                    className={`ml-auto live-check${speaker.id === speakerDeviceId ? ' on' : ''}`}
                  />
                </DropdownMenuItem>
              ))
            ) : (
              <DropdownMenuItem disabled>No speakers found</DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Camera */}
      <div className="live-split">
        <button
          type="button"
          className={`live-tool${isLocalVideoMuted ? ' control-off' : ''}`}
          aria-pressed={!isLocalVideoMuted}
          aria-label={isLocalVideoMuted ? 'Start video' : 'Stop video'}
          onClick={() => muteLocalVideoTrack()}
        >
          {isLocalVideoMuted ? <VideoOff /> : <Video />}
          <ToolLabel>{isLocalVideoMuted ? 'Start Video' : 'Stop Video'}</ToolLabel>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger className="live-caret live-md-up-flex" aria-label="Choose camera">
            <ChevronUp className="h-3.5 w-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className={`${ROOM_MENU} live-device-menu`}>
            <DropdownMenuLabel className="live-menu-h">
              <Video className="h-3.5 w-3.5" /> Camera
            </DropdownMenuLabel>
            {cameraOptions.length ? (
              cameraOptions.map((camera) => (
                <DropdownMenuItem
                  key={camera.id}
                  onSelect={() => {
                    setCameraDeviceId(camera.id);
                    updateLocalVideoTrack(camera.id);
                  }}
                >
                  <span className="live-ellipsis">{camera.label}</span>
                  <Check
                    className={`ml-auto live-check${camera.id === cameraDeviceId ? ' on' : ''}`}
                  />
                </DropdownMenuItem>
              ))
            ) : (
              <DropdownMenuItem disabled>No camera found</DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Screen share */}
      {access.SCREEN_SHARING ? (
        <div className="live-split live-sm-up-flex">
          {shareBlockedReason ? (
            <CustomTooltip text={shareBlockedReason} side="top">
              {shareButton}
            </CustomTooltip>
          ) : (
            shareButton
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              className="live-caret live-md-up-flex"
              aria-label="Screen share options"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              side="top"
              align="start"
              className={`${ROOM_MENU} live-device-menu`}
            >
              <DropdownMenuLabel className="live-menu-h">Share</DropdownMenuLabel>
              <DropdownMenuItem
                disabled={Boolean(shareBlockedReason)}
                onSelect={() => toggleScreenShare()}
              >
                {isScreenShareEnabled ? <MonitorX /> : <MonitorUp />}
                {isScreenShareEnabled ? 'Stop sharing' : 'Choose a screen, window or tab'}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <div className="live-menu-note">
                <Volume2 className="h-3.5 w-3.5 shrink-0" />
                <span>
                  System audio is included when the source supports it. Tick &quot;Share audio&quot;
                  in your browser&apos;s share dialog.
                </span>
              </div>
              {shareBlockedReason ? (
                <div className="live-menu-note live-note-warn">{shareBlockedReason}</div>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : null}

      <span className="live-tool-sep" aria-hidden="true" />

      <button
        type="button"
        className={`live-tool${panel === 'participants' ? ' on' : ''}`}
        aria-pressed={panel === 'participants'}
        aria-label={`Participants (${participantCount})${lobbyCount ? `, ${lobbyCount} waiting` : ''}`}
        onClick={() => togglePanel('participants')}
      >
        <Users />
        <ToolLabel>Participants</ToolLabel>
        <span className="live-count">{participantCount}</span>
        {lobbyCount ? (
          <span className="live-count live-count-alert live-count-left">{lobbyCount}</span>
        ) : null}
      </button>

      {access.CHAT ? (
        <button
          type="button"
          className={`live-tool${panel === 'chat' ? ' on' : ''}`}
          aria-pressed={panel === 'chat'}
          aria-label={unreadCount && panel !== 'chat' ? `Chat, ${unreadCount} unread` : 'Chat'}
          onClick={() => togglePanel('chat')}
        >
          <MessageSquareText />
          <ToolLabel>Chat</ToolLabel>
          {unreadCount > 0 && panel !== 'chat' ? (
            <span className="live-count live-count-alert">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          ) : null}
        </button>
      ) : null}

      <DropdownMenu>
        <DropdownMenuTrigger className="live-tool live-sm-up-flex" aria-label="Reactions">
          <Smile />
          <ToolLabel>Reactions</ToolLabel>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="center" className={`${ROOM_MENU} live-react-menu`}>
          <EmojiReaction showRaiseHand={access.RAISE_HAND} />
        </DropdownMenuContent>
      </DropdownMenu>

      {access.RAISE_HAND ? (
        <button
          type="button"
          className={`live-tool${isHandRaised ? ' on' : ''}`}
          aria-pressed={Boolean(isHandRaised)}
          aria-label={isHandRaised ? 'Lower hand' : 'Raise hand'}
          onClick={() => sendHandRaisedEvent()}
        >
          <Hand />
          <ToolLabel>{isHandRaised ? 'Lower hand' : 'Raise hand'}</ToolLabel>
        </button>
      ) : null}

      {canRecord ? (
        recording.isActiveRecording ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              className="live-tool on rec-on live-sm-up-flex"
              aria-label="Recording options"
            >
              {recording.recordingLoader ? <Loader variant="white" /> : <CircleDot />}
              <ToolLabel>Recording</ToolLabel>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              side="top"
              align="center"
              className={`${ROOM_MENU} live-device-menu`}
            >
              <DropdownMenuItem variant="destructive" onSelect={stopRecordingWithConfirm}>
                <Square /> Stop recording
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <button
            type="button"
            className="live-tool live-sm-up-flex"
            aria-label="Start recording"
            disabled={recording.recordingLoader}
            onClick={startRecordingWithConfirm}
          >
            {recording.recordingLoader ? <Loader variant="white" /> : <CircleDot />}
            <ToolLabel>Record</ToolLabel>
          </button>
        )
      ) : null}

      <button
        type="button"
        className={`live-tool${panel === 'more' ? ' on' : ''}`}
        aria-pressed={panel === 'more'}
        aria-label="More options"
        onClick={() => togglePanel('more')}
      >
        <Ellipsis />
        <ToolLabel>More</ToolLabel>
      </button>

      <span className="live-tool-sep" aria-hidden="true" />
      <button
        type="button"
        className="live-leave"
        aria-label="Leave meeting"
        onClick={() => setDialog('end')}
      >
        <PhoneOff className="h-5 w-5" />
        <span className="live-sm-up">Leave</span>
      </button>
    </footer>
  );
};

export default MeetFooter;
