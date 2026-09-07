import { Button } from '@/components/ui/button';
import { useJitsi } from '@/hooks/use-jitsi';
import { useMeetingSessionId } from '@/hooks/use-meeting-session-id';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import { validateMeet } from '@/services/api';
import { useMutation } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import LogoIcon from '@/assets/images/LogoIcon.svg';

const WaitingScreen = () => {
  const { roomCode, joinMeetHandler, roomInstance, waitingRoomJoined } = useJitsi();
  const { user } = useUser();
  const sessionId = useMeetingSessionId();

  const { mutateAsync: validateMeetingAgain, isPending: isValidatingMeeting } = useMutation({
    mutationFn: validateMeet,
    mutationKey: ['validateMeetFromWaitingScreen'],
  });

  const handleTryAgain = async () => {
    const meetingId = String(roomCode || '').trim();
    if (!meetingId) {
      handleAlert({ text: 'Meeting ID is missing.', type: 'error' });
      return;
    }

    try {
      const response: any = await validateMeetingAgain({
        meetingId,
        token: user?.token ? user?.token : undefined,
        sessionId,
        confirm: false,
      });

      const result = response?.data?.data?.result || {};
      const isHostJoined = Boolean(result?.isHostJoined);

      if (!isHostJoined) {
        handleAlert({
          text: 'Host has not joined yet. Please try again in a moment.',
          type: 'info',
        });
        return;
      }

      if (waitingRoomJoined && roomInstance?.isJoined?.()) {
        await roomInstance.leave().catch(() => null);
      }

      await joinMeetHandler(result?.name || 'Meeting');
    } catch (error: any) {
      const text = error?.response?.data?.error?.message || 'Unable to validate meeting right now.';
      handleAlert({ text, type: 'error' });
    }
  };

  return (
    <div className="flex h-full w-full flex-col bg-gray-50">
      <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-gray-200 bg-white px-5">
        <img src={LogoIcon} alt="" className="h-6 w-6" />
        <span className="text-sm font-medium text-gray-700">Waiting to join</span>
      </header>
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl border border-gray-200 bg-white p-7 text-center shadow-sm">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 text-gray-500">
            <Clock className="h-6 w-6" />
          </div>
          <div className="flex flex-col gap-1.5">
            <p className="font-medium text-gray-900">Waiting for the host</p>
            <p className="text-sm text-gray-600">
              This meeting hasn&apos;t started yet. Check again in a moment.
            </p>
          </div>
          <Button variant="primary" onClick={handleTryAgain} disabled={isValidatingMeeting}>
            {isValidatingMeeting ? 'Checking…' : 'Check again'}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default WaitingScreen;
