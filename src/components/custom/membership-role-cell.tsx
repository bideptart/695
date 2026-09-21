/* C1's second axis in a member table: one cell, one membership, one role.
 *
 * DELIBERATELY ITS OWN COMPONENT. The member lists on the department and
 * contact-centre editors are being changed by other work at the same time
 * (rooms as operators, the licence check), so this puts the role picker in a
 * cell of its own rather than restructuring the row around it. Adding a column
 * that renders this is the whole of the change each editor needs.
 *
 * THE CONTRACT IT WRITES AGAINST. `POST /api/membership/role`, body
 * `{ group_id, group_type, user_uuid, role }`, built by the server lane on
 * security/c1-c2-c3-audit-fixes-20260921 and NOT DEPLOYED. Two things that
 * endpoint refuses are decided here first, so the refusal lands where the
 * choice was made rather than after a round trip:
 *
 *   - Supervisor on a department or an office (422, naming the rule).
 *   - An id of the wrong shape: a 24-hex ObjectId identifies a contact centre
 *     or coaching team, a uuid an office or department, and a mismatch is a
 *     422 rather than a guess.
 *
 * Both checks come from the pure model, which the server's own contract test
 * loads, so the two halves cannot drift apart.
 *
 * SUPERVISOR IS NOT OFFERED ON A DEPARTMENT, and a room may only be an
 * operator or nothing. A ROOM IS A KIND OF MEMBER, NOT A KIND OF GROUP: the
 * four group types are unchanged, and a room is a sip_devices row nobody owns,
 * so there is nobody behind it to hold authority. The server enforces this
 * too — `member_type: 'room'` is refused anything but operator or none — so
 * this is the screen agreeing with the server rather than guarding alone.
 *
 * `member_type` is sent ONLY for a room. The server defaults it to 'user',
 * which is every row saved before rooms existed, so an older server and an
 * older row are untouched by this.
 *
 * HONEST BY DEFAULT: the capability probe reports `membership_roles` false
 * today — the server says so itself, because nothing installs a role field on
 * membership rows — so the picker is disabled and says why.
 */

