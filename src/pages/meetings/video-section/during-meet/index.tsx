import '@/styles/video-redesign.css';
import '../room.css';
import { useJitsi } from '@/hooks/use-jitsi';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { useMeetingSessionId } from '@/hooks/use-meeting-session-id';
import { toggleBackgroundEffect } from '@/services/jitsi/virtual-background/toggleBackgroundsEffect';
import { adjustmentsActive } from '@/lib/meeting-media-prefs';
import { useEffect, useRef } from 'react';
import { joinPrefs } from '../room-prefs';
import LiveCaptions from './captions';
import ConnectionAlert from './connection-alert';
import LiveHeader from './live-header';
import LobbyAlerts from './lobby-alerts';
import MeetFooter from './meet-footer';
import { RoomProvider, useRoom } from './room-context';
import RoomDialogs from './room-dialogs';
import SidePanel from './side-panel';
import Stage from './stage';
import { useWhiteboardSync } from './whiteboard';

/*
 * Carries choices from the pre-join screen into the call once the local
 * tracks exist: a muted microphone, and the background picked on the preview
 * (the preview track is disposed on join, so its effect is re-applied to the
 * real camera track).
 */
const JoinCarryOver = () => {
  const {
    localAudioTrack,
    isLocalAudioMuted,
    muteLocalAudioTrack,
    localVideoTrack,
    virtualBackgroundOptions,
  } = useJitsi();
  const { bumpLocalVideo } = useRoom();
  const appliedToTrackRef = useRef<any>(null);

  useEffect(() => {
    if (!joinPrefs.micOff || !localAudioTrack) return;
    joinPrefs.micOff = false;
    if (!isLocalAudioMuted) muteLocalAudioTrack();
  }, [localAudioTrack, isLocalAudioMuted, muteLocalAudioTrack]);

  useEffect(() => {
    if (!localVideoTrack || appliedToTrackRef.current === localVideoTrack) return;
    appliedToTrackRef.current = localVideoTrack;
    // A background and/or the popup's picture adjustments (auto lighting, touch-up, sliders).
    if (!virtualBackgroundOptions?.backgroundEffectEnabled && !adjustmentsActive()) return;
    void toggleBackgroundEffect(virtualBackgroundOptions, localVideoTrack).then(() =>
      bumpLocalVideo(),
    );
  }, [localVideoTrack]);

  return null;
};

const RoomLayout = () => {
  const { panel } = useRoom();
  return (
    <div className={`vmx-room live-room${panel ? ' panel-open' : ''}`}>
      <LobbyAlerts />
      <ConnectionAlert />
      <LiveHeader />
      <div className="live-body">
        <Stage />
        <SidePanel />
      </div>
      <MeetFooter />
      <RoomDialogs />
      <JoinCarryOver />
    </div>
  );
};

