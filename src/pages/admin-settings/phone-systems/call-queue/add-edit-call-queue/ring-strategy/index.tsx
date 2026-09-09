import CustomSelect from '@/components/custom/custom-select';
import { useFormContext } from 'react-hook-form';
import { useQuery } from '@tanstack/react-query';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import CustomAvatar from '@/components/custom/custom-avatar';
import { Icon } from '@/assets/icons/icon';
import {
  AFTER_CALL_LIMITS,
  ESCALATION_LIMITS,
  MEMBER_TIERS,
  CALL_DISTRIBUTION_DATA,
  DEPARTMENT_RING_STRATEGY_DESC,
  LAST_AGENT_MODES,
  ROUTING_EVALUATIONS,
  ROUTING_PRIORITIES,
  WAITING_LIMITS,
} from '../../constant';
import StarRating from '@/components/custom/star-rating';
import { Link } from 'react-router-dom';
import { holdsQueueSkills, useMembersSkills, useSkillsCatalogue, widenLadder } from '@/hooks/use-queue-skills';
import { SettingCard, SettingGrid, SettingNest, SettingRow } from '@/components/mcm/setting-card';
import RingPreview from '../ring-preview';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import SelectedMemberList from '@/pages/admin-settings/phone-systems/departments/new-department/selected-member-list';
import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults } from '@/lib/company-defaults';
import { getRingTimeOptions, seedDeviceRingTime } from '@/lib/company-ring-time';

