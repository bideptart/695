/* PE-5 on screen: may supervisors change an agent's duty in THIS contact centre?
 *
 * The owner's decision of 21 September: off by default, and switchable per
 * contact centre rather than once for the whole company. A company running one
 * busy sales queue and one compliance queue should not have to answer the same
 * question for both.
 *
 * The field name and the default are read from the same pure model the server
 * decides with, so the screen and the server cannot drift apart on either.
 *
 * SHIPS OFF, AND SAYS SO. The server half exists and is not deployed. Leave the
 * label until a live pair has been fired: a supervisor refused with the switch
 * off, and the same supervisor allowed with it on.
 */

import { DUTY_SWITCH_DEFAULT, DUTY_SWITCH_FIELD, readDutySwitch } from '@/lib/account-role-model';

export interface SupervisorDutySwitchProps {
  /** This one contact centre's settings blob. */
  queueSettings: unknown;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  /** True only once the server refuses live. Ships false. */
  enforced?: boolean;
}

export function SupervisorDutySwitch({
  queueSettings,
  onChange,
  disabled = false,
  enforced = false,
}: SupervisorDutySwitchProps) {
  const on = readDutySwitch(queueSettings);

  return (
    <div className="flex flex-col gap-1">
      <label className="flex items-center gap-2 text-[13px]">
        <input
          type="checkbox"
          name={DUTY_SWITCH_FIELD}
          checked={on}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
        Supervisors may set people available or unavailable in this contact centre
      </label>

      <span className="text-[11px] text-[var(--ink-4)]">
        {on
          ? 'A supervisor of this contact centre can change the duty of the people in it, and of nobody else.'
          : `Off${DUTY_SWITCH_DEFAULT === false ? ', which is how it starts' : ''}. A supervisor here can watch and help, and cannot change anybody's duty. Admins are not affected either way.`}
      </span>

      {!enforced ? (
        <span className="text-[11px] text-[var(--ink-4)]">
          Saved with the contact centre. Enforced after deploy — today the server lets a supervisor
          change duty for anybody in the company, so this switch does not hold anyone back yet.
        </span>
      ) : null}
    </div>
  );
}

export default SupervisorDutySwitch;
