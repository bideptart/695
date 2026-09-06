import { Button } from '@/components/ui/button';
import moment from 'moment';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { getAbbreviationByTimeZone, getTodayInTimeZone } from '@/lib/utils';

const GENERIC_TITLE = "You can't join this meeting";
const GENERIC_MESSAGE =
  'The meeting link may have expired, the meeting may have ended, or something went wrong on our side. Try again, or go back and start a new one.';

function MeetError({ startUtcTime, modalState, setModalState }: any) {
  const navigate = useNavigate();
  const [showtime, SetShowTime] = useState<string | null>(null);

  const timeZoneAbbreviation = getAbbreviationByTimeZone(startUtcTime?.timeZone);
  const errorMessage: string = String(startUtcTime?.message || '').trim();

  // A "meeting hasn't started yet" screen only makes sense when the server gave
  // us a real future start time in a real timezone. Anything else — expired,
  // not found, a network failure, an unrecognised error — falls through to the
  // generic screen below instead of rendering "Invalid date".
  const scheduledStart = useMemo(() => {
    if (!startUtcTime?.time || !startUtcTime?.timeZone) return null;
    const parsed = moment(startUtcTime.time);
    if (!parsed.isValid()) return null;
    return parsed;
  }, [startUtcTime?.time, startUtcTime?.timeZone]);

  const [isUpcoming, setIsUpcoming] = useState<boolean>(() => {
    if (!scheduledStart) return false;
    return scheduledStart.diff(moment()) > 0;
  });

  useEffect(() => {
    if (!scheduledStart) {
      setIsUpcoming(false);
      return;
    }

    const tick = () => {
      const currentInTZ = getTodayInTimeZone(startUtcTime.timeZone);
      if (!currentInTZ) return;

      const cleanedCurrent = currentInTZ.replace(/,/g, '').replace(/\s+/g, ' ').trim();
      const currentDate = moment(cleanedCurrent, 'YYYY-MM-DD HH:mm:ss');
      const timeDiff = scheduledStart.diff(currentDate);

      if (timeDiff <= 0) {
        setIsUpcoming(false);
        window.location.reload();
        return;
      }

      setIsUpcoming(true);
      const totalSeconds = Math.max(Math.floor(timeDiff / 1000), 0);
      const hours = Math.floor(totalSeconds / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;
      SetShowTime(`Time left: ${hours} hours, ${minutes} minutes, ${seconds} seconds`);
    };

    tick();
    const intervalId = setInterval(tick, 1000);
    return () => clearInterval(intervalId);
  }, [scheduledStart, startUtcTime?.timeZone]);

  return (
    <Dialog open={modalState} onOpenChange={setModalState}>
      <DialogContent
        className="w-[92vw] max-w-[420px] p-5"
        showCloseButton={false}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
      >
        <div className="flex w-full flex-col items-center justify-center gap-2 text-center">
          {isUpcoming && scheduledStart ? (
            <>
              <h5 className="font-semibold text-primary">
                Meeting starts at&nbsp;
                {scheduledStart.format('hh:mm A DD/MM/YYYY')}
                {timeZoneAbbreviation ? <>&nbsp;{timeZoneAbbreviation}</> : null}
              </h5>
              <p>Get ready to join &mdash; this screen refreshes when the meeting begins.</p>
              {showtime ? <p className="py-2 text-red-600">{showtime}</p> : null}
              <Button variant="outline" type="button" onClick={() => navigate('/video')}>
                Back to Video
              </Button>
            </>
          ) : (
            <>
              <h5 className="font-semibold text-gray-800">{GENERIC_TITLE}</h5>
              <p className="text-sm text-gray-600">{errorMessage || GENERIC_MESSAGE}</p>
              <div className="mt-1 flex items-center gap-2">
                <Button
                  variant="outline"
                  type="button"
                  onClick={() => window.location.reload()}
                >
                  Try again
                </Button>
                <Button variant="primary" type="button" onClick={() => navigate('/video')}>
                  Back to Video
                </Button>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default MeetError;
