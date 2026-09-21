// What a member row is: a person with a sign-in, or a handset that belongs to a room.

import { isRoomMember, type MemberEntry } from '@/lib/room-operators';

const BADGE = 'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium';

const MemberKindBadge = ({ member }: { member?: Partial<MemberEntry> | null }) =>
  isRoomMember(member as MemberEntry) ? (
    <span className={`${BADGE} text-amber-700 border-amber-200 bg-amber-50`}>Room phone</span>
  ) : (
    <span className={`${BADGE} text-slate-700 border-slate-200 bg-slate-50`}>Person</span>
  );

export default MemberKindBadge;
