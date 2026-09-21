/* C1's second axis in a member table: one cell, one membership, one role.
 *
 * DELIBERATELY ITS OWN COMPONENT. The member lists on the department and
 * contact-centre editors are being changed by other work at the same time
 * (rooms as operators, the licence check), so this puts the role picker in a
 * cell of its own rather than restructuring the row around it. Adding a column
 * that renders this is the whole of the change each editor needs.
 *
 * It reads and writes ONE field on the member — `membership_role` — and leaves
 * every other field on that member alone, so two people can edit the same list
 * for different reasons without standing on each other.
 *
 * SUPERVISOR IS NOT OFFERED ON A DEPARTMENT. That comes from the pure model
 * (rolesOfferedFor), not from a copy of the rule here, so the picker cannot
 * offer a combination the server refuses.
 *
 * HONEST BY DEFAULT: the server does not store a role on a membership yet, so
 * the picker is disabled and says "Available after the next release" until the
 * capability probe says otherwise.
 */

import { useCallback } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import MembershipRolePicker from '@/components/custom/membership-role-picker';
import { useRoleModelCapability } from '@/hooks/use-role-model-capability';
import { type GroupType, type MembershipRole } from '@/lib/account-role-model';
import { UNAVAILABLE_LABEL } from '@/lib/role-model-capability';
import { wordsFor } from '@/lib/group-words';

/** The one field this cell owns on a member row. */
export const MEMBERSHIP_ROLE_FIELD = 'membership_role';

const readRole = (value: unknown): MembershipRole =>
  value === 'admin' || value === 'operator' || value === 'supervisor' ? value : null;

export interface MembershipRoleCellProps {
  groupType: GroupType;
  /** The member's extension — the key the members array is built on. */
  memberValue: string;
  personName: string;
  /** A room handset rings with the team and runs nothing. */
  isRoom?: boolean;
}

export const MembershipRoleCell = ({
  groupType,
  memberValue,
  personName,
  isRoom = false,
}: MembershipRoleCellProps) => {
  const { control, setValue, getValues } = useFormContext();
  const members = useWatch({ control, name: 'members', defaultValue: [] });
  const { capability, probing } = useRoleModelCapability();
  const enforced = capability.membership_roles;
  const words = wordsFor(groupType);

  const key = String(memberValue || '');
  const row = Array.isArray(members) ? members.find((item: any) => String(item?.value || '') === key) : undefined;
  const onTheGroup = !!row;

  const change = useCallback(
    (role: MembershipRole) => {
      /* Read at click time, not from a render-time snapshot: the member list is
         edited by tick boxes in the same table. */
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

  const note = !enforced
    ? `${UNAVAILABLE_LABEL}. The server does not store a role on a ${words.lower} membership yet.`
    : !onTheGroup
      ? `Put them on this ${words.lower} first.`
      : isRoom
        ? 'A room handset can only answer calls.'
        : undefined;

  return (
    <MembershipRolePicker
      groupType={groupType}
      value={readRole(row?.[MEMBERSHIP_ROLE_FIELD])}
      onChange={change}
      personName={personName}
      disabled={!enforced || probing || !onTheGroup}
      enforced={enforced}
      restrictTo={isRoom ? ['operator'] : undefined}
      note={note}
    />
  );
};

MembershipRoleCell.displayName = 'MembershipRoleCell';

export default MembershipRoleCell;
