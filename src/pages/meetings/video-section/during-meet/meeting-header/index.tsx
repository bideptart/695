import { useEffect, useRef, useState } from 'react';
import { Lock, Users } from 'lucide-react';
import LogoIcon from '@/assets/images/LogoIcon.svg';
import { useJitsi } from '@/hooks/use-jitsi';
import { handleAlert } from '@/lib/utils';
import MeetingTimer from '../timer';

const MeetingHeader = ({
  apiMeetingData,
  meetState,
}: {
  apiMeetingData: any;
  meetState?: any;
}) => {
  const { isActiveRecording, participantsListing, isHost, isRoomLocked } = useJitsi();
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  /* The red "Rec" chip below is easy to miss, and a participant is entitled to
     be told outright that they are being recorded. Fires once per transition
     into recording, and not for the host, who just pressed the button. */
  const wasRecording = useRef(isActiveRecording);
  useEffect(() => {
    if (isActiveRecording && !wasRecording.current && !isHost) {
      handleAlert({
        type: 'info',
        text: 'This meeting is now being recorded.',
      });
    }
    wasRecording.current = isActiveRecording;
  }, [isActiveRecording, isHost]);

  const meetingName =
    apiMeetingData?.name ||
    apiMeetingData?.meetName ||
    apiMeetingData?.subject ||
    meetState?.meetName ||
    'Meeting';

  const endUtc =
    apiMeetingData?.endUtc ||
    (apiMeetingData?.startUtc && apiMeetingData?.duration
      ? new Date(
          new Date(apiMeetingData.startUtc).getTime() + apiMeetingData.duration * 60000,
        ).toISOString()
      : '');

  const participantCount = (participantsListing?.length || 0) + 1;

  const remainingTone =
    secondsLeft == null || secondsLeft > 300
      ? 'bg-zinc-800 text-zinc-300 border-zinc-700'
      : secondsLeft > 60
        ? 'bg-amber-500/15 text-amber-300 border-amber-500/25'
        : 'bg-red-500/15 text-red-300 border-red-500/30';

  return (
    <header className="flex h-14 items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#0f1216] px-4 sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        <img src={LogoIcon} alt="" className="h-6 w-6 shrink-0" />
        <span className="truncate text-sm font-medium text-zinc-100">{meetingName}</span>
        {isRoomLocked && (
          <span className="flex shrink-0 items-center gap-1.5 rounded-md bg-zinc-700/50 px-2 py-1 text-[11px] font-medium text-zinc-300">
            <Lock className="h-3 w-3" />
            Locked
          </span>
        )}
        {isActiveRecording && (
          <span className="flex shrink-0 items-center gap-1.5 rounded-md bg-red-500/15 px-2 py-1 text-[11px] font-medium text-red-400">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />
            Rec
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <span className="flex items-center gap-1.5 rounded-md bg-zinc-800/60 px-2 py-1 text-xs font-medium text-zinc-300">
          <Users className="h-3.5 w-3.5" />
          {participantCount}
        </span>
        <span className="hidden h-4 w-px bg-zinc-700 sm:block" />
        <MeetingTimer startTime={apiMeetingData?.startUtc || ''} />
        {endUtc && (
          <span
            className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium ${remainingTone}`}
          >
            <MeetingTimer
              endUtc={endUtc}
              variant="remaining"
              className="font-mono text-xs font-medium tabular-nums"
              onSecondsLeft={setSecondsLeft}
            />
            left
          </span>
        )}
      </div>
    </header>
  );
};

export default MeetingHeader;
