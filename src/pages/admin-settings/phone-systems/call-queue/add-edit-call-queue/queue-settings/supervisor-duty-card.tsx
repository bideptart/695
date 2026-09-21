/* PE-5 on the contact-centre editor: may a supervisor change an agent's duty
 * HERE?
 *
 * The owner's decision of 21 September: off by default, and answered per
 * contact centre rather than once for the whole company. A busy sales queue and
 * a compliance queue should not have to give the same answer.
 *
 * OFF IS THE HONEST DEFAULT AND THE HONEST DISPLAY. The deployed duty guard has
 * no scope check of any kind — measured on 104.194.8.181 on 21 September, zero
 * references to AdminScopeService in WorkdayPermissionGuard.js against a control
 * of three to PermissionTreeService in the same file. So today a supervisor can
 * change duty for anybody in the company whatever this switch says, and the card
 * says exactly that rather than implying a guard that is not there.
 *
 * The field name and the default come from the pure model, so the screen and
 * the server cannot drift apart on either.
 */

import { useFormContext, useWatch } from 'react-hook-form';

import { SettingCard } from '@/components/mcm/setting-card';
import SupervisorDutySwitch from '@/components/custom/supervisor-duty-switch';
import { useRoleModelCapability } from '@/hooks/use-role-model-capability';
import { DUTY_SWITCH_FIELD } from '@/lib/account-role-model';
import { UNAVAILABLE_LABEL } from '@/lib/role-model-capability';

const SupervisorDutyCard = () => {
  const { control, setValue } = useFormContext();
  const on = useWatch({ control, name: DUTY_SWITCH_FIELD, defaultValue: false });
  const { capability, probing } = useRoleModelCapability();
  const enforced = capability.supervisor_duty_switch;

  return (
    <SettingCard
      title="What a supervisor may do here"
      description="A supervisor of this contact centre watches and helps: they listen in, see the reports, and configure nothing. Whether they may also set somebody available is answered per contact centre, and it starts off."
      status={enforced ? undefined : 'coming-soon'}
      note={
        enforced ? undefined : (
          <>
            <strong>{UNAVAILABLE_LABEL}.</strong> The live server&rsquo;s duty check does not look
            at this switch, or at which contact centre a supervisor belongs to, so today a
            supervisor can change duty for anybody in the company however this is set. Leaving it
            off changes nothing until that ships; turning it on would change nothing either, which
            is why it cannot be turned on here yet.
          </>
        )
      }
    >
      <SupervisorDutySwitch
        queueSettings={{ [DUTY_SWITCH_FIELD]: on === true }}
        onChange={(next) => setValue(DUTY_SWITCH_FIELD, next, { shouldDirty: true })}
        disabled={!enforced || probing}
        enforced={enforced}
      />
    </SettingCard>
  );
};

export default SupervisorDutyCard;
