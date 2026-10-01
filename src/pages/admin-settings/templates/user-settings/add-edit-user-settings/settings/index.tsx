import { FC, useEffect, useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { useCompanyFeatures } from '@/hooks/rbac';
import { Switch } from '@/components/ui/switch';
import VoiceMailConfigureModal from './voicemail-dialog';
import AutomaticCallRecordingModal from './automatic-call-recording';
import DisplayNumberModal from './display-number-dialog';
import ErrorTooltip from '@/components/custom/error-tooltip';
import BussinessHoursModal from '@/components/custom/bussiness-hours-dialog';
import { Weekday, WEEKLY_ORDER, WEEKLY_SCHEDULE_MAP } from '@/pages/admin-settings/constants';
import { SettingCard, SettingRow } from '@/components/mcm/setting-card';
import { Input } from '@/components/ui/input';
import RegionalModal from '@/components/common-settings/regional-dialog';
import { describeRecording } from '@/lib/recording-description';
import {
  readPath,
  readRuleFlags,
  ruleNodePath,
  writeRuleFlags,
  type RuleFlags,
} from '@/lib/company-rule-flags';
import { fieldForNodePath, readPolicyInstruction } from '@/lib/policy-instruction';

interface DaySchedule {
  open: boolean;
}

type WeeklySchedule = Partial<Record<Weekday, DaySchedule>>;

const getWeeklyScheduleName = (obj: WeeklySchedule = {}): string =>
  WEEKLY_ORDER.filter((day) => obj[day]?.open)
    .map((day) => WEEKLY_SCHEDULE_MAP[day])
    .join(', ');

/* `footer` renders inside this screen's own scrolling box, which is
   the only place content can sit and still scroll with the settings. Anything
   passed as a sibling of this component lands outside that box and stays put
   while the settings move under it. Optional, and unused by the other screens
   that render this. */
/* `hideName` is set by the Company > Phone rules screen, which reuses this form
   to edit the one company-wide record. That record has no user-facing name, so
   the field is just a control that does nothing and can block Save if cleared.
   The template editor leaves it unset and the field shows as before. */
const SettingPermission: FC<any> = ({ data, intro, footer, containerClass, hideName }) => {
  const { features } = useCompanyFeatures();
  const [bussinessHourError, setBussinessHourEror] = useState<string | null>('');
  const [initialRegionalSettings, setInitialRegionalSettings] = useState<any>(null);

  const [modalState, setModalState] = useState({
    regionalModal: false,
    voicemailModal: false,
    bussinessHoursModal: false,
    automaticRecordingModal: false,
    displayNumberModal: false,
  });

  const {
    watch,
    register,
    setValue,
    formState: { errors },
  } = useFormContext();
  const {
    operational_hours = {},
    recording = {},
    display_number = {},
    // voicemail_pin = {},
  } = watch('settings');

  const openModal = (key: keyof typeof modalState) => {
    setModalState((prev) => ({ ...prev, [key]: true }));
  };

  const closeModal = (key: keyof typeof modalState) => {
    setModalState((prev) => ({ ...prev, [key]: false }));
  };

  useEffect(() => {
    if (modalState?.regionalModal) {
      const currentValues = JSON.parse(
        JSON.stringify(watch('settings.operational_hours.regional')),
      );
      setInitialRegionalSettings(currentValues);
    }
  }, [modalState?.regionalModal]);

  /* Two switches per company rule, one for each thing a rule can say about a
     person: whether they GET the company value, and whether they may CHANGE it.

     There used to be one switch here, "Let people change this themselves", writing
     the single `override` flag — which was also, elsewhere, the instruction to copy
     the company value onto people. One switch could not say "everyone gets this
     and nobody may change it", the thing an admin most often means. The two
     halves are stored as `apply` and `locked` beside the old flag, through
     `writeRuleFlags`, which also keeps `override` filled in for the readers that
     still only understand that one. `node` is the rule's node in the settings
     object ('recording', 'operational_hours.regional'); the flags sit on it. */
  const RuleRows = ({ node, what }: { node: string; what: string }) => {
    const settings = watch('settings');
    const flags = readRuleFlags(settings, node);

    const write = (change: Partial<RuleFlags>) => {
      const next = writeRuleFlags(settings, node, {
        apply: flags.apply,
        locked: flags.locked,
        ...change,
      });
      const nodePath = ruleNodePath(node);
      /* Only the one node is set, not the whole settings object: the other cards'
         values are left exactly as the form holds them. */
      setValue(`settings.${nodePath}`, readPath(next, nodePath), { shouldDirty: true });
    };

    return (
      <>
        <SettingRow
          label="Give this to everyone"
          description={`On, the company ${what} is copied onto everyone. Off, people keep what they have.`}
          control={
            <Switch
              checked={flags.apply}
              onCheckedChange={(checked: boolean) => write({ apply: checked })}
            />
          }
        />
        <SettingRow
          label="Lock it"
          description={`On, nobody can change the ${what} on their own phone. Off, a person may change it.`}
          control={
            <Switch
              checked={flags.locked}
              onCheckedChange={(checked: boolean) => write({ locked: checked })}
            />
          }
        />
        <RuleConsequence node={node} />
      </>
    );
  };

  /* WHAT THE PAIR OF SWITCHES ACTUALLY INSTRUCTS, said before Save.
   *
   * A LOCK DOES NOT ASSERT A VALUE. It freezes whatever is in force. "Lock it"
   * on with "Give this to everyone" off is the combination an admin reaches for
   * when they mean "this is not optional" — and it copies the company value
   * onto nobody. On 181, 4,162 of 4,166 people have automatic recording off, so
   * that pair leaves every one of them unrecorded AND unable to switch it on,
   * while the admin believes they have turned recording on for the company.
   *
   * The sentence is read from the same form state the switches write, so it
   * updates as they are moved rather than after the record is saved. The
   * decision itself is in `src/lib/policy-instruction.ts` with its own tests;
   * nothing here knows any field's shape. */
  const RuleConsequence = ({ node }: { node: string }) => {
    const settings = watch('settings');
    const field = fieldForNodePath(node);
    if (!field) return null;

    const instruction = readPolicyInstruction(settings, field);

    if (instruction.warning) {
      return (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {instruction.warning}
        </p>
      );
    }

    /* No warning still gets a sentence — an admin who only ever sees text when
       something is wrong learns to read the text as an error rather than as the
       answer to "what did I just choose". */
    return <p className="px-1 text-xs text-gray-500">{instruction.consequence}</p>;
  };

  return (
    <>
      <div
        className={
          /* The default is a box of its own fixed height that scrolls inside
             itself. A caller whose page already scrolls passes its own layout
             instead, so the settings scroll with that page rather than in a
             second scrollbar within it. The identifying class stays either way,
             because this screen's other styles are keyed to it. */
          containerClass ??
          'user-settings-template-settings flex h-[calc(100vh_-_15rem)] flex-col gap-4 overflow-auto'
        }
      >
        {intro}
        {!hideName && (
          <div className="user-settings-template-settings-name-wrap mt-2 w-full max-w-sm">
            <Input
              label="Name"
              {...register('name')}
              error={errors?.name?.message}
              placeholder="Enter template name"
            />
          </div>
        )}

        <SettingCard
          title="Where this company works"
          status="active"
          note="The time zone here is what opening hours are judged against on every incoming call."
          description="The country and clock everything else is measured against - opening hours, holidays, and the times shown in reports."
          aside={
            <Button type="button" variant="outline" className="cs-btn-soft" onClick={() => openModal('regionalModal')}>
              Change
            </Button>
          }
        >
          <SettingRow
            label="Country and time zone"
            description={
              operational_hours?.regional?.country?.value &&
              operational_hours?.regional?.timezone?.value
                ? `${operational_hours?.regional?.timezone?.value}, ${operational_hours?.regional?.country?.value}`
                : 'Not set yet. Nothing that depends on the clock will behave predictably until it is.'
            }
            control={
              (errors.settings as any)?.operational_hours?.regional ? (
                <ErrorTooltip text="Regional settings is required" />
              ) : null
            }
          />
          <RuleRows node="operational_hours.regional" what="country and time zone" />
        </SettingCard>

        <SettingCard
          title="When you are open"
          status="active"
          note="Live on the switch. Outside these hours a call goes to the closed-hours destination set on the number it dialled; a number that rings a person and has no destination goes to that person's voicemail. A number, a menu or a queue can also keep its own hours, and closes on its own even while the company is open. Checked against the running switch on 3 Sep 2026."
          description="Calls outside these hours are handled differently - that is what the closed-hours action on your numbers and queues points at."
          aside={
            <Button
              type="button"
              variant="outline"
              className="cs-btn-soft"
              onClick={() => openModal('bussinessHoursModal')}
            >
              Change
            </Button>
          }
        >
          <SettingRow
            label="Opening hours"
            description={
              bussinessHourError
                ? bussinessHourError
                : operational_hours?.type == '24_hours'
                  ? 'Open 24 hours, every day. Nothing is ever treated as out of hours.'
                  : getWeeklyScheduleName(operational_hours?.value) || 'Set per weekday.'
            }
          />
          <RuleRows node="operational_hours" what="opening hours" />
        </SettingCard>

        <SettingCard
          title="Call recording"
          status="active"
          note="Live on the switch. Calls to a person, a menu, a queue or a forwarded outside number are recorded in whichever direction you choose, the caller hears the recording notice before the call connects (and the person called hears it on an outbound call), and each recording appears against its call in your call logs. Checked against the running switch on 3 Sep 2026."
          description="Whether calls are recorded automatically, or only when somebody chooses to start recording."
          aside={
            <Button
              type="button"
              variant="outline"
              className="cs-btn-soft"
              onClick={() => openModal('automaticRecordingModal')}
            >
              Change
            </Button>
          }
        >
          <SettingRow
            label="What gets recorded"
            description={describeRecording({
              automaticEnabled: recording?.automatic?.enabled,
              onDemandEnabled: recording?.on_demand?.enabled,
              direction: recording?.automatic?.value,
            })}
          />
          <RuleRows node="recording" what="recording setting" />
        </SettingCard>

        {features?.plan_features?.advance_call_management?.access?.TRANSCRIPTION && (
          <>
            <SettingCard
              title="Transcription"
              status="active"
              note="Live. When a recorded call ends, its recording is written out as text with who said what, and a Transcript opens on that call under Call logs and Phone. Applies to calls this rule reaches: everyone when it is given to everyone, otherwise each person's own setting."
              description="Writing calls out as text so they can be read and searched rather than listened to."
            >
              <SettingRow
                label="Write calls out as text"
                description="Applies to recorded calls. Turning this off also turns off call monitoring below, which depends on it."
                control={
                  <Switch
                    checked={watch('settings.transcription.enabled')}
                    onCheckedChange={(checked) => {
                      setValue('settings.transcription.enabled', checked);
                      if (!checked) {
                        setValue('settings.ai_call_monitoring.enabled', false);
                      }
                    }}
                  />
                }
              />
              <RuleRows node="transcription" what="transcription setting" />
            </SettingCard>

            <SettingCard
              title="Call monitoring"
              status="active"
              note="Live. Every transcribed call is read through once: a recap (summary, follow-ups, topics) is stored on the call and its sentiment is marked positive, neutral or negative, so a supervisor can find the calls worth a listen from the call log."
              description="Reading the transcripts to flag calls worth a supervisor's attention."
            >
              <SettingRow
                label="Look through transcripts automatically"
                description="Needs transcription switched on above, since there is nothing to read without it."
                control={
                  <Switch
                    checked={watch('settings.ai_call_monitoring.enabled')}
                    disabled={!watch('settings.transcription.enabled')}
                    onCheckedChange={(checked) =>
                      setValue('settings.ai_call_monitoring.enabled', checked)
                    }
                  />
                }
              />
              <RuleRows node="ai_call_monitoring" what="call monitoring setting" />
            </SettingCard>
          </>
        )}

        <SettingCard
          title="The number people see"
          status="active"
          note="Live on the switch. On every outgoing call the number shown is taken from this rule: a replacement must be one of your own numbers, a prefix or suffix is added to the person's number, and a strip removes leading digits. A location with its own caller ID rule still wins for its people."
          description="What shows on the other person's phone when somebody here calls out."
          aside={
            <Button type="button" variant="outline" className="cs-btn-soft" onClick={() => openModal('displayNumberModal')}>
              Change
            </Button>
          }
        >
          <SettingRow
            label="Outgoing caller ID"
            description={
              display_number?.masking?.type?.value === 'N'
                ? 'Not set. Calls go out showing whatever the line itself is set to.'
                : `${display_number?.masking?.type?.label} - ${display_number?.masking?.value}`
            }
            control={
              (errors?.settings as any)?.display_number?.masking?.value?.message ? (
                <ErrorTooltip
                  text={(errors?.settings as any)?.display_number?.masking?.value?.message}
                />
              ) : null
            }
          />
          <RuleRows node="display_number" what="caller ID" />
        </SettingCard>

        {footer}
      </div>

      {modalState?.regionalModal && (
        <RegionalModal
          modalState={modalState?.regionalModal}
          setModalState={() => closeModal('regionalModal')}
          initialRegionalSettings={initialRegionalSettings}
          data={data}
        />
      )}
      {modalState?.voicemailModal && (
        <VoiceMailConfigureModal
          modalState={modalState?.voicemailModal}
          setModalState={() => closeModal('voicemailModal')}
        />
      )}
      {modalState?.bussinessHoursModal && (
        <BussinessHoursModal
          modalState={modalState?.bussinessHoursModal}
          setModalState={() => closeModal('bussinessHoursModal')}
          setError={(value) => setBussinessHourEror(value)}
        />
      )}
      {modalState?.automaticRecordingModal && (
        <AutomaticCallRecordingModal
          modalState={modalState?.automaticRecordingModal}
          setModalState={() => closeModal('automaticRecordingModal')}
        />
      )}
      {modalState?.displayNumberModal && (
        <DisplayNumberModal
          modalState={modalState?.displayNumberModal}
          setModalState={() => closeModal('displayNumberModal')}
        />
      )}
    </>
  );
};

export default SettingPermission;
