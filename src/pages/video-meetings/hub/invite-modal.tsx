import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { sendInvites } from '@/services/api';
import { handleAlert } from '@/lib/utils';
import { getApiErrorMessage } from '../lib/list-feedback';
import { HubModal } from './primitives';
import ParticipantPicker, {
  isValidEmail,
  memberKey,
  useSelfIdentity,
  type InviteGuest,
  type InviteMember,
} from './participant-picker';
import { initialsOf, invitedOf, isGuest, memberName, membersOf } from './meeting-utils';

/** Prototype "Invite Participants" modal: invitation status, internal members, external guests. */
const InviteModal = ({
  meeting,
  onClose,
  onSent,
}: {
  meeting: any;
  onClose: () => void;
  onSent?: () => void;
}) => {
  const [members, setMembers] = useState<InviteMember[]>([]);
  const [guests, setGuests] = useState<InviteGuest[]>([]);
  const [guestInput, setGuestInput] = useState('');
  const [guestError, setGuestError] = useState('');
  const { isSelf } = useSelfIdentity();

  const current = membersOf(meeting);
  const existingKeys = useMemo(() => {
    const s = new Set<string>();
    current.forEach((m: any) => {
      const id = m?.user_uuid || m?.userId;
      if (id) s.add(`u:${id}`);
      if (m?.email) s.add(`e:${String(m.email).trim().toLowerCase()}`);
    });
    return s;
  }, [current]);

  const { mutate, isPending } = useMutation({
    mutationFn: sendInvites,
    onSuccess: () => {
      handleAlert({ text: 'Invitations sent', type: 'success' });
      onSent?.();
      onClose();
    },
    onError: (error: any) =>
      handleAlert({
        text: getApiErrorMessage(error, "Couldn't send the invite. Please try again."),
        type: 'error',
      }),
  });

  const addGuest = () => {
    const email = guestInput.trim();
    if (!isValidEmail(email)) return setGuestError('Enter a valid email address.');
    const key = `e:${email.toLowerCase()}`;
    if (isSelf({ email })) return setGuestError('This person is already the host.');
    if (existingKeys.has(key) || guests.some((g) => g.email.toLowerCase() === email.toLowerCase()))
      return setGuestError('Guest already added.');
    setGuests((g) => [...g, { email, name: '', type: 'GUEST', user_uuid: '' }]);
    setGuestInput('');
    setGuestError('');
  };

  const send = () => {
    // Same payload as before the redesign: every current member (already
    // invited) plus the new people, who still need their invitation sent.
    const kept = current.map((m: any) => {
      const id = m?.user_uuid || m?.userId || '';
      const clean = { ...m, user_uuid: id, invitation_sent: true };
      delete clean.source;
      delete clean.joinStatus;
      delete clean._id;
      delete clean.userId;
      return clean;
    });
    const fresh = [...members, ...guests].map((p) => ({ ...p, invitation_sent: false }));
    mutate({ meetingId: meeting?.meetingId, members: [...kept, ...fresh] });
  };

  const statusRows = invitedOf(meeting);
  const total = members.length + guests.length;

  return (
    <HubModal
      open
      onOpenChange={(open) => !open && !isPending && onClose()}
      title="Invite Participants"
      size="lg"
      footer={
        <>
          <button type="button" className="vmx-btn vmx-btn-outline" onClick={onClose} disabled={isPending}>
            Cancel
          </button>
          <button
            type="button"
            className="vmx-btn vmx-btn-primary"
            onClick={send}
            disabled={isPending || total === 0}
          >
            {isPending ? 'Sending…' : 'Send Invitations'}
          </button>
        </>
      }
    >
      {statusRows.length > 0 && (
        <div className="vmx-form-group">
          <span className="vmx-label">Invitation Status</span>
          <div className="vmx-invite-status">
            {statusRows.map((m: any, i: number) => (
              <div key={`${m?.userId || m?.user_uuid || m?.email || i}`} className="vmx-person-row">
                <span className="vmx-person-avatar" aria-hidden="true">
                  {isGuest(m) ? 'EG' : initialsOf(memberName(m))}
                </span>
                <span className="vmx-person-text">
                  <span>{isGuest(m) ? m?.email || 'External guest' : memberName(m)}</span>
                  <small>{isGuest(m) ? 'Guest' : m?.email || 'Member'}</small>
                </span>
                <span className={`vmx-chip ${m?.meetJoined ? 'vmx-chip-live' : 'vmx-chip-upcoming'}`}>
                  {m?.meetJoined ? 'Joined' : 'Invited'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="vmx-form-group">
        <span className="vmx-label">Internal Members</span>
        <ParticipantPicker
          members={members}
          allowGuests={false}
          placeholder="Search team members..."
          label="Search team members"
          existingKeys={existingKeys}
          onAddMember={(m) => setMembers((list) => [...list, m])}
          onRemove={(m) => setMembers((list) => list.filter((x) => memberKey(x) !== memberKey(m)))}
        />
      </div>

      <div className="vmx-form-group">
        <label className="vmx-label" htmlFor="vmx-invite-guest">
          External Guests
        </label>
        <div className="vmx-guest-entry">
          <input
            id="vmx-invite-guest"
            type="email"
            className="vmx-input"
            placeholder="guest@example.com"
            value={guestInput}
            aria-invalid={!!guestError}
            onChange={(e) => {
              setGuestInput(e.target.value);
              setGuestError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addGuest();
              }
            }}
          />
          <button type="button" className="vmx-btn vmx-btn-outline vmx-btn-sm" onClick={addGuest}>
            Add Guest
          </button>
        </div>
        {guestError && (
          <span className="vmx-field-error" role="alert">
            {guestError}
          </span>
        )}
        {guests.length > 0 && (
          <div className="vmx-chip-list">
            {guests.map((g) => (
              <span key={g.email} className="vmx-person-chip is-guest">
                {g.email}
                <span className="vmx-guest-tag">Guest</span>
                <button
                  type="button"
                  aria-label={`Remove ${g.email}`}
                  onClick={() => setGuests((list) => list.filter((x) => x.email !== g.email))}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </HubModal>
  );
};

export default InviteModal;
