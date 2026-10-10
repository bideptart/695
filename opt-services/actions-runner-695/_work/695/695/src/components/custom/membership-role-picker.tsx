/* The role somebody holds INSIDE one group — C1's second axis, on screen.
 *
 * One field on one membership row: Admin, Operator, Supervisor, or none. The
 * list of roles offered comes from the same pure model the server refuses with
 * (src/lib/account-role-model.ts), so the picker cannot offer a combination the
 * server will reject. In particular SUPERVISOR IS NOT OFFERED ON A DEPARTMENT,
 * because `supervisor` only means something where there are calls to watch.
 *
 * HONEST BY DEFAULT. The server half of this is built and NOT deployed, so the
 * component ships with `enforced={false}` and says so. Do not remove that label
 * in the same change that turns enforcement on: turn it on, prove it live, then
 * take the label off.
 */

import { GroupType, MembershipRole, rolesOfferedFor, ROLE_FIT_MESSAGES } from '@/lib/account-role-model';

const LABELS: Record<Exclude<MembershipRole, null>, string> = {
  admin: 'Admin',
  operator: 'Operator',
  supervisor: 'Supervisor',
};

const WHAT_IT_MEANS: Record<Exclude<MembershipRole, null>, string> = {
  admin: 'Runs this group: its members, its hours and how its calls are handled.',
  operator: 'Answers this group\'s calls.',
  supervisor: 'Watches and helps: listens in, sees the reports, can set somebody available. Changes no settings.',
};

export interface MembershipRolePickerProps {
  groupType: GroupType;
  value: MembershipRole;
  onChange: (role: MembershipRole) => void;
  /** The person this row is about, for the accessible name. */
  personName?: string;
  disabled?: boolean;
  /** True only once the server refuses a bad role live. Ships false. */
  enforced?: boolean;
  /** Narrower than the group allows. A room handset rings with the team and
      runs nothing, so it may only be an operator. */
  restrictTo?: Array<Exclude<MembershipRole, null>>;
  /** Replaces the "not enforced yet" line when the caller has its own. */
  note?: string;
}

export function MembershipRolePicker({
  groupType,
  value,
  onChange,
  personName,
  disabled = false,
  enforced = false,
  restrictTo,
  note,
}: MembershipRolePickerProps) {
  const allowed = rolesOfferedFor(groupType);
  /* The group's own list first, then any narrowing the caller asks for. A
     restriction can never widen what the group type allows. */
  const offered = restrictTo ? allowed.filter((role) => restrictTo.includes(role)) : allowed;
  const supervisorHidden = !allowed.includes('supervisor');

  return (
    <div className="flex flex-col gap-1">
      <select
        className="h-8 rounded-md border border-[var(--line-2)] bg-transparent px-2 text-[13px]"
        aria-label={personName ? `Role for ${personName} in this group` : 'Role in this group'}
        value={value ?? ''}
        disabled={disabled}
        onChange={(event) => {
          const next = event.target.value;
          onChange(next === '' ? null : (next as MembershipRole));
        }}
      >
        <option value="">No role — just a member</option>
        {offered.map((role) => (
          <option key={role} value={role} title={WHAT_IT_MEANS[role]}>
            {LABELS[role]}
          </option>
        ))}
      </select>

      {supervisorHidden ? (
        <span className="text-[11px] text-[var(--ink-4)]">{ROLE_FIT_MESSAGES.SUPERVISOR_NOT_HERE}</span>
      ) : null}

      {note ? (
        <span className="text-[11px] text-[var(--ink-4)]">{note}</span>
      ) : !enforced ? (
        <span className="text-[11px] text-[var(--ink-4)]">
          Saved with the group. Enforced after deploy — the server does not check this yet.
        </span>
      ) : null}
    </div>
  );
}

export default MembershipRolePicker;