import { useCallback, useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { useMutation } from '@tanstack/react-query';

import MembershipRolePicker from '@/components/custom/membership-role-picker';
import { useRoleModelCapability } from '@/hooks/use-role-model-capability';
import { setMembershipRole } from '@/services/api';
import {
  checkRoleFitsGroup,
  isGroupIdLike,
  isOfficeIdLike,
  SUPERVISABLE_GROUP_TYPES,
  type GroupType,
  type MembershipRole,
} from '@/lib/account-role-model';
import { describeError, UNAVAILABLE_LABEL, WHO_CAN } from '@/lib/role-model-capability';
import { wordsFor } from '@/lib/group-words';
import { checkRoomMayHoldRole, ROOM_MEMBER_TYPE } from '@/lib/room-membership-rule';

/** The one field this cell owns on a member row. */
export const MEMBERSHIP_ROLE_FIELD = 'membership_role';

/* The server reads contact centres and coaching teams out of MongoDB and
   offices and departments out of tenant-api, so the id shape is part of the
   contract rather than a detail. */
const MONGO_GROUP_TYPES: ReadonlyArray<GroupType> = SUPERVISABLE_GROUP_TYPES;

/** Does this id match the store this group type lives in? */
export const groupIdFitsType = (groupType: GroupType, groupId: unknown): boolean =>
  MONGO_GROUP_TYPES.includes(groupType)
    ? /^[0-9a-f]{24}$/i.test(String(groupId ?? '').trim())
    : isOfficeIdLike(groupId);

/* The room rule lives in src/lib/room-membership-rule.ts, beside every other
   pure rule on this screen, so a test can drive it without React. */

const readRole = (value: unknown): MembershipRole =>
  value === 'admin' || value === 'operator' || value === 'supervisor' ? value : null;

export interface MembershipRoleCellProps {
  groupType: GroupType;
  /** The group this membership is in. Empty while the group is being created. */
  groupId?: string;
  /** The member's extension — the key the members array is built on. */
  memberValue: string;
  /** The person's uuid — what the endpoint identifies them by. */
  userUuid?: string;
  personName: string;
  /** A room handset rings with the team and runs nothing. */
  isRoom?: boolean;
}

export const MembershipRoleCell = ({
  groupType,
  groupId = '',
  memberValue,
  userUuid = '',
  personName,
  isRoom = false,
}: MembershipRoleCellProps) => {
  const { control, setValue, getValues } = useFormContext();
  const members = useWatch({ control, name: 'members', defaultValue: [] });
  const { capability, probing } = useRoleModelCapability();
  const enforced = capability.membership_roles;
  const words = wordsFor(groupType);

  const [problem, setProblem] = useState('');

  const key = String(memberValue || '');
  const row = Array.isArray(members) ? members.find((item: any) => String(item?.value || '') === key) : undefined;
  const onTheGroup = !!row;
  const stored = readRole(row?.[MEMBERSHIP_ROLE_FIELD]);

  /* A role is written against a group that exists. While a group is being
     created there is nothing to write to, and saying so beats a control that
     appears to work and is discarded on the way out. */
  const savedGroup = groupIdFitsType(groupType, groupId);
  const identified = isGroupIdLike(userUuid) || isOfficeIdLike(userUuid);

  /** Put the value on the member row, so the table redraws either way. */
  const put = useCallback(
    (role: MembershipRole) => {
      const list: any[] = getValues('members') || [];
      setValue(
        'members',
        list.map((item: any) =>
          String(item?.value || '') === key ? { ...item, [MEMBERSHIP_ROLE_FIELD]: role } : item,
        ),
        { shouldValidate: false },
      );
    },
    [getValues, setValue, key],
  );

  const { mutate: save, isPending } = useMutation({
    mutationFn: (role: MembershipRole) =>
      setMembershipRole({
        group_id: groupId,
        group_type: groupType,
        /* For a room this carries the sip_devices uuid. Same field either way. */
        user_uuid: userUuid,
        role,
        /* Omitted for a person, so the server's own default applies and every
           row saved before rooms existed behaves identically. */
        ...(isRoom ? { member_type: ROOM_MEMBER_TYPE } : {}),
      }),
    /* Rolled back to what the server last accepted, not to the click. */
    onError: (failure: unknown) => {
      put(stored);
      setProblem(describeError(failure, WHO_CAN.membership_roles).message);
    },
    onSuccess: () => setProblem(''),
  });

  const change = useCallback(
    (role: MembershipRole) => {
      /* The two rules the server answers with a 422, asked here first so they
         land beside the picker instead of after a round trip. */
      const misfit = checkRoleFitsGroup(groupType, role);
      if (misfit) {
        setProblem(misfit.message);
        return;
      }
      const roomMisfit = isRoom ? checkRoomMayHoldRole(role) : null;
      if (roomMisfit) {
        setProblem(roomMisfit.message);
        return;
      }
      setProblem('');
      put(role);
      if (enforced && savedGroup && identified) save(role);
    },
    [groupType, put, enforced, savedGroup, identified, isRoom, save],
  );

  const note = !enforced
    ? `${UNAVAILABLE_LABEL}. The server does not store a role on a ${words.lower} membership yet.`
    : !onTheGroup
      ? `Put them in this ${words.lower} first.`
      : !savedGroup
        ? `Save this ${words.lower} first, then set roles.`
        : !identified
          ? `This ${isRoom ? 'room' : 'person'} has no id yet, so a role cannot be saved against ${isRoom ? 'it' : 'them'}.`
          : isRoom
            ? 'A room can ring with the team and nothing else — there is nobody behind it. The server refuses anything more.'
            : undefined;

  return (
    <div className="flex flex-col gap-1">
      <MembershipRolePicker
        groupType={groupType}
        value={stored}
        onChange={change}
        personName={personName}
        disabled={!enforced || probing || isPending || !onTheGroup || !savedGroup || !identified}
        enforced={enforced}
        restrictTo={isRoom ? ['operator'] : undefined}
        note={note}
      />
      {problem ? (
        <span role="alert" className="text-[11px] text-amber-700">
          {problem}
        </span>
      ) : null}
    </div>
  );
};

MembershipRoleCell.displayName = 'MembershipRoleCell';

export default MembershipRoleCell;
