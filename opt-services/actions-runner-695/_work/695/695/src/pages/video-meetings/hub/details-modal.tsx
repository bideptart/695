import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Copy, Eye, EyeOff } from 'lucide-react';
import { meetingDetailList } from '@/services/api';
import { useVideoAccess } from '@/lib/video-access';
import { cn } from '@/lib/utils';
import { HubModal, StatusChip } from './primitives';
import {
  copyMeetingLink,
  copyText,
  durationLabel,
  durationMinutes,
  hostMemberOf,
  hostNameOf,
  hubStatus,
  initialsOf,
  invitedOf,
  isGuest,
  longDate,
  meetingLink,
  memberName,
  peopleCounts,
  timeRange,
  tzAbbr,
  type ListKey,
} from './meeting-utils';

export type DetailsTab = 'overview' | 'participants' | 'settings';

export interface DetailsActions {
  join?: () => void;
  edit?: () => void;
  cancel?: () => void;
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="vmx-drawer-row">
    <span className="vmx-drawer-label">{label}</span>
    <span className="vmx-drawer-value">{children}</span>
  </div>
);

const onOff = (v: boolean) => (v ? 'ON' : 'OFF');

/** Prototype "details drawer": a centred card with Overview / Participants / Settings. */
const DetailsModal = ({
  meeting,
  list,
  initialTab = 'overview',
  onClose,
  actions,
}: {
  meeting: any;
  list: ListKey;
  initialTab?: DetailsTab;
  onClose: () => void;
  actions: DetailsActions;
}) => {
  const access = useVideoAccess();
  const canSettings = access.can('meeting.settings', meeting);
  const canSeeGuests = access.can('participants.viewDetails', meeting);
  const isOwner = access.owns(meeting);
  const [tab, setTab] = useState<DetailsTab>(
    initialTab === 'settings' && !canSettings ? 'overview' : initialTab,
  );
  const [showPin, setShowPin] = useState(false);

  const { data: detail } = useQuery({
    queryKey: ['meetingDetailInfo', meeting?.meetingId],
    queryFn: () => meetingDetailList({ meetingId: meeting?.meetingId }),
    enabled: !!meeting?.meetingId,
    select: (data: any) => {
      const result = data?.data?.data?.result;
      return Array.isArray(result) ? result[0] : result;
    },
  });
  const m = {
    ...meeting,
    allowHost: detail?.allowHost ?? meeting?.allowHost,
    password: meeting?.password ?? detail?.password,
    reminder: detail?.reminder ?? meeting?.reminder,
    description: meeting?.description || detail?.description,
  };

  const status = hubStatus(m, list);
  const { members, guests } = peopleCounts(m);
  const host = hostMemberOf(m);
  const invited = invitedOf(m);
  const internal = invited.filter((p: any) => !isGuest(p));
  const guestRows = invited.filter(isGuest);
  const ended = status === 'Ended';

  const tabs: { key: DetailsTab; label: string }[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'participants', label: 'Participants' },
    ...(canSettings ? [{ key: 'settings' as DetailsTab, label: 'Settings' }] : []),
  ];

  return (
    <HubModal
      open
      onOpenChange={(open) => !open && onClose()}
      title={m?.name || 'Meeting Details'}
      size="drawer"
      bodyClassName="vmx-drawer-body"
      footer={
        <>
          {actions.join && (
            <button type="button" className="vmx-btn vmx-btn-primary vmx-btn-sm" onClick={actions.join}>
              Join
            </button>
          )}
          <button type="button" className="vmx-btn vmx-btn-outline vmx-btn-sm" onClick={() => copyMeetingLink(m)}>
            Copy Link
          </button>
          {actions.edit && (
            <button type="button" className="vmx-btn vmx-btn-outline vmx-btn-sm" onClick={actions.edit}>
              Edit
            </button>
          )}
          {actions.cancel && (
            <button type="button" className="vmx-btn vmx-btn-danger vmx-btn-sm" onClick={actions.cancel}>
              Cancel
            </button>
          )}
        </>
      }
    >
      <div className="vmx-drawer-tabs" role="tablist" aria-label="Meeting details">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={cn('vmx-drawer-tab', tab === t.key && 'is-active')}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="vmx-drawer-panel" role="tabpanel">
        {tab === 'overview' && (
          <>
            <Row label="Status">
              <StatusChip status={status} />
            </Row>
            <Row label="Date">{longDate(m?.startTimeLocal || m?.startUtc)}</Row>
            <Row label="Time">{timeRange(m) || '—'}</Row>
            <Row label="Duration">{durationLabel(durationMinutes(m))}</Row>
            <Row label="Timezone">
              {[m?.timezone, tzAbbr(m) && `(${tzAbbr(m)})`].filter(Boolean).join(' ') || '—'}
            </Row>
            <Row label="Host">{hostNameOf(m)}</Row>
            <Row label="Members">{members}</Row>
            <Row label="Guests">{guests}</Row>
            {ended && (
              <Row label="Recording">
                {m?.recording ? (
                  <Link
                    className="vmx-text-link"
                    to={`/video/recordings/all?search=${encodeURIComponent(m?.name || '')}`}
                  >
                    Available
                  </Link>
                ) : (
                  'Not recorded'
                )}
              </Row>
            )}
            <Row label="Meeting ID">
              <span className="vmx-inline-copy">
                {m?.meetingId || '—'}
                {m?.meetingId && (
                  <button
                    type="button"
                    className="vmx-password-btn"
                    aria-label="Copy meeting ID"
                    onClick={() => copyText(String(m.meetingId), 'Meeting ID copied')}
                  >
                    <Copy size={13} aria-hidden="true" />
                  </button>
                )}
              </span>
            </Row>
            {isOwner && m?.password && (
              <Row label="Password">
                <span className="vmx-inline-copy">
                  {showPin ? m.password : '•'.repeat(Math.min(String(m.password).length, 12))}
                  <button
                    type="button"
                    className="vmx-password-btn"
                    aria-label={showPin ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPin((s) => !s)}
                  >
                    {showPin ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
                  </button>
                </span>
              </Row>
            )}
            <Row label="Reminder">{m?.reminder ? 'Email & notification' : 'No reminder'}</Row>

            <h5 className="vmx-drawer-section">Meeting Link</h5>
            <div className="vmx-link-row">
              <input readOnly value={meetingLink(m?.meetingId)} aria-label="Meeting link" />
              <button type="button" className="vmx-btn vmx-btn-outline vmx-btn-sm" onClick={() => copyMeetingLink(m)}>
                Copy
              </button>
            </div>

            {m?.description && (
              <>
                <h5 className="vmx-drawer-section">Description</h5>
                <p className="vmx-drawer-desc">{m.description}</p>
              </>
            )}
          </>
        )}

        {tab === 'participants' && (
          <>
            <h5 className="vmx-drawer-section">Members</h5>
            <div className="vmx-person-row">
              <span className="vmx-person-avatar" aria-hidden="true">
                {initialsOf(hostNameOf(m))}
              </span>
              <span className="vmx-person-text">
                <span>
                  {hostNameOf(m)} <small className="vmx-muted">(Host)</small>
                </span>
                {host?.email && <small>{host.email}</small>}
              </span>
            </div>
            {internal.map((p: any, i: number) => (
              <div key={`${p?.userId || p?.user_uuid || p?.email || i}`} className="vmx-person-row">
                <span className="vmx-person-avatar" aria-hidden="true">
                  {initialsOf(memberName(p))}
                </span>
                <span className="vmx-person-text">
                  <span>{memberName(p)}</span>
                  {p?.email && <small>{p.email}</small>}
                </span>
                <span className={`vmx-chip ${p?.meetJoined ? 'vmx-chip-live' : 'vmx-chip-upcoming'}`}>
                  {p?.meetJoined ? (ended ? 'Attended' : 'Joined') : 'Invited'}
                </span>
              </div>
            ))}

            <h5 className="vmx-drawer-section">Guests</h5>
            {guestRows.length ? (
              guestRows.map((g: any, i: number) => (
                <div key={`${g?.email || i}`} className="vmx-person-row">
                  <span className="vmx-person-avatar" aria-hidden="true">
                    {canSeeGuests ? initialsOf(g?.email || 'Guest') : 'EG'}
                  </span>
                  <span className="vmx-person-text">
                    <span>{canSeeGuests ? g?.email || memberName(g) : 'External guest'}</span>
                  </span>
                  <span className="vmx-chip vmx-chip-ended">Guest</span>
                </div>
              ))
            ) : (
              <p className="vmx-muted">No guests invited.</p>
            )}
          </>
        )}

        {tab === 'settings' && canSettings && (
          <>
            <Row label="Meeting Password">{onOff(!!m?.password)}</Row>
            <Row label="Join before host">{onOff(m?.allowHost === 'Y' || m?.allowHost === true)}</Row>
            <Row label="Reminder">{onOff(!!m?.reminder)}</Row>
            {ended && <Row label="Recorded">{m?.recording ? 'Yes' : 'No'}</Row>}
          </>
        )}
      </div>
    </HubModal>
  );
};

export default DetailsModal;