const DuringMeet = ({
  meetState,
  apiMeetingData,
  viewType,
  setViewType,
  meetingData,
}: {
  meetState: any;
  apiMeetingData: any;
  viewType: string;
  setViewType: any;
  meetingData?: any;
}) => {
  const {
    whiteBoardState,
    remoteTracks,
    participantsIds,
    currentActiveScreenShareId,
    isRoomJoined,
    userID,
    roomCode,
    localVideoTrack,
    localAudioTrack,
    isScreenShareEnabled,
    clearPresentationFocus,
  } = useJitsi();
  const { user } = useUser();
  const meetingSessionId = useMeetingSessionId();
  const attendeeName =
    [user?.user_info?.first_name, user?.user_info?.last_name].filter(Boolean).join(' ') ||
    user?.guest_info?.name ||
    '';
  const attendeeEmail = user?.user_info?.email || user?.email || user?.guest_info?.email || '';
  const { socketEventsManager } = useSocketEvents();
  const meetingActorUuid = user?.uuid || user?.guest_info?.uuid;
  const whiteboardWasActiveRef = useRef(false);
  const isWhiteboardActive = Boolean(whiteBoardState?.isWhiteBoardopen);
  /* Whiteboard strokes are synced for the whole meeting, not only while the
     board is on screen. */
  useWhiteboardSync();

  /* The old gallery set currentActiveScreenShareId on a tile click. Pinning
     is local now, so drop any stale click-focus (a real share is kept). */
  useEffect(() => {
    clearPresentationFocus();
  }, []);

  useEffect(() => {
    const handleConfirmedUnload = (event: PageTransitionEvent) => {
      if (event.persisted) return;

      if (user?.uuid) {
        socketEventsManager?.emit(
          'user-presence-update',
          {
            doc: {
              userId: user?.user_info?.extension,
              domain: user?.sip_credentials?.domain,
              uuid: user?.uuid,
              status: 'online',
              onCall: false,
              timeObj: {
                holiday_start_date: null,
                holiday_end_date: null,
              },
            },
          },
          (response: any) => {
            console.log('User-presence-update:', response);
          },
        );
      }
      if (localVideoTrack) {
        localVideoTrack.dispose();
      }
      if (localAudioTrack) {
        localAudioTrack.dispose();
      }
    };

    window.addEventListener('pagehide', handleConfirmedUnload);
    return () => {
      window.removeEventListener('pagehide', handleConfirmedUnload);
    };
  }, [localVideoTrack, localAudioTrack, socketEventsManager, user]);

  useEffect(() => {
    if (isWhiteboardActive && !whiteboardWasActiveRef.current) {
      setViewType('whiteboard');
      whiteboardWasActiveRef.current = true;
      return;
    }

    if (!isWhiteboardActive && whiteboardWasActiveRef.current) {
      if (viewType === 'whiteboard') {
        const hasActivePresentation = Boolean(currentActiveScreenShareId || isScreenShareEnabled);
        setViewType(hasActivePresentation ? 'presentation' : 'grid');
      }
      whiteboardWasActiveRef.current = false;
    }
  }, [isWhiteboardActive, currentActiveScreenShareId, isScreenShareEnabled, viewType]);

  useEffect(() => {
    if (isRoomJoined && user?.uuid) {
      socketEventsManager?.emit(
        'user-presence-update',
        {
          doc: {
            userId: user?.user_info?.extension,
            domain: user?.sip_credentials?.domain,
            uuid: user?.uuid,
            status: 'online',
            onCall: true,
            timeObj: {
              holiday_start_date: null,
              holiday_end_date: null,
            },
          },
        },
        (response: any) => {
          console.log('User-presence-update:', response);
        },
      );
    }

    if (isRoomJoined && meetingActorUuid) {
      socketEventsManager?.emit(
        'meeting-participant-user-insert',
        {
          jid: userID,
          meetingId: roomCode,
          userUuid: meetingActorUuid,
          /* Who joined, so the meeting's attendee list can name them (a guest
             or a colleague who came by link is not on the invite list). */
          name: attendeeName,
          email: attendeeEmail,
          extension: user?.user_info?.extension || '',
          type: user?.uuid ? 'USER' : 'GUEST',
          sessionId: meetingSessionId,
        },
        (response: any) => {
          console.log('meeting-participant-user-insert:', response);
        },
      );
    }
  }, [isRoomJoined, meetingActorUuid, user?.uuid]);

  // Keep remote audio attached whatever the stage shows (tiles come and go).
  useEffect(() => {
    const audioContainer = document.getElementById('RemoteAudioContainer');
    if (!audioContainer) return;

    const activeParticipantIds = new Set(Array.from(participantsIds || []));

    activeParticipantIds.forEach((participantId) => {
      const audioTrack = remoteTracks?.[participantId]?.audio;
      if (!audioTrack) return;

      const audioId = `audio_remote_${participantId}`;
      let audioElement = document.getElementById(audioId) as HTMLAudioElement | null;

      if (!audioElement) {
        audioElement = document.createElement('audio');
        audioElement.autoplay = true;
        audioElement.controls = false;
        audioElement.muted = false;
        audioElement.id = audioId;
        audioContainer.appendChild(audioElement);
      }

      try {
        if (audioElement.srcObject !== audioTrack?.stream) {
          audioTrack.attach(audioElement);
        }
      } catch (err) {
        console.log('Remote audio attach error', err);
      }
    });

    const audioElements = audioContainer.querySelectorAll('audio[id^="audio_remote_"]');
    audioElements.forEach((element) => {
      const participantId = element.id.replace('audio_remote_', '');
      if (!activeParticipantIds.has(participantId)) {
        element.remove();
      }
    });
  }, [participantsIds, remoteTracks, viewType]);

  return (
    <RoomProvider
      meetState={meetState}
      apiMeetingData={apiMeetingData}
      meetingData={meetingData}
      viewType={viewType}
      setViewType={setViewType}
    >
      <RoomLayout />
      {/* Outside the room layout so it is mounted before any tile and never
          re-created by a layout change. */}
      <div id="RemoteAudioContainer" hidden />
      {/* Browser speech captions + transcript history for the whole call. */}
      <LiveCaptions />
    </RoomProvider>
  );
};

export default DuringMeet;
