import { Clock } from 'lucide-react';
import MeetingTimer from '../timer';

const MeetingHeader = ({ 
  apiMeetingData 
}: { 
  apiMeetingData: any; 
}) => {
  return (
    <div className="bg-black px-6 py-3">
      <div className="flex items-center justify-end">
        {/* Timer on the right */}
        <div className="flex items-center space-x-2">
          <Clock className="w-4 h-4 text-blue-400" />
          <MeetingTimer startTime={apiMeetingData?.startUtc || ''} />
        </div>
      </div>
    </div>
  );
};

export default MeetingHeader;
