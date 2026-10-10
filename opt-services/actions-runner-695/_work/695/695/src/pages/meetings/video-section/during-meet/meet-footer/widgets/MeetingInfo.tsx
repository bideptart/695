import { Check, Hash, Link2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useRoom } from '../../room-context';
import { LiveDialog } from '../../room-ui';
import { copyToClipboard } from '../../room-utils';
import MeetingTimer from '../../timer';

const formatStarted = (value: string) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};

/** "Meeting information" dialog (prototype dlgInfo). */
const MeetingInfo = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const { meetingName, meetingId, meetingLink, hostName, startUtc } = useRoom();
  const [copied, setCopied] = useState<'' | 'link' | 'id'>('');

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(''), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const doCopy = async (kind: 'link' | 'id') => {
    const ok = await copyToClipboard(kind === 'link' ? meetingLink : meetingId);
    if (ok) setCopied(kind);
  };

  return (
    <LiveDialog open={open} onClose={onClose} title="Meeting information">
      <dl className="live-info">
        <div>
          <dt>Meeting name</dt>
          <dd>{meetingName || '—'}</dd>
        </div>
        <div>
          <dt>Meeting ID</dt>
          <dd className="live-tabular">{meetingId || '—'}</dd>
        </div>
        <div>
          <dt>Meeting link</dt>
          <dd className="live-ellipsis" title={meetingLink}>
            {meetingLink || '—'}
          </dd>
        </div>
        <div>
          <dt>Host</dt>
          <dd>{hostName || 'Unknown'}</dd>
        </div>
        <div>
          <dt>Started at</dt>
          <dd>{formatStarted(startUtc)}</dd>
        </div>
        <div>
          <dt>Duration</dt>
          <dd>
            <MeetingTimer startTime={startUtc} className="live-tabular" />
          </dd>
        </div>
      </dl>
      <div className="live-card-actions">
        <button
          type="button"
          className={`live-mini-btn live-mini-primary${copied === 'link' ? ' done' : ''}`}
          onClick={() => doCopy('link')}
          disabled={!meetingLink}
        >
          {copied === 'link' ? (
            <Check className="h-3.5 w-3.5" />
          ) : (
            <Link2 className="h-3.5 w-3.5" />
          )}
          {copied === 'link' ? 'Copied!' : 'Copy meeting link'}
        </button>
        <button
          type="button"
          className={`live-mini-btn${copied === 'id' ? ' done' : ''}`}
          onClick={() => doCopy('id')}
          disabled={!meetingId}
        >
          {copied === 'id' ? <Check className="h-3.5 w-3.5" /> : <Hash className="h-3.5 w-3.5" />}
          {copied === 'id' ? 'Copied!' : 'Copy meeting ID'}
        </button>
      </div>
    </LiveDialog>
  );
};

export default MeetingInfo;
