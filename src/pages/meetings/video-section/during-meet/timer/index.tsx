import { secondsToHHMMSS } from '@/lib/utils';
import moment from 'moment';
import { useEffect, useState } from 'react';

type TimerVariant = 'elapsed' | 'remaining';

interface MeetingTimerProps {
  startTime?: string;
  endUtc?: string;
  variant?: TimerVariant;
  className?: string;
  /** Fired every tick for the `remaining` variant with whole seconds left. */
  onSecondsLeft?: (secondsLeft: number) => void;
}

const MeetingTimer = ({
  startTime = '',
  endUtc = '',
  variant,
  className = '',
  onSecondsLeft,
}: MeetingTimerProps) => {
  const [time, setTime] = useState(endUtc || variant === 'remaining' ? '00:00' : '00:00:00');

  useEffect(() => {
    if (endUtc) {
      const tick = () => {
        const diffSeconds = moment(endUtc).diff(moment(), 'seconds');
        onSecondsLeft?.(Math.max(diffSeconds, 0));
        if (diffSeconds > 0) {
          const hours = Math.floor(diffSeconds / 3600);
          const minutes = Math.floor((diffSeconds % 3600) / 60);
          const secs = diffSeconds % 60;
          setTime(
            hours > 0
              ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
              : `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
          );
        } else {
          setTime('00:00');
        }
      };
      tick();
      const interval = setInterval(tick, 1000);
      return () => clearInterval(interval);
    }

    if (!startTime) {
      setTime('00:00:00');
      return;
    }

    const interval = setInterval(() => {
      const seconds = moment().diff(moment(startTime), 'seconds');
      if (seconds >= 0) {
        if (seconds >= 3600) {
          const hours = Math.floor(seconds / 3600);
          const minutes = Math.floor((seconds % 3600) / 60);
          const secs = seconds % 60;
          setTime(
            `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
          );
        } else {
          setTime(secondsToHHMMSS(seconds));
        }
      } else {
        setTime('00:00');
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [startTime, endUtc]);

  return (
    <span
      className={
        className ||
        'font-mono text-sm font-medium tabular-nums tracking-tight text-zinc-300'
      }
    >
      {time}
    </span>
  );
};

export default MeetingTimer;
