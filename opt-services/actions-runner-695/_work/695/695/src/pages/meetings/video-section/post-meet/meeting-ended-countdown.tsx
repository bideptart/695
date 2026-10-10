import '@/styles/video-redesign.css';
import '../room.css';
import { PhoneOff } from 'lucide-react';
import { useEffect, useState } from 'react';

/* Reasons the context sets when the host ends the meeting for everyone:
   the kick reason from endMeetingForAll, and the MEET_END socket message. */
export const HOST_ENDED_REASONS = ['ALL', 'The host has ended this meeting.'];

/*
 * "Meeting ended" (prototype dlgMeetingEnded): shown to participants when the
 * host ends the meeting, counting 5 -> 0 before the usual post-meeting card.
 * Not dismissible. Media is already released by the time this shows.
 */
const MeetingEndedCountdown = ({
  onDone,
  seconds = 5,
}: {
  onDone: () => void;
  seconds?: number;
}) => {
  const [left, setLeft] = useState(seconds);

  useEffect(() => {
    if (left <= 0) {
      onDone();
      return;
    }
    const timer = window.setTimeout(() => setLeft((v) => v - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [left, onDone]);

  return (
    <div className="vmx-room vmx-lobby-page">
      <div
        className="lobby-card lobby-card-narrow"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="meetingEndedTitle"
        aria-describedby="meetingEndedText"
      >
        <div className="lobby-center">
          <span className="lobby-center-icon">
            <PhoneOff className="h-6 w-6" />
          </span>
          <h2 className="lobby-title" id="meetingEndedTitle">
            Meeting ended
          </h2>
          <p className="lobby-sub" id="meetingEndedText">
            The host has ended this meeting.
          </p>
          <p className="lobby-sub">This meeting will close in</p>
          <div className="lobby-countdown" aria-live="polite">
            {Math.max(0, left)}
          </div>
          <p className="lobby-sub">
            Please leave or save anything you need before the meeting ends.
          </p>
        </div>
      </div>
    </div>
  );
};

export default MeetingEndedCountdown;
