import { useJitsi } from '@/hooks/use-jitsi';
import { useMemo } from 'react';
import IndividualTrack from './individual-track';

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
    (key) =>
      key === participantId || normalizeParticipantId(key) === normalizedId,
  );
  return matched || participantId;
};

const RemoteTrackContainer = ({
  onTileClick,
  hideActiveShareParticipantTile = false,
}: {
  onTileClick?: (participantId: string) => void;
  hideActiveShareParticipantTile?: boolean;
}) => {
  const { remoteTracks, participantsIds, participantsListing, currentActiveScreenShareId } = useJitsi();
  const participantIdsFromState = Array.from(
    new Set([
      ...Array.from(participantsIds || []).map((id) => normalizeParticipantId(id)),
      ...(participantsListing || []).map((participant: any) => normalizeParticipantId(participant?._id)),
    ].filter(Boolean)),
  );
  const participantIdsFromTracks = Array.from(
    new Set(Object.keys(remoteTracks || {}).map((id) => normalizeParticipantId(id)).filter(Boolean)),
  );
  const visibleParticipantIds =
    participantIdsFromState.length > 0 ? participantIdsFromState : participantIdsFromTracks;

  const duplicateEachTileCount = useMemo(() => {
    if (typeof window === 'undefined') return 1;
    const value = Number(new URLSearchParams(window.location.search).get('duplicateRemoteTiles') || '1');
    if (!Number.isFinite(value) || value <= 1) return 1;
    return Math.min(Math.floor(value), 8);
  }, []);

  return (
    <>
      {visibleParticipantIds.length > 0 &&
        visibleParticipantIds.map((id) => {
          const trackKey = resolveTrackKey(id, remoteTracks || {});
          const bucket = remoteTracks[trackKey] || {};

          const participant =
            participantsListing?.find(
              (p) =>
                p?._id === id ||
                p?._id === trackKey ||
                normalizeParticipantId(p?._id) === normalizeParticipantId(id),
            ) || null;

          const isParticipantHost = participant?.getProperty('isHost') === 'true';
          const isMember = participant?.getProperty('isMember') === 'true';
          const isActiveShareParticipant =
            currentActiveScreenShareId === id ||
            currentActiveScreenShareId === trackKey ||
            normalizeParticipantId(currentActiveScreenShareId) === normalizeParticipantId(trackKey);
          if (hideActiveShareParticipantTile && isActiveShareParticipant) {
            return null;
          }

          const desktopTrack = bucket.desktop;
          const cameraTrack = bucket.camera;
          const audioTrack = bucket.audio;

          const hasRenderableDesktop =
            !!desktopTrack?.stream && !desktopTrack?.isMuted?.() && !desktopTrack?.muted;
          const hasCameraTrack = Boolean(cameraTrack);
          const preferredVideoTrack = hasRenderableDesktop
            ? desktopTrack
            : hasCameraTrack
              ? cameraTrack
              : null;
          const preferredVideoType = hasRenderableDesktop ? 'desktop' : 'camera';

          return (
            <div key={`${trackKey}_${preferredVideoType}_dup_group`} className="contents">
              {Array.from({ length: duplicateEachTileCount }).map((_, duplicateIndex) => (
                <IndividualTrack
                  key={`${trackKey}_${preferredVideoType}_${duplicateIndex}`}
                  participantId={trackKey}
                  audioTrack={audioTrack}
                  videoTrack={preferredVideoTrack}
                  videoType={preferredVideoType}
                  displayName={participant?._displayName || ''}
                  isParticipantHost={isParticipantHost}
                  isMember={isMember}
                  onTileClick={onTileClick}
                />
              ))}
            </div>
          );
        })}
    </>
  );
};

export default RemoteTrackContainer;
