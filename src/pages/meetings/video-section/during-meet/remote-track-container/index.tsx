import { useJitsi } from '@/hooks/use-jitsi';
import type { TileVariant } from '../stage/tile';
import IndividualTrack from './individual-track';

/** Every remote participant's tile, in join order. */
const RemoteTrackContainer = ({
  variant,
  selectedId = '',
  preferCameraFor = '',
}: {
  variant: TileVariant;
  selectedId?: string;
  preferCameraFor?: string;
}) => {
  const { participantsIds } = useJitsi();
  return (
    <>
      {Array.from(participantsIds || []).map((id) => (
        <IndividualTrack
          key={id}
          participantId={id}
          variant={variant}
          selected={selectedId === id}
          preferCamera={preferCameraFor === id}
        />
      ))}
    </>
  );
};

export default RemoteTrackContainer;
