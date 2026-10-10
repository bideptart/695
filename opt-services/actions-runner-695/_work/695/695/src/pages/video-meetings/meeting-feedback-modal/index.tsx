import { Star } from 'lucide-react';
import { initialsOf, longDate } from '../hub/meeting-utils';
import '@/styles/video-redesign.css';
import '../hub/hub.css';

export interface IUserFeedback {
  name: string;
  email: string;
  rating: number;
  feedback: string;
  created_at: string;
}

interface MeetingFeedbackProps {
  feedback: IUserFeedback[];
}

/** Attendee ratings and comments for a past meeting. */
const MeetingFeedback = ({ feedback = [] }: MeetingFeedbackProps) => {
  if (!feedback.length) return <p className="vmx-muted">No feedback yet.</p>;
  return (
    <div className="vmx vmx-feedback-list">
      {feedback.map((item, i) => (
        <div className="vmx-feedback-card" key={`${item?.email || ''}-${i}`}>
          <div className="vmx-feedback-head">
            <span className="vmx-person-avatar" aria-hidden="true">
              {initialsOf(item?.name || item?.email || '')}
            </span>
            <span className="vmx-person-text">
              <span>{item?.name || 'Anonymous'}</span>
              <small>
                {item?.email}
                {item?.created_at ? ` · ${longDate(item.created_at)}` : ''}
              </small>
            </span>
            <span className="vmx-stars" aria-label={`${Number(item?.rating) || 0} out of 5`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} size={14} aria-hidden="true" className={n <= Number(item?.rating) ? 'is-on' : ''} />
              ))}
            </span>
          </div>
          {item?.feedback && <p className="vmx-feedback-text">{item.feedback}</p>}
        </div>
      ))}
    </div>
  );
};

export default MeetingFeedback;
