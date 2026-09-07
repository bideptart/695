import { Button } from '@/components/ui/button';
import { useJitsi } from '@/hooks/use-jitsi';
import { DoorOpen } from 'lucide-react';
import LogoIcon from '@/assets/images/LogoIcon.svg';

const LobbyScreen = () => {
  const { requestRoomAccessFromLobby } = useJitsi();

  return (
    <div className="flex h-full w-full flex-col bg-gray-50">
      <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-gray-200 bg-white px-5">
        <img src={LogoIcon} alt="" className="h-6 w-6" />
        <span className="text-sm font-medium text-gray-700">Waiting to join</span>
      </header>
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl border border-gray-200 bg-white p-7 text-center shadow-sm">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 text-gray-500">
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
      </div>
    </div>
  );
};

export default LobbyScreen;
