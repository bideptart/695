import { secondsToHHMMSS } from "@/lib/utils";
import moment from "moment";
import { useEffect, useState } from "react";

const MeetingTimer = ({ startTime = '' }: { startTime: string }) => {
  const [time, setTime] = useState('00:00:00');

  useEffect(() => {
    if (!startTime) {
      setTime('00:00:00');
      return;
    }

    const interval = setInterval(() => {
      const currentTime = moment();
      const startMoment = moment(startTime);
      const seconds = currentTime.diff(startMoment, 'seconds');
      
      // Only show positive time (meeting has started)
      if (seconds >= 0) {
        setTime(secondsToHHMMSS(seconds));
      } else {
        setTime('00:00:00');
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [startTime]);

  return (
    <div className="flex items-center space-x-1">
      <span className="text-white font-mono text-lg font-black tracking-wider">
        {time}
      </span>
    </div>
  );
};

export default MeetingTimer;
