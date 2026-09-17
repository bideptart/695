import { Button } from '@/components/ui/button';
import { useJitsi } from '@/hooks/use-jitsi';
import { DoorOpen } from 'lucide-react';
import MeetingShell from '../../meeting-shell';

const LobbyScreen = ({ meetState }: { meetState?: any }) => {
  const { requestRoomAccessFromLobby, roomCode } = useJitsi();

  return (
    <MeetingShell
      status="Waiting to join"
      meetingName={meetState?.meetName}
      hostName={meetState?.hostName}
      meetingCode={meetState?.meetUniqueKey || roomCode}
      width="narrow"
    >
      <div className="flex w-full flex-col items-center gap-4 rounded-xl border border-gray-200 bg-white p-7 text-center shadow-sm">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-ucass-primary-100 text-primary">
          <DoorOpen className="h-6 w-6" />
        </div>
        <div className="flex flex-col gap-1.5">
          <p className="font-medium text-gray-900">Waiting to be let in</p>
          <p className="text-sm text-gray-600">The host will admit you shortly.</p>
        </div>
        <Button variant="primary" onClick={() => requestRoomAccessFromLobby()}>
          Notify the host
        </Button>
      </div>
    </MeetingShell>
  );
};

export default LobbyScreen;
