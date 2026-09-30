import { Button } from '@/components/ui/button';
import { useJitsi } from '@/hooks/use-jitsi';
import { useMeetingSessionId } from '@/hooks/use-meeting-session-id';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import { validateMeet } from '@/services/api';
import { useMutation } from '@tanstack/react-query';
import { Clock, Volume2, VolumeX } from 'lucide-react';
import MeetingShell from '../../meeting-shell';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useGetGreetings } from '@/hooks/common';
import { greetingOptionsForSlots } from '@/lib/greeting-slots';
import { useAuthenticatedMediaUrl } from '@/hooks/use-authenticated-media';
import { DEFAULT_RECORDING_UUIDS, getEnv, MEDIA_URL } from '@/lib/utils';

const WaitingScreen = ({ meetState }: { meetState?: any }) => {
  const { roomCode, joinMeetHandler, roomInstance, waitingRoomJoined } = useJitsi();
  const { user } = useUser();
  const sessionId = useMeetingSessionId();

  /* Hold music comes from the company's own recording library rather than a new
     asset: the same `on_hold_music` slot the phone system already plays to
     somebody on hold, resolved through the same helper the six other pickers
     use so this cannot drift from them. A guest has no session to read the
     library with, so they get silence rather than a broken player. */
  const { allGreetings } = useGetGreetings();
  const holdTrack = useMemo(
    () => greetingOptionsForSlots(allGreetings || [], ['on_hold_music'])?.on_hold_music?.[0],
    [allGreetings],
  );

  const holdUrl = useMemo(() => {
    if (!holdTrack?.filename) return '';
    /* Same two-locations rule as the recording picker: a company's own uploads
       sit under its uuid, the stock ones under default/recording. Guess wrong
       and it 404s at the storage layer. */
    const flag = holdTrack?.is_default;
    const isDefaultRecording =
      flag === true || flag === 1 || DEFAULT_RECORDING_UUIDS.includes(holdTrack?.uuid ?? '');
    return isDefaultRecording
      ? `${getEnv().VITE_API_BASE_URL}/api/media/default/recording/${holdTrack.filename}`
      : `${MEDIA_URL}/${user?.company_info?.uuid}/greeting/${holdTrack.filename}`;
  }, [holdTrack, user?.company_info?.uuid]);

  const { data: holdSrc } = useAuthenticatedMediaUrl(holdUrl, Boolean(holdUrl));
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isMuted, setIsMuted] = useState(false);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !holdSrc || isMuted) return;
    /* Autoplay can be refused even though joining was a click, so a rejection
       flips the control to muted rather than leaving a button that claims
       something is playing when nothing is. */
    el.play().catch(() => setIsMuted(true));
  }, [holdSrc, isMuted]);

  const toggleMusic = () => {
    const el = audioRef.current;
    const next = !isMuted;
    setIsMuted(next);
    if (!el) return;
    if (next) el.pause();
    else el.play().catch(() => setIsMuted(true));
  };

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
    <MeetingShell
      status="Waiting to join"
      meetingName={meetState?.meetName}
      hostName={meetState?.hostName}
      meetingCode={meetState?.meetUniqueKey || roomCode}
      width="narrow"
    >
      <div className="flex w-full flex-col items-center gap-4 rounded-xl border border-gray-200 bg-white p-7 text-center shadow-sm">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-ucass-primary-100 text-primary">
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

        {holdSrc ? (
          <>
            <audio ref={audioRef} src={holdSrc} loop preload="auto" className="hidden" />
            <button
              type="button"
              onClick={toggleMusic}
              className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-700"
            >
              {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              {isMuted ? 'Play hold music' : 'Mute hold music'}
            </button>
          </>
        ) : null}
      </div>
    </MeetingShell>
  );
};

export default WaitingScreen;