const RingStrategy = () => {
  const { setValue, watch } = useFormContext();
  const [watchMembers = [], watchRingStrategy] = watch(['members', 'settings.ring_strategy.value']);
  const isRingAllStrategy = watchRingStrategy?.value === 'ring-all';

  /* Same company record, same cache key as the rest of the drawer, so this
     costs no extra request. A member who has never been given a ring time
     starts on the company's number; one who has keeps what was chosen. */
  const { data: companyDefaults } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
    staleTime: 5 * 60 * 1000,
  });
  const companySettings = companyDefaults?.settings;

  const getRingTimeOption = (ringTime: any) => seedDeviceRingTime(ringTime, companySettings);

  /* The skills this queue asks for, and who on it holds them. */
  const routing = watch('settings.routing') || {};
  const requiredSkills: string[] = Array.isArray(routing?.required_skills)
    ? routing.required_skills.map(String)
    : [];
  const { options: skillOptions, isLoading: skillsLoading } = useSkillsCatalogue();
  const { byUser: memberSkills } = useMembersSkills(
    (watchMembers || []).map((m: any) => m?.user_uuid),
  );
  const holders = (watchMembers || []).filter((m: any) =>
    holdsQueueSkills(memberSkills[String(m?.user_uuid || '')], {
      required_skills: requiredSkills,
      min_stars: Number(routing?.min_stars) || 1,
      evaluation: routing?.evaluation === 'ANY' ? 'ANY' : 'ALL',
    }),
  );

  const getRingStrategyLabel = () => {
    const index = CALL_DISTRIBUTION_DATA.findIndex(
      (item) => item?.value === watch('settings.ring_strategy.value')?.value,
    );
    return index !== -1 ? CALL_DISTRIBUTION_DATA?.[index]?.label : '';
  };

  const syncRingAllMemberTimes = (ringTime: any, members = watchMembers) => {
    const nextRingTime = getRingTimeOption(ringTime);

    setValue(
      'members',
      (members || []).map((member: any) => ({
        ...member,
        ring_time: nextRingTime,
      })),
      { shouldValidate: true },
    );
  };

  const handleRingTimeChange = (value: any, index: number) => {
    const nextRingTime = getRingTimeOption(value);

    if (isRingAllStrategy) {
      syncRingAllMemberTimes(nextRingTime);
      return;
    }

    setValue(`members.${index}.ring_time`, nextRingTime, { shouldValidate: true });
  };

  /* Only offered while widening is switched on. A tier column sitting there
     when nothing widens is a control that cannot do anything, and reads as
     broken rather than as unused. */
  const renderTierSelect = (member: any, index: number) => (
    <CustomSelect
      className="w-44"
      options={MEMBER_TIERS}
      handleChange={(value: any) =>
        setValue(`members.${index}.tier`, value?.value ?? 1, { shouldValidate: true })
      }
      value={MEMBER_TIERS.find((tier) => tier.value === (member?.tier ?? 1)) || MEMBER_TIERS[0]}
      menuPlacement="auto"
    />
  );

  const renderRingTimeSelect = (member: any, index: number) => {
    const stored = member?.ring_time ?? member?.timeout;

    return (
      <CustomSelect
        className="w-56"
        /* The list carries the company's number when it is not one of the two
           shipped choices, so a queue sitting on it is a real selection rather
           than a blank box the first click would silently rewrite. */
        options={getRingTimeOptions(companySettings, stored)}
        handleChange={(value) => handleRingTimeChange(value, index)}
        value={getRingTimeOption(stored)}
        placeholder="Select time"
      />
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto pr-1">
      <div className="flex flex-col gap-4 px-1 sm:px-3 lg:flex-row lg:items-start lg:gap-5">
        <p className="text-gray-800 text-sm">
          Set how you'd like to answer calls when conditions are met.{' '}
        </p>
        <div className="w-full lg:max-w-[300px] lg:pl-1">
          <CustomSelect
            options={CALL_DISTRIBUTION_DATA}
            handleChange={(value) => {
              setValue('settings.ring_strategy.value', value);
              if (value?.value === 'ring-all') {
                const firstMemberWithRingTime = watchMembers.find(
                  (member: any) => member?.ring_time || member?.timeout,
                );
                const firstMemberRingTime =
                  firstMemberWithRingTime?.ring_time ?? firstMemberWithRingTime?.timeout;

                syncRingAllMemberTimes(firstMemberRingTime);
              }
            }}
            placeholder={'Select ring strategy'}
            className="w-full"
            value={
              watch('settings.ring_strategy.value')?.value
                ? {
                    label: watch('settings.ring_strategy.value')?.label || getRingStrategyLabel(),
                    value: watch('settings.ring_strategy.value')?.value,
                  }
                : { label: '', value: '' }
            }
          />
          <p className="text-gray-800 text-xs mt-3">
            {DEPARTMENT_RING_STRATEGY_DESC[
              watch('settings.ring_strategy.value')
                ?.value as keyof typeof DEPARTMENT_RING_STRATEGY_DESC
            ] || ''}
          </p>
        </div>
      </div>

      {/* Skills this queue asks for. Rated per person on their profile; the
          queue service offers only people who hold them, best rated first. */}
      <SettingCard
        title="Skills this queue needs"
        description="Pick the skills a person must hold to take these calls. People are rated on their profile; the highest-rated free person rings first."
      >
        <SettingRow
          label="Required skills"
          description={
            skillOptions.length
              ? 'Leave empty and everybody on the queue rings, as before.'
              : 'No skills exist yet. Add some under Phone System → Skills, then rate people on them.'
          }
          status={requiredSkills.length ? 'active' : 'off'}
          control={
            <div className="w-72 max-w-full">
              <CustomSelect
                isMulti
                isClearable
                isLoading={skillsLoading}
                placeholder={skillOptions.length ? 'Choose skills' : 'No skills yet'}
                options={skillOptions}
                value={skillOptions.filter((o) => requiredSkills.includes(o.value))}
                handleChange={(picked: any) =>
                  setValue(
                    'settings.routing.required_skills',
                    (Array.isArray(picked) ? picked : []).map((o: any) => String(o?.value)),
                    { shouldDirty: true },
                  )
                }
              />
            </div>
          }
        />

        <SettingNest when={requiredSkills.length > 0}>
          <SettingRow
            label="Lowest rating that counts"
            description="A person rated below this is not offered the call. One star means anyone who holds the skill at all."
            control={
              <div className="flex items-center gap-2">
                <StarRating
                  value={Number(routing?.min_stars) || 1}
                  label="Minimum"
                  onChange={(next) =>
                    setValue('settings.routing.min_stars', Math.max(1, Math.min(5, next || 1)), {
                      shouldDirty: true,
                    })
                  }
                />
                <span className="text-xs text-gray-500 tabular-nums">
                  {Number(routing?.min_stars) || 1} of 5
                </span>
              </div>
            }
          />

          {requiredSkills.length > 1 && (
            <SettingRow
              label="A person needs"
              description="Whether one skill is enough, or all of them are required."
              control={
                <div className="w-56">
                  <CustomSelect
                    options={ROUTING_EVALUATIONS}
                    value={
                      ROUTING_EVALUATIONS.find((o) => o.value === (routing?.evaluation || 'ALL')) ||
                      ROUTING_EVALUATIONS[0]
                    }
                    handleChange={(picked: any) =>
                      setValue('settings.routing.evaluation', picked?.value === 'ANY' ? 'ANY' : 'ALL', {
                        shouldDirty: true,
                      })
                    }
                  />
                </div>
              }
            />
          )}

          <p
            className={`text-xs px-1 ${
              holders.length ? 'text-gray-600' : 'text-amber-700'
            }`}
          >
            {!watchMembers?.length
              ? 'Add members on the Members tab to see who holds these skills.'
              : holders.length
                ? `${holders.length} of ${watchMembers.length} member${
                    watchMembers.length === 1 ? '' : 's'
                  } hold${holders.length === 1 ? 's' : ''} these skills and will be offered calls.`
                : 'Nobody on this queue holds these skills yet, so the queue rings everyone until somebody is rated. Rate people on their profile, or change the skills.'}{' '}
            <Link to="/admin-settings/phone/skills" className="text-primary underline">
              Manage skills
            </Link>
          </p>
        </SettingNest>
      </SettingCard>

      {/* Priority between queues. Every waiting call asks the queue picker on
          its own, so two queues sharing a person used to race for them; the
          picker now keeps a free person for the higher-priority caller, or the
          longer-waiting one at the same priority. */}
      <SettingCard
        title="Priority between queues"
        description="When the same people answer for several queues, whose caller gets a free person first."
      >
        <SettingRow
          label="This queue's priority"
          description={
            ROUTING_PRIORITIES.find((o) => o.value === (Number(routing?.priority) || 5))
              ?.description || 'First come, first served across queues.'
          }
          status={(Number(routing?.priority) || 5) === 5 ? 'off' : 'active'}
          control={
            <div className="w-56">
              <CustomSelect
                options={ROUTING_PRIORITIES}
                value={
                  ROUTING_PRIORITIES.find((o) => o.value === (Number(routing?.priority) || 5)) ||
                  ROUTING_PRIORITIES[1]
                }
                handleChange={(picked: any) =>
                  setValue('settings.routing.priority', Number(picked?.value) || 5, {
                    shouldDirty: true,
                  })
                }
              />
            </div>
          }
        />
      </SettingCard>

      {/* Widening the ring rather than failing. Each round adds the next tier
          and, when the queue asks for skills, drops the skill bar one notch
          (the queue's minimum, then one star, then none). The queue picker
          does exactly this, in lockstep, every widen_after_seconds. */}
      <SettingCard
        title="Widening the ring"
        description="What happens when the first group of people does not pick up."
      >
        <SettingRow
          label="Widen the ring if nobody answers"
          description={
            requiredSkills.length
              ? 'Each round adds the next tier and lowers the skill bar one notch: first to one star, then the requirement is dropped. People are added, never swapped out. Off, the skill requirement holds for the whole wait.'
              : 'Start with tier 1, then bring in the next tier. People are added, never swapped out, so the first group keeps ringing.'
          }
          status={watch('settings.escalation.enabled') ? 'active' : 'off'}
          control={
            <Switch
              checked={!!watch('settings.escalation.enabled')}
              onCheckedChange={(checked: boolean) =>
                setValue('settings.escalation.enabled', checked)
              }
            />
          }
        />

        <SettingNest when={!!watch('settings.escalation.enabled')}>
          <SettingRow
            label="Widen after (seconds)"
            description="How long the first group rings before more people are added. Below fifteen seconds nobody has had a fair chance to answer."
            control={
              <Input
                type="number"
                min={ESCALATION_LIMITS.widen_after_seconds.min}
                max={ESCALATION_LIMITS.widen_after_seconds.max}
                value={watch('settings.escalation.widen_after_seconds') ?? ''}
                onChange={(event) =>
                  setValue('settings.escalation.widen_after_seconds', Number(event.target.value))
                }
              />
            }
          />

          {requiredSkills.length > 0 && (
            <ol className="text-xs text-gray-600 px-1 flex flex-col gap-0.5">
              {widenLadder({
                tiers: (watchMembers || []).map((m: any) => Number(m?.tier) || 1),
                routing: {
                  required_skills: requiredSkills,
                  min_stars: Number(routing?.min_stars) || 1,
                  evaluation: routing?.evaluation === 'ANY' ? 'ANY' : 'ALL',
                },
                widenAfterSeconds: Number(watch('settings.escalation.widen_after_seconds')) || 30,
              }).map((r) => (
                <li key={r.round} className="tabular-nums">
                  <span className="font-medium text-gray-800">Round {r.round}</span>
                  {r.fromSeconds ? ` from ${r.fromSeconds}s` : ' at once'}:{' '}
                  {r.tiersUpTo > 1 ? `tiers 1–${r.tiersUpTo}` : 'tier 1'},{' '}
                  {r.bar > 0
                    ? `skills at ${r.bar === 1 ? '1 star' : `${r.bar}+ stars`}`
                    : 'no skill requirement'}
                </li>
              ))}
            </ol>
          )}
        </SettingNest>
      </SettingCard>

      <RingPreview />

      {/* Who the queue prefers to ring, and what it is measured against.
          Last agent sends a repeat caller back to whoever they spoke to last —
          both reference platforms have it, we had nothing. It always falls back
          to normal routing when that person is not free: holding a caller for
          one person is a choice, never a side effect.
          Service level gives reporting a target, so a supervisor sees a number
          against a goal instead of a bare average.
          Last agent is honoured by the queue picker (it looks the repeat caller
          up and tries that person first, alone, then routes normally). The
          service-level target is stored only: reporting still measures against
          a fixed 20 seconds. */}
      <SettingCard
        title="Who to prefer, and the target"
        description="Two choices a supervisor makes about the queue rather than about a single call."
      >
        <SettingRow
          label="Send them back to the person they spoke to last"
          description="Familiar voice, no repeating themselves. If that person is busy or signed out the call routes normally - nobody waits for one agent unless you ask for it."
          status={
            watch('settings.after_call.last_agent.mode') &&
            watch('settings.after_call.last_agent.mode') !== 'DISABLED'
              ? 'active'
              : 'off'
          }
          control={
            <CustomSelect
              options={LAST_AGENT_MODES}
              handleChange={(value: any) =>
                setValue('settings.after_call.last_agent.mode', value?.value || 'DISABLED')
              }
              value={
                LAST_AGENT_MODES.find(
                  (mode) => mode.value === watch('settings.after_call.last_agent.mode'),
                ) || LAST_AGENT_MODES[0]
              }
              menuPlacement="auto"
            />
          }
        />

        <SettingNest when={watch('settings.after_call.last_agent.mode') !== 'DISABLED'}>
          <SettingRow
            label="Only within (hours)"
            description="After this long, treat it as a new call and route it normally."
            control={
              <Input
                type="number"
                min={AFTER_CALL_LIMITS.window_hours.min}
                max={AFTER_CALL_LIMITS.window_hours.max}
                value={watch('settings.after_call.last_agent.window_hours') ?? ''}
                onChange={(event) =>
                  setValue(
                    'settings.after_call.last_agent.window_hours',
                    Number(event.target.value),
                  )
                }
              />
            }
          />
        </SettingNest>

        <SettingRow
          label="Set a target for answering"
          description="Reporting compares against this instead of showing a bare average, so a supervisor sees a number against a goal."
          status="coming-soon"
          control={
            <Switch
              checked={!!watch('settings.after_call.service_level.enabled')}
              onCheckedChange={(checked: boolean) =>
                setValue('settings.after_call.service_level.enabled', checked)
              }
            />
          }
        />

        <SettingNest when={!!watch('settings.after_call.service_level.enabled')}>
          <SettingGrid>
            <Input
              label="Answer this share of calls (%)"
              type="number"
              min={AFTER_CALL_LIMITS.percent.min}
              max={AFTER_CALL_LIMITS.percent.max}
              value={watch('settings.after_call.service_level.percent') ?? ''}
              onChange={(event) =>
                setValue('settings.after_call.service_level.percent', Number(event.target.value))
              }
            />
            <Input
              label="Within this many seconds"
              type="number"
              min={AFTER_CALL_LIMITS.seconds.min}
              max={AFTER_CALL_LIMITS.seconds.max}
              value={watch('settings.after_call.service_level.seconds') ?? ''}
              onChange={(event) =>
                setValue('settings.after_call.service_level.seconds', Number(event.target.value))
              }
            />
          </SettingGrid>
        </SettingNest>
      </SettingCard>

      {/* What happens while somebody waits.
          Established systems all do three things here that we did not: offer a
          callback so the caller can hang up and keep their place, tell them
          where they are in the line, and repeat a message on a timer.
          These controls are saved with the queue (since 7 Sep 2026 the site
          sends them; the queue service accepts them). The switch acts on the
          position announcement today; the wait-time estimate and the callback
          offer are stored until the call path can act on them, and say so. */}
      <SettingCard
        title="While the caller waits"
        description="What somebody hears, and what they can do, between joining the line and being answered."
      >
        <SettingRow
          label="Tell them where they are in the line"
          description="Callers who know they are third wait more willingly than callers who know nothing. The switch reads this and says the position while they wait."
          status="active"
          control={
            <Switch
              checked={!!watch('settings.waiting.announce_position')}
              onCheckedChange={(checked: boolean) =>
                setValue('settings.waiting.announce_position', checked)
              }
            />
          }
        />

        <SettingRow
          label="Tell them roughly how long"
          description="An estimate from how long recent calls have taken. Better a rough number than silence."
          status="coming-soon"
          control={
            <Switch
              checked={!!watch('settings.waiting.announce_wait_time')}
              onCheckedChange={(checked: boolean) =>
                setValue('settings.waiting.announce_wait_time', checked)
              }
            />
          }
        />

        <SettingRow
          label="Offer to call them back"
          description="They hang up and keep their place. The queue rings them when their turn comes, so a long wait does not have to be spent holding."
          status="coming-soon"
          control={
            <Switch
              checked={!!watch('settings.waiting.callback.enabled')}
              onCheckedChange={(checked: boolean) =>
                setValue('settings.waiting.callback.enabled', checked)
              }
            />
          }
        />

        <SettingNest when={!!watch('settings.waiting.callback.enabled')}>
          <SettingRow
            label="Offer it once this many are waiting"
            description="Below this, callers are likely to be answered quickly enough that offering would be a nuisance."
            control={
              <Input
                type="number"
                min={WAITING_LIMITS.offer_after_callers.min}
                max={WAITING_LIMITS.offer_after_callers.max}
                value={watch('settings.waiting.callback.offer_after_callers') ?? ''}
                onChange={(event) =>
                  setValue(
                    'settings.waiting.callback.offer_after_callers',
                    Number(event.target.value),
                  )
                }
              />
            }
          />
          <SettingRow
            label="Or once the wait passes (minutes)"
            description="Whichever happens first."
            control={
              <Input
                type="number"
                min={WAITING_LIMITS.offer_after_minutes.min}
                max={WAITING_LIMITS.offer_after_minutes.max}
                value={watch('settings.waiting.callback.offer_after_minutes') ?? ''}
                onChange={(event) =>
                  setValue(
                    'settings.waiting.callback.offer_after_minutes',
                    Number(event.target.value),
                  )
                }
              />
            }
          />
          <SettingRow
            label="Try this many times"
            description="If nobody picks up when the queue rings them back."
            control={
              <Input
                type="number"
                min={WAITING_LIMITS.max_attempts.min}
                max={WAITING_LIMITS.max_attempts.max}
                value={watch('settings.waiting.callback.max_attempts') ?? ''}
                onChange={(event) =>
                  setValue('settings.waiting.callback.max_attempts', Number(event.target.value))
                }
              />
            }
          />
          <SettingRow
            label="Wait between tries (minutes)"
            description="Long enough that a second ring is not an annoyance."
            control={
              <Input
                type="number"
                min={WAITING_LIMITS.retry_after_minutes.min}
                max={WAITING_LIMITS.retry_after_minutes.max}
                value={watch('settings.waiting.callback.retry_after_minutes') ?? ''}
                onChange={(event) =>
                  setValue(
                    'settings.waiting.callback.retry_after_minutes',
                    Number(event.target.value),
                  )
                }
              />
            }
          />
          <SettingRow
            label="Give up after (hours)"
            description="Past this the callback is dropped rather than ringing somebody about a problem from yesterday."
            control={
              <Input
                type="number"
                min={WAITING_LIMITS.expires_after_hours.min}
                max={WAITING_LIMITS.expires_after_hours.max}
                value={watch('settings.waiting.callback.expires_after_hours') ?? ''}
                onChange={(event) =>
                  setValue(
                    'settings.waiting.callback.expires_after_hours',
                    Number(event.target.value),
                  )
                }
              />
            }
          />
        </SettingNest>
      </SettingCard>

      <div className="w-full">
        <p className="font-semibold text-gray-900 truncate text-md mb-2">Call Queue Members</p>
        {watch('settings.ring_strategy.value')?.value === 'top-down' ? (
          <>
            <div className="w-full lg:w-2/3">
              <div className="flex flex-col gap-2 overflow-auto border border-gray-200 rounded-xl">
                <Table className="w-full text-sm text-gray-700 h-full ">
                  <TableHeader className="bg-gray-100/40 text-gray-90/80">
                    <TableRow>
                      <TableHead className="px-4 py-2 font-medium text-left "></TableHead>

                      <TableHead className="px-4 py-2 font-medium text-left ">Name</TableHead>
                      <TableHead className="px-4 py-2 font-medium text-left ">Ring For</TableHead>
                      {watch('settings.escalation.enabled') && (
                        <TableHead className="px-4 py-2 font-medium text-left ">Tier</TableHead>
                      )}
                    </TableRow>
                  </TableHeader>

                  <TableBody className="bg-white w-full font-normal">
                    <SelectedMemberList
                      {...{
                        members: watchMembers,
                        setValue,
                        renderRight: renderRingTimeSelect,
                      }}
                    />
                  </TableBody>
                </Table>
              </div>
            </div>
          </>
        ) : (
          <div className="w-full lg:w-2/3">
            <div className="flex flex-col gap-2 overflow-auto border border-gray-200 rounded-xl">
              <Table className="w-full text-sm text-gray-700 h-full ">
                <TableHeader className="bg-gray-100/40 text-gray-90/80">
                  <TableRow>
                    <TableHead className="px-4 py-2 font-medium text-left text-text-gray-90/80">
                      Name
                    </TableHead>
                    <TableHead className="px-4 py-2 font-medium text-left text-text-gray-90/80">
                      Ring For
                    </TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody className="divide-y divide-gray-200 bg-white w-full font-normal">
                  {watchMembers.map((data: any, index: any) => {
                    const fullName = data?.last_name
                      ? `${data?.first_name} ${data?.last_name}`
                      : data?.label;

                    return (
                      <TableRow key={`${data?.user_uuid}-${index}`} className="h-8">
                        <TableCell className="px-4 py-2 border-b">
                          <div className="flex items-center gap-3">
                            <CustomAvatar
                              name={fullName}
                              showPresence
                              extension={data?.value}
                              image={data?.profile}
                            />
                            <div className="flex flex-col w-full">
                              <div className="flex justify-between items-start">
                                <div>
                                  <p className="capitalize font-medium text-sm">{fullName}</p>
                                  <p className="text-primary text-[11px]">{data?.role}</p>
                                </div>
                                <div className="flex items-center gap-1 text-gray-500 text-sm">
                                  <Icon name="Grid" className="w-4 h-4" />
                                  <span>{data?.value}</span>
                                </div>
                              </div>
                              {data?.email && (
                                <p className="text-gray-500 text-[11px] truncate">{data?.email}</p>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="px-4 py-2 border-b align-middle">
                          {renderRingTimeSelect(data, index)}
                        </TableCell>
                        {watch('settings.escalation.enabled') && (
                          <TableCell className="px-4 py-2 border-b align-middle">
                            {renderTierSelect(data, index)}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default RingStrategy;
