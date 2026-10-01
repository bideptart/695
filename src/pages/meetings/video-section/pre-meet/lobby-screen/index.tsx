import { useJitsi } from '@/hooks/use-jitsi';
import { DoorOpen } from 'lucide-react';
import LobbyFrame from '../lobby-frame';

const LobbyScreen = ({ meetState }: { meetState?: any }) => {
  const { requestRoomAccessFromLobby, roomCode } = useJitsi();

  return (
    <LobbyFrame
      status="Waiting to join"
      meetingName={meetState?.meetName}
      hostName={meetState?.hostName}
      meetingCode={meetState?.meetUniqueKey || roomCode}
    >
      <div className="lobby-center">
        <span className="lobby-center-icon">
          <DoorOpen className="h-6 w-6" />
        </span>
        <h2 className="lobby-title">Waiting to be let in</h2>
        <p className="lobby-sub" role="status">
          The host will admit you shortly.
        </p>
        <button
          type="button"
          className="live-btn live-btn-primary"
          onClick={() => requestRoomAccessFromLobby()}
        >
          Notify the host
        </button>
      </div>
    </LobbyFrame>
  );
};

export default LobbyScreen;
