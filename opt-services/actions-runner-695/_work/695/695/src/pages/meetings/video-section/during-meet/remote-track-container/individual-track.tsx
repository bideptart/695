import { useJitsi } from '@/hooks/use-jitsi';
import { useEffect } from 'react';
import { isSpeakingLevel } from '../room-utils';
import { findConnectionStats, LiveTile, type TileModel, type TileVariant } from '../stage/tile';

const isTrackMuted = (track: any) => Boolean(!track || track?.muted || track?.isMuted?.());

/** Tile model for one remote participant. As before, the tile prefers a live
    desktop track over the camera, unless the stage is already showing that
    screen in its share area (`preferCamera`). */
export const useRemoteTileModel = (participantId: string, preferCamera = false): TileModel => {
  const { remoteTracks, participantsListing, remoteHandRaised, audioLevels, connectionQuality } =
    useJitsi();
  const tracks = remoteTracks?.[participantId] || {};
  const desktop = tracks?.desktop;
  const videoTrack =
    !preferCamera && desktop && !isTrackMuted(desktop) ? desktop : tracks?.camera || null;
  const audioTrack = tracks?.audio || null;
  const participant = participantsListing?.find((p: any) => p?._id === participantId);
  const name = participant?._displayName || 'Guest';
  const isScreen = videoTrack?.videoType === 'desktop';
  const videoMuted = isTrackMuted(videoTrack);
  const audioMuted = audioTrack ? Boolean(audioTrack?.isMuted?.()) : true;
  const level = audioLevels?.[participantId] || 0;

  return {
    id: participantId,
    name,
    isLocal: false,
    isParticipantHost: participant?.getProperty?.('isHost') === 'true',
    stream: videoTrack?.stream || null,
    hasVideo: !videoMuted && Boolean(videoTrack?.stream),
    mirrored: false,
    contain: isScreen,
    audioMuted,
    videoMuted,
    handRaised: Boolean(remoteHandRaised?.includes(participantId)),
    speaking: !audioMuted && isSpeakingLevel(level),
    stats: findConnectionStats(connectionQuality || {}, participantId),
    cameraCaption: videoTrack ? (videoMuted ? 'Camera off' : '') : 'Camera off',
  };
};

const IndividualTrack = ({
  participantId,
  variant,
  selected = false,
  preferCamera = false,
}: {
  participantId: string;
  variant: TileVariant;
  selected?: boolean;
  preferCamera?: boolean;
}) => {
  const { remoteTracks } = useJitsi();
  const tile = useRemoteTileModel(participantId, preferCamera);
  const audioTrack = remoteTracks?.[participantId]?.audio;

  /* Unchanged from the old tile: make sure this participant has an <audio> in
     #RemoteAudioContainer. DuringMeet also keeps that container in sync. */
  useEffect(() => {
    if (!audioTrack) return;
    const isElementAvailable = document.getElementById(`audio_remote_${participantId}`);
    if (isElementAvailable) return;
    const audioElement = document.createElement('audio');
    audioElement.autoplay = true;
    audioElement.controls = false;
    audioElement.muted = false;
    audioElement.id = `audio_remote_${participantId}`;
    const container = document.getElementById('RemoteAudioContainer');
    if (container) {
      container.appendChild(audioElement);
      audioTrack.attach(audioElement);
    }
  }, [audioTrack, participantId]);

  return <LiveTile tile={tile} variant={variant} selected={selected} />;
};

export default IndividualTrack;
