import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Info, Lock, User, Users } from 'lucide-react';
import Loader from '@/components/custom/loader';
import { handleAlert } from '@/lib/utils';
import { getSection, saveSection } from '@/lib/company-settings-api';
import { QUEUE_SECTION, readGraceSeconds } from '@/lib/queue-company-settings';
import { saveAgentDutyIdleSettings } from '@/services/api';
import {
  clampIdleSignoutMinutes,
  DUTY_POLICY_SECTION,
  DutyPolicy,
} from '@/lib/workday-permissions';
import { DUTY_POLICY_QUERY_KEY, useDutyPolicy } from '@/hooks/use-agent-duty';
import {
  CrCard,
  CrField,
  CrIndent,
  CrLive,
  CrRow,
  CrSection,
  CrStatus,
  CrToggle,
  CrYesNo,
  useSaveUnit,
} from './rules-kit';
import { QUEUE_SECTION_QUERY_KEY } from './company-queue-grace';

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

  /* The lost-connection grace lives under Break reasons; shown here read-only
     because the idle sign-out waits for it first. Same query, same cache. */
  const grace = useQuery({
    queryKey: QUEUE_SECTION_QUERY_KEY,
    queryFn: () => getSection(QUEUE_SECTION),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const graceSeconds = readGraceSeconds(grace.data?.settings);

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

  const { mutateAsync: save, isPending } = useMutation({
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

  const onOff = (v: boolean) => (v ? 'On' : 'Off');
  /* Saved by the header's Save settings (rules-kit/save-registry.tsx). */
  useSaveUnit({
    id: 'duty-policy',
    label: 'Duty policy',
    anchor: 'duty-agents',
    dirty,
    saving: isPending,
    blockedReason: isLoading
      ? 'Still loading the duty policy.'
      : isError
        ? 'The duty policy could not be loaded. Reload the page first.'
        : null,
    invalid: idleMinutesInvalid ? 'Sign out an idle agent: enter between 5 and 480 minutes.' : null,
    save: async () => {
      try {
        await save();
        return true;
      } catch {
        return false;
      }
    },
    discard: () => setDirty(false),
    changes: () => {
      const out = [];
      if (agentsMayChange === saved.lock_own_status)
        out.push({
          label: 'Agents may change their own duty',
          from: onOff(!saved.lock_own_status),
          to: onOff(agentsMayChange),
          anchor: 'duty-agents',
        });
      if (supervisorsMayChange !== saved.supervisor_may_change_duty)
        out.push({
          label: 'Supervisors may change an agent’s duty',
          from: onOff(saved.supervisor_may_change_duty),
          to: onOff(supervisorsMayChange),
          anchor: 'duty-supervisors',
        });
      if (idleMinutes !== saved.idle_signout_minutes)
        out.push({
          label: 'Sign out an idle agent',
          from:
            saved.idle_signout_minutes > 0 ? `After ${saved.idle_signout_minutes} minutes` : 'Off',
          to: idleMinutes > 0 ? `After ${idleMinutes} minutes` : 'Off',
          anchor: 'duty-signout',
        });
      return out;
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
    <div className="cr-stack">
      <CrCard title="Who can set duty today" desc="Summary of the choices below.">
        <div className="cr-tblwrap">
          <table className="cr-tbl">
            <thead>
              <tr>
                <th>Role</th>
                <th>Own duty</th>
                <th>An agent’s duty</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Agent</th>
                <td>
                  <CrYesNo yes={agentsMayChange} />
                </td>
                <td>
                  <CrYesNo yes={false} />
                </td>
              </tr>
              <tr>
                <th scope="row">Supervisor</th>
                <td>
                  <CrYesNo yes />
                </td>
                <td>
                  <CrYesNo yes={supervisorsMayChange} />
                </td>
              </tr>
              <tr>
                <th scope="row">Admin</th>
                <td>
                  <CrYesNo yes />
                </td>
                <td>
                  <CrYesNo yes />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </CrCard>

      <CrSection
        id="duty-agents"
        icon={<User />}
        title="Who sets an agent’s duty"
        badges={<CrStatus kind="active" />}
      >
        <div className="cr-roles">
          <div className="cr-role">
            <div className="cr-role-h">
              <span className="cr-role-i" aria-hidden>
                <User size={18} />
              </span>
              <div>
                <h3>Agents</h3>
                <p>If agents set their own duty, they control when they receive queue calls.</p>
              </div>
            </div>
            <CrRow
              title="Agents may change their own duty"
              titleId="duty-agents-t"
              desc={
                agentsMayChange
                  ? 'Agents switch between on duty and off duty themselves.'
                  : 'Locked. An admin sets each duty.'
              }
              control={
                <CrToggle
                  labelledby="duty-agents-t"
                  checked={agentsMayChange}
                  onChange={(checked) => {
                    setAgentsMayChange(checked);
                    setDirty(true);
                  }}
                />
              }
            />
          </div>
          <div className="cr-role" data-setting="duty-supervisors">
            <div className="cr-role-h">
              <span className="cr-role-i" aria-hidden>
                <Users size={18} />
              </span>
              <div>
                <h3>Supervisors</h3>
                <p>Lets supervisors put agents on or off duty during busy or quiet times.</p>
              </div>
            </div>
            <CrRow
              title="Supervisors may change an agent’s duty"
              titleId="duty-supervisors-t"
              desc="A supervisor can set duty on behalf of an agent."
              control={
                <CrToggle
                  labelledby="duty-supervisors-t"
                  checked={supervisorsMayChange}
                  onChange={(checked) => {
                    setSupervisorsMayChange(checked);
                    setDirty(true);
                  }}
                />
              }
            />
          </div>
        </div>
      </CrSection>

      <CrSection
        id="duty-signout"
        icon={<Lock />}
        title="Sign out an idle agent"
        badges={<CrStatus kind="active" />}
      >
        <CrCard>
          <CrRow
            title="Sign out after the browser has been gone"
            titleId="duty-signout-t"
            desc="Stops queues from sending calls to someone who has walked away. Applies to every agent."
            extra={
              <div className="cr-row-n">
                <Info size={13} aria-hidden />
                Uses the lost-connection grace period (
                {graceSeconds === null ? 'default' : `${graceSeconds} seconds`}) set under Break
                reasons.
              </div>
            }
            control={
              <CrToggle
                labelledby="duty-signout-t"
                checked={idleSignoutOn}
                onChange={(checked) => {
                  setIdleSignoutOn(checked);
                  if (checked && !idleMinutesText.trim())
                    setIdleMinutesText(String(DEFAULT_IDLE_MINUTES));
                  setDirty(true);
                }}
              />
            }
          />
          {idleSignoutOn ? (
            <CrIndent>
              <CrField
                label="Minutes"
                htmlFor="duty-idle-minutes"
                required
                hint="Whole minutes, 5 to 480. How long the browser can be gone before the agent is signed out."
                error={idleMinutesInvalid ? 'Between 5 and 480 minutes.' : undefined}
              >
                <input
                  id="duty-idle-minutes"
                  className="cr-inp cr-inp-num"
                  type="number"
                  inputMode="numeric"
                  min={5}
                  max={480}
                  step={1}
                  value={idleMinutesText}
                  aria-invalid={idleMinutesInvalid || undefined}
                  onChange={(e) => {
                    setIdleMinutesText(e.target.value);
                    setDirty(true);
                  }}
                />
              </CrField>
            </CrIndent>
          ) : null}
          <CrLive>Queues stop offering calls to a signed-out agent within about a minute.</CrLive>
        </CrCard>
      </CrSection>
    </div>
  );
};

export default CompanyDutyPolicy;
