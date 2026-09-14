import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, TimerOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import Loader from '@/components/custom/loader';
import { SettingCard, SettingRow } from '@/components/mcm/setting-card';
import { SectionHeading } from './section-heading';
import { SectionActions } from './section-actions';
import { handleAlert } from '@/lib/utils';
import { saveSection } from '@/lib/company-settings-api';
import { saveAgentDutyIdleSettings } from '@/services/api';
import { clampIdleSignoutMinutes, DUTY_POLICY_SECTION, DutyPolicy, LOCKED_SENTENCE } from '@/lib/workday-permissions';
import { DUTY_POLICY_QUERY_KEY, useDutyPolicy } from '@/hooks/use-agent-duty';

/* The idle-minutes field shows this the moment the switch goes on, so there
   is something in the box to look at and save rather than an empty required
   field - the same number Genesys defaults its own inactivity timeout to at
   the low end of its 5 min - 8 h range. */
const DEFAULT_IDLE_MINUTES = 15;

/* Company › Duty policy.
 *
 * Two switches, one object (`duty_policy`, schema_version 1).
 *
 * "Agents may change their own duty" (start and end their shift, take a
 * break). On - the default - they may. Off, an agent's duty chip is a
 * read-out with the sentence "Your supervisor sets your status", and the
 * server refuses the change for the AGENT role; admins and the account owner
 * are never locked, so somebody can still set each person's duty from
 * Performance › Agents. Company-wide, like the break reasons: a lock that
 * differed per queue would leave the same person locked in one and free in
 * another.
 *
 * "Supervisors may change an agent's duty". Off by default. A supervisor
 * reaches the people in their groups but administers nobody; this is the one
 * thing the company can hand them beyond watching. Stored as
 * `supervisor_may_change_duty` beside the lock; a policy saved before the
 * switch existed reads as off. */
const CompanyDutyPolicy = () => {
  const queryClient: any = useQueryClient();
  const { policy: saved, version, isLoading, isError, refetch } = useDutyPolicy();
  const [agentsMayChange, setAgentsMayChange] = useState(true);
  const [supervisorsMayChange, setSupervisorsMayChange] = useState(false);
  const [idleSignoutOn, setIdleSignoutOn] = useState(false);
  const [idleMinutesText, setIdleMinutesText] = useState(String(DEFAULT_IDLE_MINUTES));
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) {
      setAgentsMayChange(!saved.lock_own_status);
      setSupervisorsMayChange(saved.supervisor_may_change_duty);
      setIdleSignoutOn(saved.idle_signout_minutes > 0);
      if (saved.idle_signout_minutes > 0) setIdleMinutesText(String(saved.idle_signout_minutes));
    }
  }, [saved, dirty]);

  const idleMinutes = idleSignoutOn ? clampIdleSignoutMinutes(idleMinutesText) : 0;
  const idleMinutesInvalid = idleSignoutOn && (!idleMinutesText.trim() || idleMinutes < 5);

  const { mutate: save, isPending } = useMutation({
    mutationFn: async () => {
      const settings: DutyPolicy = {
        schema_version: 1,
        lock_own_status: !agentsMayChange,
        supervisor_may_change_duty: supervisorsMayChange,
        idle_signout_minutes: idleMinutes,
      };
      /* tenant-api stays the source of truth for the section; campaign-api's
         mirror is a second write, not a read of the first, so a company
         re-saving a name change elsewhere never resets this by accident. */
      await Promise.all([
        saveSection({
          section: DUTY_POLICY_SECTION,
          settings,
          ...(typeof version === 'number' ? { version } : {}),
        }),
        saveAgentDutyIdleSettings({ idle_signout_minutes: idleMinutes }),
      ]);
    },
    onSuccess: () => {
      handleAlert({ type: 'success', text: 'Duty policy saved' });
      setDirty(false);
      queryClient.invalidateQueries({ queryKey: DUTY_POLICY_QUERY_KEY });
    },
  });

  if (isLoading) return <Loader />;
  if (isError) {
    return (
      <div className="p-4 text-sm text-red-600">
        Could not load the duty policy.{' '}
        <button type="button" className="underline" onClick={() => refetch()}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <SectionHeading
        icon={<ShieldCheck size={20} />}
        title="Duty policy"
        description="Whether agents set their own duty - on duty, on a break, off duty - or somebody sets it for them, and whether a supervisor may be that somebody. Location and group admins and the account owner always can, from Performance › Agents."
      />
      <SettingCard
        icon={<ShieldCheck className="h-5 w-5" />}
        title="Who sets an agent's duty"
        description="Both apply to every agent in the company. On, agents use the duty chip in their header. Off, the chip only shows their state and the server refuses the change."
      >
        <SettingRow
          label="Agents may change their own duty"
          description={
            agentsMayChange
              ? 'Agents start and end their own shift and take their own breaks.'
              : `Locked. Agents see "${LOCKED_SENTENCE}" and an admin sets each person's duty.`
          }
          control={
            <Switch
              checked={agentsMayChange}
              onCheckedChange={(checked) => {
                setAgentsMayChange(checked);
                setDirty(true);
              }}
            />
          }
        />
        <SettingRow
          label="Supervisors may change an agent's duty"
          description="Off by default. When on, a supervisor can set On duty, Off duty or a break for people in their groups. Location and group admins can always do this."
          control={
            <Switch
              checked={supervisorsMayChange}
              onCheckedChange={(checked) => {
                setSupervisorsMayChange(checked);
                setDirty(true);
              }}
            />
          }
        />
      </SettingCard>
      <SettingCard
        icon={<TimerOff className="h-5 w-5" />}
        title="Sign out an idle agent"
        description="A person whose browser has closed or lost its connection already stops being offered leads. Off by default, this also ends their shift after they have been gone this long, so they no longer sit in every duty report as if still on the clock. Never signs someone out mid-call."
      >
        <SettingRow
          label="Sign out after the browser has been gone"
          description={
            idleSignoutOn
              ? 'Applies company-wide, to every agent.'
              : 'Off. An agent who never comes back stays on duty on the dialer’s own books.'
          }
          control={
            <Switch
              checked={idleSignoutOn}
              onCheckedChange={(checked) => {
                setIdleSignoutOn(checked);
                if (checked && !idleMinutesText.trim()) setIdleMinutesText(String(DEFAULT_IDLE_MINUTES));
                setDirty(true);
              }}
            />
          }
        />
        {idleSignoutOn ? (
          <div className="flex flex-col gap-1 pl-1">
            <Input
              type="number"
              label="Minutes"
              min={5}
              max={480}
              step={1}
              value={idleMinutesText}
              error={idleMinutesInvalid ? 'Between 5 and 480 minutes.' : undefined}
              onChange={(e) => {
                setIdleMinutesText(e.target.value);
                setDirty(true);
              }}
            />
            <p className="text-xs text-gray-500">Between 5 and 480 minutes (8 hours).</p>
          </div>
        ) : null}
      </SettingCard>
      <SectionActions>
        <Button
          type="button"
          variant="primary"
          className="min-h-9"
          disabled={!dirty || isPending || idleMinutesInvalid}
          onClick={() => save()}
        >
          {isPending ? 'Saving…' : 'Save'}
        </Button>
      </SectionActions>
    </div>
  );
};

export default CompanyDutyPolicy;
