/* PE-5 on the contact-centre editor: may a supervisor change an agent's duty
 * HERE?
 *
 * The owner's decision of 21 September: off by default, and answered per
 * contact centre rather than once for the whole company. A busy sales queue and
 * a compliance queue should not have to give the same answer.
 *
 * THE CONTRACT IT WRITES AGAINST. `POST /api/membership/duty-switch`, body
 * `{ queue_uuid, enabled }`, built by the server lane on
 * security/c1-c2-c3-audit-fixes-20260921 and NOT DEPLOYED. `enabled` must be a
 * real boolean, and `false` is STORED rather than removed, because the narrower
 * answer has to survive.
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

import { useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { useMutation } from '@tanstack/react-query';

import { SettingCard, SettingRow } from '@/components/mcm/setting-card';
import SupervisorDutySwitch from '@/components/custom/supervisor-duty-switch';
import { useRoleModelCapability } from '@/hooks/use-role-model-capability';
import { setSupervisorDutySwitch } from '@/services/api';
import { DUTY_SWITCH_FIELD } from '@/lib/account-role-model';
import { describeError, UNAVAILABLE_LABEL, WHO_CAN } from '@/lib/role-model-capability';

/** The server reads a contact centre by its 24-hex ObjectId. */
const isQueueIdLike = (value: unknown): boolean => /^[0-9a-f]{24}$/i.test(String(value ?? '').trim());

const SupervisorDutyCard = ({ queueUuid = '' }: { queueUuid?: string }) => {
  const { control, setValue } = useFormContext();
  const on = useWatch({ control, name: DUTY_SWITCH_FIELD, defaultValue: false });
  const { capability, probing } = useRoleModelCapability();
  const enforced = capability.supervisor_duty_switch;
  const [problem, setProblem] = useState('');

  /* A switch belongs to a contact centre that exists. While one is being
     created there is nothing to write it to. */
  const savedQueue = isQueueIdLike(queueUuid);

  const { mutate: save, isPending } = useMutation({
    mutationFn: (enabled: boolean) => setSupervisorDutySwitch({ queue_uuid: queueUuid, enabled }),
    onError: (failure: unknown, enabled) => {
      /* Back to what it was before the click, not to the click. */
      setValue(DUTY_SWITCH_FIELD, !enabled, { shouldDirty: false });
      setProblem(describeError(failure, WHO_CAN.supervisor_duty_switch).message);
    },
    onSuccess: () => setProblem(''),
  });

  const change = (next: boolean) => {
    setProblem('');
    setValue(DUTY_SWITCH_FIELD, next, { shouldDirty: true });
    if (enforced && savedQueue) save(next);
  };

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
        onChange={change}
        disabled={!enforced || probing || isPending || !savedQueue}
        enforced={enforced}
      />

      {enforced && !savedQueue ? (
        <SettingRow
          label="Save this contact centre first"
          description="This answer is stored against one contact centre, so there has to be one to store it against."
        />
      ) : null}

      {problem ? (
        <SettingRow label="Not saved" description={<span role="alert">{problem}</span>} />
      ) : null}
    </SettingCard>
  );
};

export default SupervisorDutyCard;
