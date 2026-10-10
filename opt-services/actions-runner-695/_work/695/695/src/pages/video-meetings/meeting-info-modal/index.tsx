import { FC, useState } from 'react';
import { Copy, Eye, EyeOff } from 'lucide-react';
import { useVideoAccess } from '@/lib/video-access';
import { HubModal } from '../hub/primitives';
import { copyText, longDate, meetingLink, timeRange, tzAbbr } from '../hub/meeting-utils';
import '@/styles/video-redesign.css';
import '../hub/hub.css';

interface MeetingInfoProps {
  modalState: boolean;
  setModalState: (state: boolean) => void;
  meetingInfoData: any;
}
const MAX_VISIBLE = 12;

/** Compact meeting info (title, time, link, ID, password for its owner). */
const MeetingInfo: FC<MeetingInfoProps> = ({ modalState, setModalState, meetingInfoData }) => {
  const access = useVideoAccess();
  const [reveal, setReveal] = useState(false);
  const meetingId = meetingInfoData?.meetingId;
  const link = meetingLink(meetingId);
  const password = String(meetingInfoData?.password || '');
  const isOwner = access.owns(meetingInfoData);

  return (
    <HubModal open={!!modalState} onOpenChange={setModalState} title="Meeting Info" size="md">
      <div className="vmx-drawer-row">
        <span className="vmx-drawer-label">Title</span>
        <span className="vmx-drawer-value">{meetingInfoData?.name || '—'}</span>
      </div>
      <div className="vmx-drawer-row">
        <span className="vmx-drawer-label">Date / Time</span>
        <span className="vmx-drawer-value">
          {longDate(meetingInfoData?.startTimeLocal || meetingInfoData?.startUtc)} · {timeRange(meetingInfoData)}{' '}
          {tzAbbr(meetingInfoData)}
        </span>
      </div>
      <div className="vmx-drawer-row">
        <span className="vmx-drawer-label">Meeting ID</span>
        <span className="vmx-drawer-value vmx-inline-copy">
          {meetingId || '—'}
          {meetingId && (
            <button
              type="button"
              className="vmx-password-btn"
              aria-label="Copy meeting ID"
              onClick={() => copyText(String(meetingId), 'Meeting ID copied')}
            >
              <Copy size={13} aria-hidden="true" />
            </button>
          )}
        </span>
      </div>
      {isOwner && password && (
        <div className="vmx-drawer-row">
          <span className="vmx-drawer-label">Meeting Password</span>
          <span className="vmx-drawer-value vmx-inline-copy">
            {reveal ? password.slice(0, MAX_VISIBLE) : '•'.repeat(Math.min(password.length, MAX_VISIBLE))}
            <button
              type="button"
              className="vmx-password-btn"
              aria-label={reveal ? 'Hide password' : 'Show password'}
              onClick={() => setReveal((r) => !r)}
            >
              {reveal ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
            </button>
          </span>
        </div>
      )}
      <h5 className="vmx-drawer-section">Meeting Link</h5>
      <div className="vmx-link-row">
        <input readOnly value={link} aria-label="Meeting link" />
        <button
          type="button"
          className="vmx-btn vmx-btn-outline vmx-btn-sm"
          onClick={() => copyText(link, 'Meeting link copied')}
        >
          Copy
        </button>
      </div>
    </HubModal>
  );
};

export default MeetingInfo;
