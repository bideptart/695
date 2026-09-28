import { useJitsi } from '@/hooks/use-jitsi';
import { useEffect, useState } from 'react';
import { getGridClasses } from '../utils';
import RemoteTrackContainer from './remote-track-container';
import PersentationTrackContainer from './presenting-track-container';
import MeetingHeader from './meeting-header';
import Whiteboard from './whiteboard';

const normalizeParticipantId = (id: unknown) => {
  if (!id) return '';
  const raw = String(id).trim();
  return raw.includes('/') ? raw.split('/').pop() || raw : raw;
};

const resolveTrackKey = (participantId: string, remoteTracks: Record<string, any>) => {
  if (!participantId) return '';
  if (remoteTracks?.[participantId]) return participantId;
  const normalizedId = normalizeParticipantId(participantId);
  const matched = Object.keys(remoteTracks || {}).find(
    (key) => key === participantId || normalizeParticipantId(key) === normalizedId,
  );
  return matched || participantId;
};

const DuringMeet = ({ meetingData }: { meetingData?: any }) => {
  const {
    participantsListing,
    whiteBoardState,
    remoteTracks,
    participantsIds,
  } = useJitsi();

  const [viewType, setViewType] = useState('grid');
  const isWhiteboardActive = Boolean(whiteBoardState?.isWhiteBoardopen);
  const participantIdsFromState = Array.from(
    new Set([
      ...Array.from(participantsIds || []).map((id) => normalizeParticipantId(id)),
      ...(participantsListing || []).map((participant: any) => normalizeParticipantId(participant?._id)),
    ].filter(Boolean)),
  );
  const participantIdsFromTracks = Array.from(
    new Set(Object.keys(remoteTracks || {}).map((id) => normalizeParticipantId(id)).filter(Boolean)),
  );
  const remoteParticipantIds =
    participantIdsFromState.length > 0 ? participantIdsFromState : participantIdsFromTracks;
  const remoteParticipantCount = remoteParticipantIds.length;
  const hasRemoteDesktopShare = remoteParticipantIds.some((participantId) => {
    const trackKey = resolveTrackKey(participantId, remoteTracks || {});
    const desktopTrack = remoteTracks?.[trackKey]?.desktop;
    return Boolean(desktopTrack?.stream) && !desktopTrack?.isMuted?.() && !desktopTrack?.muted;
  });
  const hasSharedScreen = hasRemoteDesktopShare;
  const shouldUsePresentationMode =
    (isWhiteboardActive && remoteParticipantCount > 0) ||
    (hasSharedScreen && remoteParticipantCount > 1);

  useEffect(() => {
    const nextViewType = shouldUsePresentationMode ? 'presentation' : 'grid';
    setViewType((prevViewType) => (prevViewType === nextViewType ? prevViewType : nextViewType));
  }, [shouldUsePresentationMode]);

  // Keep remote audio attached even when whiteboard/presentation hides participant tiles.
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

  const openPresentationMode = () => {
    if (shouldUsePresentationMode) {
      setViewType('presentation');
    }
  };

  return (
    <div className="w-full flex sm:flex-row xs:flex-col md:min-h-screen xs:min-h-0 overflow-hidden">
      <div className="w-full sm:h-screen xs:h-auto flex flex-col relative">
        <MeetingHeader apiMeetingData={meetingData} />

        <div className="flex h-[calc(100%_-_4.5rem)] min-h-0 py-3 bg-black gap-4">
          <div className="w-full h-full min-h-0">
            {viewType === 'presentation' ? (
              <div className={`grid grid-rows-1 gap-4 w-full h-full p-4 ${remoteParticipantCount > 0 ? 'grid-cols-5' : ''}`}>
                {isWhiteboardActive ? (
                  <div className={remoteParticipantCount > 0 ? 'col-span-4 h-full' : 'w-full h-full'}>
                    <Whiteboard />
                  </div>
                ) : hasSharedScreen ? (
                  <PersentationTrackContainer extraClasses={remoteParticipantCount > 0 ? 'col-span-4 h-full' : 'w-full h-full'} />
                ) : (
                  <div className={`${remoteParticipantCount > 0 ? 'col-span-4' : 'w-full'} h-full bg-gray-900 rounded-xl flex items-center justify-center text-gray-400`}>
                    Waiting for participant video
                  </div>
                )}
                {remoteParticipantCount > 0 && (
                  <div className="h-full min-h-0 overflow-y-auto overflow-x-hidden pr-2">
                    <div className="grid grid-cols-1 gap-4 h-fit auto-rows-[minmax(140px,auto)] content-start">
                      <RemoteTrackContainer
                        onTileClick={openPresentationMode}
                        hideActiveShareParticipantTile={!isWhiteboardActive}
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="h-full min-h-0 overflow-y-auto overflow-x-hidden">
                <div
                  className={`grid ${getGridClasses(remoteParticipantCount || 0)} m-auto min-h-full h-fit w-full gap-2 pt-0 p-4 place-items-center`}
                >
                  {remoteParticipantCount > 0 ? (
                    <RemoteTrackContainer onTileClick={openPresentationMode} />
                  ) : (
                    <div className="w-full h-full bg-gray-900 rounded-xl flex items-center justify-center text-gray-400">
                      Waiting for participants to join
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
        <div id="RemoteAudioContainer" className="hidden" />
      </div>
    </div>
  );
};

export default DuringMeet;
