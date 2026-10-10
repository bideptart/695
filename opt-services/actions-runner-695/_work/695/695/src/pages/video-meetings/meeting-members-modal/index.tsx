import { HubModal } from '../hub/primitives';
import { initialsOf, isGuest, isHostMember, memberName } from '../hub/meeting-utils';
import '@/styles/video-redesign.css';
import '../hub/hub.css';

export interface IUser {
  _id: string;
  userId: string;
  name: string;
  email: string;
  joinStatus: string;
  source: string;
  type: string;
  invited?: boolean;
}

interface MeetingMembersProps {
  modalState: boolean;
  setModalState: (state: boolean) => void;
  members: IUser[];
  title?: string;
  filterFn?: (user: any) => boolean;
}

/** A simple people list (invited members or attendees) in the hub's modal style. */
const MeetingMembersModal = ({
  modalState,
  setModalState,
  members,
  title = 'Attendees',
  filterFn,
}: MeetingMembersProps) => {
  let people = (Array.isArray(members) ? members : []).filter(Boolean);
  if (title === 'Invited Members') people = people.filter((m: any) => m?.invited === true);
  if (filterFn) people = people.filter(filterFn);

  return (
    <HubModal open={!!modalState} onOpenChange={setModalState} title={title} size="md">
      {people.length ? (
        <div className="vmx-people-list">
          {people.map((m: any, i: number) => {
            const name = memberName(m);
            return (
              <div key={`${m?.userId || m?.user_uuid || m?.email || i}`} className="vmx-person-row">
                <span className="vmx-person-avatar" aria-hidden="true">
                  {initialsOf(name)}
                </span>
                <span className="vmx-person-text">
                  <span>{name}</span>
                  <small>{m?.email || '—'}</small>
                </span>
                {isHostMember(m) ? (
                  <span className="vmx-chip vmx-chip-upcoming">Host</span>
                ) : isGuest(m) ? (
                  <span className="vmx-chip vmx-chip-ended">Guest</span>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="vmx-muted">{title === 'Attendees' ? 'Nobody joined this meeting.' : 'No members to show.'}</p>
      )}
    </HubModal>
  );
};

export default MeetingMembersModal;
