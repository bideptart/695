import { useJitsi } from '@/hooks/use-jitsi';
import { useMemo } from 'react';
import { mediaPrefs } from '@/lib/meeting-media-prefs';
import { useRoom } from '../room-context';
import { isSpeakingLevel } from '../room-utils';
import { findConnectionStats, LiveTile, type TileModel, type TileVariant } from '../stage/tile';

/** The local participant's id in the conference ('' before joining). */
export const useLocalParticipantId = () => {
  const { roomInstance } = useJitsi();
  return useMemo(() => {
    try {
      if (!roomInstance || typeof roomInstance?.myUserId !== 'function') return '';
      return roomInstance.myUserId() || '';
    } catch {
      return '';
    }
  }, [roomInstance]);
};

/** Tile model for yourself. Your own camera only, never your shared screen:
    that is shown in the stage's share area with the "You are sharing" banner. */
export const useLocalTileModel = (): TileModel => {
  const {
    localVideoTrack,
    localAudioTrack,
    isLocalVideoMuted,
    isLocalAudioMuted,
    isHandRaised,
    isHost,
    audioLevels,
    connectionQuality,
  } = useJitsi();
  const { selfName } = useRoom();
  const localId = useLocalParticipantId();
  const audioMuted = Boolean(isLocalAudioMuted || !localAudioTrack);
  const stream: MediaStream | null = localVideoTrack?.stream || null;
  const hasVideo = Boolean(!isLocalVideoMuted && stream);
  const level = localId ? audioLevels?.[localId] || 0 : 0;

  return {
    id: localId || 'local',
    name: selfName,
    isLocal: true,
    isParticipantHost: Boolean(isHost),
    stream,
    hasVideo,
    // "Mirror my video" from the join popup; self-view only, others never see it mirrored.
    mirrored: mediaPrefs.mirror,
    contain: false,
    audioMuted,
    videoMuted: !hasVideo,
    handRaised: Boolean(isHandRaised),
    speaking: !audioMuted && isSpeakingLevel(level),
    stats: findConnectionStats(connectionQuality || {}, localId),
    cameraCaption: localVideoTrack ? (hasVideo ? '' : 'Camera off') : 'Camera unavailable',
  };
};

const LocalTrackContainer = ({
  variant,
  selected = false,
  primary = false,
}: {
  variant: TileVariant;
  selected?: boolean;
  /** Carries the legacy #custom_jitsi_LVideo_container id (one element only). */
  primary?: boolean;
}) => {
  const tile = useLocalTileModel();
  const { localVideoVersion } = useRoom();
  return (
    <LiveTile
      tile={tile}
      variant={variant}
      selected={selected}
      videoVersion={localVideoVersion}
      videoId={primary ? 'custom_jitsi_LVideo_container' : undefined}
    />
  );
};

export default LocalTrackContainer;
