import { FC, ReactNode, useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { ISELECTVALUE } from '@/interfaces/api-interfaces';
import { Button } from '@/components/ui/button';
import RoleModal from './role-dialog';
import RegionalModal from './regional-dialog';
import { POLICY_FIELDS, useCompanyPolicy, type PolicyField } from '@/lib/company-policy';
import { COMPANY_LOCK_WORDING } from '@/lib/settings-lock';
import VoiceMailConfigureModal from './voicemail-dialog';
import AutomaticCallRecordingModal from './automatic-call-recording';
import DisplayNumberModal from './display-number-dialog';
import ErrorTooltip from '@/components/custom/error-tooltip';
import BussinessHoursModal from '@/components/custom/bussiness-hours-dialog';
import { useCompanyFeatures } from '@/hooks/rbac';
import HolidaysTable from '@/components/custom/holdiays-table';
import { Weekday, WEEKLY_ORDER, WEEKLY_SCHEDULE_MAP } from '@/pages/admin-settings/constants';
import CampaignBussinessHoursModal from '../custom/campaign-bussiness-hours';
import moment from 'moment';
import { Switch } from '../ui/switch';
import CustomSelect from '@/components/custom/custom-select';
import { SettingCard, SettingRow } from '@/components/mcm/setting-card';
import { useQuery } from '@tanstack/react-query';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  type CompanyDefaultTemplate,
} from '@/lib/company-defaults';
import {
  buildPersonInternationalRule,
  describePersonRule,
  readCompanyInternationalRule,
  readPersonInternationalRule,
  type PersonInternationalRule,
} from '@/lib/international-calling';
import { describePersonClock, personClock } from '@/lib/location-clock';
import { AccountGroup, AccountSettingRow } from './account-rows';

/* Whether one person may phone other countries.
 *
 * Three answers, not a switch, because "follow the company" is a real and
 * common answer and is not the same as "yes". A two-state switch would force
 * every person ever opened in this form to be given a personal permission they
 * never asked for, and those would then stop tracking the company's own answer
 * the day it changed.
 *
 * Stored under `settings.international_calling` on the person's own record. The
 * decision it feeds, and the reason the company list is always the ceiling,
 * live in src/lib/international-calling.ts.
 */
type InternationalChoice = 'inherit' | 'allow' | 'block';

const INTERNATIONAL_OPTIONS: { label: string; value: InternationalChoice }[] = [
  { label: 'Follow the company setting', value: 'inherit' },
  { label: 'Allowed to call other countries', value: 'allow' },
  { label: 'Not allowed to call other countries', value: 'block' },
];

/** What the Display Number row says, when every part of it is really there. */
const maskingSummary = (masking: any): string => {
  const type = String(masking?.type?.label ?? '').trim();
  const value = String(masking?.value ?? '').trim();
  if (masking?.type?.value === 'N' || !type || !value) return 'Display number is not configured';
  return `Masking is ${type.toLowerCase()} with ${value}`;
};

const toInternationalChoice = (allowed: boolean | null): InternationalChoice =>
  allowed === true ? 'allow' : allowed === false ? 'block' : 'inherit';

const fromInternationalChoice = (
  choice: InternationalChoice,
  countries: string[],
): PersonInternationalRule => ({
  allowed: choice === 'allow' ? true : choice === 'block' ? false : null,
  /* Any narrower per-country list already on the record is carried through
     rather than being wiped by a screen that does not show it. */
  countries: choice === 'allow' ? countries : [],
});

/* The switch does not read this yet, and saying otherwise would be telling an
   admin a fraud control is protecting them when it is not. */
/* The call switch has read this answer on every outbound call since the
   toll-fraud release (fs-xml-api dialplan_service.py, international_refusal):
   "Not allowed" ends the call before it rings. This card said "not active yet"
   after that went live, and on 3 Nov 2026 an agent set to "Not allowed" had
   every call of an Indian lead list refused by the switch (caller ID +1). */
const INTERNATIONAL_ACTIVE_NOTE =
  "Enforced by the phone system itself. A person set to \"Not allowed\" cannot ring a number in another country than the number they call from (campaign calls included): the call ends before it rings.";

interface DaySchedule {
  open: boolean;
}

type WeeklySchedule = Partial<Record<Weekday, DaySchedule>>;

export const getWeeklyScheduleName = (obj: WeeklySchedule = {}): string =>
  WEEKLY_ORDER.filter((day) => obj[day]?.open)
    .map((day) => WEEKLY_SCHEDULE_MAP[day])
    .join(', ');

/* The banner at the top of the page says a company rule is in force; this says which
   control it is on. Without it a greyed-out button is indistinguishable from a broken
   one, and the person has no way to tell which of the two they are looking at. */
/* `wording` names the tier that actually locked it — company or office. They are
   changed by different administrators, so one shared sentence sends half the
   people who read it to the wrong person. Falls back to the company wording so
   an older caller that passes no wording behaves exactly as it did. */
const CompanyLockNote: FC<{ show: boolean; wording?: string }> = ({ show, wording }) =>
  show ? (
    <p className="text-xs text-gray-500">{wording || COMPANY_LOCK_WORDING}</p>
  ) : null;

/* WHICH VALUE IS ACTUALLY RUNNING, said at a locked control.
 *
 * A lock does not assert a value — it freezes whatever is in force. When a
 * company or office locks a setting WITHOUT also applying one, the person's own
 * saved choice is what is still running, and "Set by your company, so you cannot
 * change it here" invites them to assume it was replaced. On 181 that is the
 * difference between believing recording is on and 4,162 people having it off.
 *
 * Shown only when the person's own value is the one in force, because that is
 * the only case the short sentence above gets wrong. The wording comes from
 * `effective-policy.ts`; nothing here resolves anything. */
const FrozenOwnValueNote: FC<{ show: boolean; note?: string }> = ({ show, note }) =>
  show && note ? <p className="text-xs text-amber-700">{note}</p> : null;

const CommonSettingPermission: FC<any> = ({
  data,
  isEditable = true,
  isShowRole = false,
  isShowVoicemail = false,
  IS_ADMIN,
  customClass = 'md:h-[calc(100vh_-_15rem)]',
  isCampaignHours = false,
  isBussinessHours = true,
  origin,
  isAdminAccount = false,
  selectedUserExt = null,
  /* C13: the screen has its own Open/Closed routing panel, so the hours dialog
     must not ask for a closed-hours destination as well. Off by default. */
  closedHoursOwnedElsewhere = false,
  /* Off everywhere by default. This editor is also used for a number, a
     department, a phone menu and a queue, and "may this person call abroad"
     is a question only a person can answer. */
  isShowInternationalCalling = false,
  /* 'cards': each row is its own bordered, shadowed box - the original look,
     kept as the default so the five other screens this editor is shared with
     (numbers, IVR menus, call queues, departments, admin's own People editor)
     are untouched. 'panel': one bordered group with a divider between rows,
     the same `.mcm-setcard`/`.mcm-setrow` pattern `SettingCard` already
     renders further down this file - opted into for now only by the
     Preferences page, which asked for it.
     'account': the My Account redesign of 3 Oct 2026 - the same settings as
     grouped Calls / AI / Regional lists with a status dot, a value chip and a
     chevron that opens the same dialog. Drawn only for the person's own
     Preferences page (origin 'general_settings'); it shows the rows that page
     shows and leaves out the admin-only ones (role, voicemail users, calling
     abroad, campaign hours). Every other variant renders exactly as before. */
  variant = 'cards',
  /* 'account' only: the Voicemail PIN row, which the page owns because it has
     its own immediate save. Drawn as the last row of the Calls group. */
  accountCallsExtra = null,
  /* 'account' only: a pill beside the AI heading, e.g. "not applied yet". */
  accountAiTag = null,
}: {
  variant?: 'cards' | 'panel' | 'account';
  accountCallsExtra?: ReactNode;
  accountAiTag?: ReactNode;
  [key: string]: any;
}) => {
  const isPanelVariant = variant === 'panel';
  const isAccountVariant = variant === 'account';
  const rowClass = isPanelVariant
    ? 'mcm-setrow'
    : 'flex bg-white justify-between gap-3.5 w-full border border-gray-100 shadow-[1px_1px_2px_rgba(0,0,0,0.05)] p-4 rounded-xl';
  const rowClassStack = isPanelVariant
    ? /* Not `.mcm-setrow-stack` - that class (from SettingRow) means "always
         column, this row carries a full-width child," which is a different
         case from this one. This row just wants the control below the text
         on a narrow screen and beside it once there is room, same as the
         "cards" variant already did with these exact two Tailwind classes -
         only the divider/border/padding differ between the two variants. */
      'mcm-setrow flex-col sm:flex-row'
    : 'flex flex-col sm:flex-row bg-white justify-between gap-3.5 w-full border border-gray-100 shadow-[1px_1px_2px_rgba(0,0,0,0.05)] p-4 rounded-xl';
  /* Company rules govern a person editing their own phone, and nothing else. The
     other screens using this editor are an admin configuring a number, department,
     IVR or queue, where a lock meant for staff would make no sense. */
  const isOwnSettingsPage = origin === 'general_settings';

  /* This editor is shared by a person, a number, a department, a menu and a
     queue, and three of its controls reach nothing on a queue: automatic
     transcription, AI call monitoring and the display number. They were shown
     with a "coming soon" flag; a queue now simply does not offer them, because
     a switch that cannot do anything is worse than no switch at all. They are
     untouched for every other owner of this editor. */
  const hideOnQueue = origin === 'queue';
  const companyPolicy = useCompanyPolicy({ enabled: isOwnSettingsPage });

  /* `isEditable` stays in charge everywhere the company rule does not reach —
     including a tenant that has never saved one, so nothing changes for them. */
  const canEditField = (field: PolicyField): boolean => {
    if (!isOwnSettingsPage || !companyPolicy.isActive) return isEditable;
    return companyPolicy.allows(field);
  };

  /* Greyed out *because of the company rule*, which is the only case worth explaining
     at the control. A screen that renders this editor read-only for its own reasons
     says so in its own words, and should not borrow this wording. */
  const isCompanyLocked = (field: PolicyField): boolean =>
    isOwnSettingsPage && companyPolicy.isActive && !canEditField(field);

  /* Which tiers have actually locked something on THIS screen, so the banner can
     name the right menu. A lock on a field this screen does not draw must not
     change the wording of a banner about the fields it does. */
  const lockedTiers: string[] = Array.from(
    new Set(
      (Object.keys(POLICY_FIELDS) as PolicyField[])
        .map((field) => (isCompanyLocked(field) ? companyPolicy.lockedBy(field) : null))
        .filter((tier): tier is 'company' | 'office' => tier !== null),
    ),
  );

  /* Only the settings this screen actually shows count, so the notice does not
     appear because of a locked field that lives on a different page. */
  /* `transcription` and `ai_call_monitoring` are stored as {enabled, override}
     but were plain booleans in older records, so both shapes are in the data.
     Read as-is, an object is always truthy — which is why a setting saved as
     {"enabled": false} displayed as switched on, and why turning one on appeared
     to turn the other on too: it had been showing on all along. */
  const readToggle = (path: string): boolean => {
    const value = watch(path);
    return typeof value === 'object' && value !== null ? !!value.enabled : !!value;
  };

  /* Writes back in whatever shape the value already had, so flipping a switch on
     a record that carries an override flag does not flatten it to a bare boolean
     and drop the company's rule with it. */
  const writeToggle = (path: string, checked: boolean): void => {
    const current = watch(path);
    setValue(
      path,
      typeof current === 'object' && current !== null ? { ...current, enabled: checked } : checked,
    );
  };

  const shownPolicyFields: PolicyField[] = [
    'regional',
    'recording',
    'transcription',
    'ai_call_monitoring',
    'display_number',
    ...(isShowVoicemail ? (['voicemail'] as PolicyField[]) : []),
    /* Business hours is a governed field like the rest; it was simply missing here,
       so a company that locked it got no notice and no greyed-out control. */
    ...(isBussinessHours ? (['business_hours'] as PolicyField[]) : []),
  ];
  const hasCompanyLockedFields = shownPolicyFields.some((field) => !canEditField(field));

  const isUpdatingAdmin =
    ['ADMIN'].includes(data?.role_data?.name) || ['ADMIN'].includes(data?.role);
  const [bussinessHourError, setBussinessHourEror] = useState<string | null>('');
  const [initialRegionalSettings, setInitialRegionalSettings] = useState<any>(null);

  const [modalState, setModalState] = useState({
    roleModal: false,
    regionalModal: false,
    voicemailModal: false,
    bussinessHoursModal: false,
    automaticRecordingModal: false,
    displayNumberModal: false,
  });

  const { features } = useCompanyFeatures();

  /* The company's own answer, so this person's row can say what "follow the
     company" actually means for them rather than making them go and look. Only
     fetched on the screens that show the control. */
  const { data: companyDefaultTemplate = null, isPending: loadingCompanyRule } =
    useQuery<CompanyDefaultTemplate | null>({
      queryKey: COMPANY_DEFAULTS_QUERY_KEY,
      queryFn: fetchCompanyDefaults,
      enabled: isShowInternationalCalling,
    });

  const {
    watch,
    setValue,
    formState: { errors },
  } = useFormContext();

  /* Which clock this person's working hours are judged on. Read from the form's
     own `settings`, so it answers for what is on screen rather than for what was
     last saved. No location is passed: this screen does not hold one, and the
     question that matters — is a clock saved on this person at all — does not
     need it. See `src/lib/location-clock.ts`. */
  const personalClock = personClock({ settings: watch('settings') });
  const {
    operational_hours = {},
    recording = {},
    display_number = {},
    voicemail_pin = {},
  } = watch('settings');

  /* Read through the shared module, never by hand: a half-written value must
     read as "follow the company" here for exactly the same reason it must on
     the call switch. */
  const internationalRule = readPersonInternationalRule(watch('settings'));
  const companyInternationalRule = readCompanyInternationalRule(companyDefaultTemplate?.settings);
  const internationalChoice = toInternationalChoice(internationalRule.allowed);

  const setInternationalChoice = (choice: InternationalChoice) =>
    setValue(
      'settings.international_calling',
      /* undefined for "follow the company". The save endpoint replaces the whole
         user record and drops undefined keys, so this removes the block rather
         than leaving a hollow one behind that a later reader could misread. */
      buildPersonInternationalRule(fromInternationalChoice(choice, internationalRule.countries)),
    );

  const startDate = watch('startDate') ? moment(watch('startDate')) : null;
  const endDate = watch('endDate') ? moment(watch('endDate')) : null;

  const openModal = (key: keyof typeof modalState) => {
    setModalState((prev) => ({ ...prev, [key]: true }));
  };

  const closeModal = (key: keyof typeof modalState) => {
    setModalState((prev) => ({ ...prev, [key]: false }));
  };

  const getCampampaignDays = () => {
    const days = operational_hours?.value || {};
    return Object.keys(days)
      .filter((day) => isDayWithinRange(day))
      .map((day) => WEEKLY_SCHEDULE_MAP[day as Weekday])
      .join(', ');
  };

  const isDayWithinRange = (day: string) => {
    if (!startDate || !endDate) return true; // if no range, don’t block

    const dayIndex = moment().day(day).day(); // mon=1 ... sun=0

    const checkDay = (current: moment.Moment): boolean =>
      current.isAfter(endDate, 'day')
        ? false
        : current.day() === dayIndex || checkDay(current.clone().add(1, 'day'));

    return checkDay(startDate.clone());
  };

  /* Each governed row's two lock notes, built once and drawn by whichever
     layout is on screen - the classic rows or the 'account' rows - so both say
     exactly the same thing. A fragment adds nothing to the page: the classic
     rows render the same markup they did when these sat inline. */
  const regionalLockNotes = (
    <>
      <CompanyLockNote show={isCompanyLocked('regional')} wording={companyPolicy.lockWording('regional')} />
      <FrozenOwnValueNote
        show={isCompanyLocked('regional') && companyPolicy.freezesOwnValue('regional')}
        note={companyPolicy.lockNote('regional')}
      />
    </>
  );
  const businessHoursLockNotes = (
    <>
      <CompanyLockNote show={isCompanyLocked('business_hours')} wording={companyPolicy.lockWording('business_hours')} />
      <FrozenOwnValueNote
        show={isCompanyLocked('business_hours') && companyPolicy.freezesOwnValue('business_hours')}
        note={companyPolicy.lockNote('business_hours')}
      />
    </>
  );
  const recordingLockNotes = (
    <>
      <CompanyLockNote show={isCompanyLocked('recording')} wording={companyPolicy.lockWording('recording')} />
      <FrozenOwnValueNote
        show={isCompanyLocked('recording') && companyPolicy.freezesOwnValue('recording')}
        note={companyPolicy.lockNote('recording')}
      />
    </>
  );
  const transcriptionLockNotes = (
    <>
      <CompanyLockNote show={isCompanyLocked('transcription')} wording={companyPolicy.lockWording('transcription')} />
      <FrozenOwnValueNote
        show={isCompanyLocked('transcription') && companyPolicy.freezesOwnValue('transcription')}
        note={companyPolicy.lockNote('transcription')}
      />
    </>
  );
  const aiMonitoringLockNotes = (
    <>
      <CompanyLockNote show={isCompanyLocked('ai_call_monitoring')} wording={companyPolicy.lockWording('ai_call_monitoring')} />
      <FrozenOwnValueNote
        show={isCompanyLocked('ai_call_monitoring') && companyPolicy.freezesOwnValue('ai_call_monitoring')}
        note={companyPolicy.lockNote('ai_call_monitoring')}
      />
    </>
  );
  const displayNumberLockNotes = (
    <>
      <CompanyLockNote show={isCompanyLocked('display_number')} wording={companyPolicy.lockWording('display_number')} />
      <FrozenOwnValueNote
        show={isCompanyLocked('display_number') && companyPolicy.freezesOwnValue('display_number')}
        note={companyPolicy.lockNote('display_number')}
      />
    </>
  );

  /* What the lock banner says - which tier locked something here and under
     which menu it is changed. One sentence for both layouts. */
  const lockBannerText = (
    <>
      {/* A lock can come from the company OR from this person's office, and the
          two are changed by different administrators under different menus.
          The banner names whichever is actually in force here; each greyed-out
          control repeats it beside itself. */}
      {lockedTiers.includes('office') && !lockedTiers.includes('company') ? (
        <>
          Some settings below are greyed out because they are set for everyone in your office.
          An administrator can change them under{' '}
          <strong>Company → Locations → Policies</strong>.
        </>
      ) : lockedTiers.includes('office') ? (
        <>
          Some settings below are greyed out because they are set for everyone by your company
          or your office. An administrator can change them under{' '}
          <strong>Company → Company Rules</strong> or{' '}
          <strong>Company → Locations → Policies</strong>.
        </>
      ) : (
        <>
          Some settings below are greyed out because they are set for everyone by your company.
          An administrator can change them under <strong>Company → Company Rules</strong>.
        </>
      )}
    </>
  );

  /* The setting dialogs. Shared by every layout: the 'account' rows open the
     very same dialogs the classic rows do, and nothing saves until the page's
     own Save. */
  const dialogs = (
    <>
      {modalState?.roleModal && (
        <RoleModal
          modalState={modalState?.roleModal}
          setModalState={() => closeModal('roleModal')}
          data={data}
        />
      )}
      <RegionalModal
        modalState={modalState?.regionalModal}
        setModalState={(val) => {
          if (val) {
            openModal('regionalModal');
          } else {
            closeModal('regionalModal');
          }
        }}
        initialRegionalSettings={initialRegionalSettings}
        data={data}
      />
      {modalState?.voicemailModal && (
        <VoiceMailConfigureModal
          modalState={modalState?.voicemailModal}
          setModalState={() => closeModal('voicemailModal')}
          data={data}
        />
      )}
      {modalState?.bussinessHoursModal && !isCampaignHours && (
        <BussinessHoursModal
          modalState={modalState?.bussinessHoursModal}
          setModalState={() => closeModal('bussinessHoursModal')}
          setError={(value) => setBussinessHourEror(value)}
          data={data}
          selectedUserExt={selectedUserExt}
          closedHoursOwnedElsewhere={closedHoursOwnedElsewhere}
          /* A person's after-hours action is run by the switch's person rules,
             which do not play announcements or ring groups. */
          closedHourUnsupportedTypes={
            origin === 'user_extension' ? ['DEPARTMENT', 'MESSAGE'] : null
          }
        />
      )}
      {modalState?.bussinessHoursModal && isCampaignHours && (
        <CampaignBussinessHoursModal
          modalState={modalState?.bussinessHoursModal}
          setModalState={() => closeModal('bussinessHoursModal')}
          setError={(value) => setBussinessHourEror(value)}
          data={data}
        />
      )}
      {modalState?.automaticRecordingModal && (
        <AutomaticCallRecordingModal
          modalState={modalState?.automaticRecordingModal}
          setModalState={() => closeModal('automaticRecordingModal')}
          data={data}
          origin={origin}
        />
      )}
      {modalState?.displayNumberModal && (
        <DisplayNumberModal
          modalState={modalState?.displayNumberModal}
          setModalState={() => closeModal('displayNumberModal')}
          data={data}
        />
      )}
    </>
  );

  /* ---------------- 'account' layout (My Account → Preferences) ----------------
     The same settings, the same handlers, the same locks and the same dialogs as
     the classic rows below; only the presentation differs. Each row opens its
     dialog exactly the way its classic "Select" button does, and does nothing
     when the setting is locked. */
  if (isAccountVariant) {
    const openIfEditable = (field: PolicyField, modal: keyof typeof modalState) => {
      if (!canEditField(field)) return;
      openModal(modal);
    };
    const openRegionalDialog = () => {
      if (!canEditField('regional')) return;
      const currentValues = JSON.parse(JSON.stringify(watch('settings.operational_hours.regional')));
      setInitialRegionalSettings(currentValues);
      openModal('regionalModal');
    };

    const regional = operational_hours?.regional;
    const regionalSet = !!(regional?.country?.value && regional?.timezone?.value);
    const phoneCode = /\(([^)]+)\)\s*$/.exec(String(regional?.country_code?.label ?? ''))?.[1];
    const regionalChip = regionalSet
      ? phoneCode || String(regional?.country_code?.value ?? '') || 'Set'
      : 'Not set';

    const allDayHours = operational_hours?.type == '24_hours';
    const openDays = WEEKLY_ORDER.filter((day) => operational_hours?.value?.[day]?.open).length;
    const hoursSet = allDayHours || openDays > 0;
    const hoursChip = allDayHours
      ? '24 / 7'
      : openDays > 0
        ? `${openDays} ${openDays === 1 ? 'day' : 'days'}`
        : 'Not set';
    const hoursSummary = bussinessHourError
      ? bussinessHourError
      : allDayHours
        ? '24 Hours, all times'
        : getWeeklyScheduleName(operational_hours?.value);

    const recordsAutomatically = !!recording?.automatic?.enabled;
    const recordsOnDemand = !!recording?.on_demand?.enabled;
    const recordingChip =
      recordsAutomatically && recordsOnDemand
        ? 'Automatic + on demand'
        : recordsAutomatically
          ? 'Automatic'
          : recordsOnDemand
            ? 'On demand'
            : 'Off';

    const displaySummary = maskingSummary(display_number?.masking);
    const displaySet = displaySummary !== 'Display number is not configured';
    const displayChip = displaySet ? String(display_number?.masking?.type?.label ?? '').trim() : 'Not set';

    const transcriptionOn = readToggle('settings.transcription');
    const aiMonitoringOn = readToggle('settings.ai_call_monitoring');

    const showRecording =
      features?.plan_features?.advance_call_management?.access?.RECORDING && !isCampaignHours;
    const showAi =
      features?.plan_features?.advance_call_management?.access?.TRANSCRIPTION && !hideOnQueue;

    return (
      <>
        <div className="acct-prefs">
          {isOwnSettingsPage && companyPolicy.isActive && hasCompanyLockedFields && (
            <div className="acct-note warn" role="note">
              <p>{lockBannerText}</p>
            </div>
          )}

          <AccountGroup
            title="Calls"
            description="How your calls are scheduled, recorded and shown to callers."
          >
            {isBussinessHours ? (
              <AccountSettingRow
                title="Business Hours"
                titleError={
                  (errors?.settings as any)?.operational_hours?.closed_hour_action?.value?.value ? (
                    <ErrorTooltip
                      text={
                        (errors?.settings as any)?.operational_hours?.closed_hour_action?.value?.value
                          ?.message
                      }
                    />
                  ) : null
                }
                hint="When you are available for direct calls."
                description={hoursSummary}
                notes={businessHoursLockNotes}
                dotOn={hoursSet}
                chip={hoursChip}
                chipTone={hoursSet ? 'on' : 'plain'}
                canOpen={canEditField('business_hours')}
                onOpen={() => openIfEditable('business_hours', 'bussinessHoursModal')}
              />
            ) : null}
            {showRecording ? (
              <AccountSettingRow
                title="Automatic & On Demand Call Recording"
                hint="Record calls automatically or on demand."
                description={
                  recordsAutomatically || recordsOnDemand
                    ? `${recordsAutomatically ? 'Automatic' : ''} ${recordsAutomatically && recordsOnDemand ? '&' : ''} ${recordsOnDemand ? 'On Demand' : ''} call recording is enabled.`
                    : 'Automatic & on demand call recording is disabled.'
                }
                notes={recordingLockNotes}
                dotOn={recordsAutomatically || recordsOnDemand}
                chip={recordingChip}
                chipTone={recordsAutomatically || recordsOnDemand ? 'on' : 'plain'}
                canOpen={canEditField('recording')}
                onOpen={() => openIfEditable('recording', 'automaticRecordingModal')}
              />
            ) : null}
            {!isCampaignHours && !hideOnQueue ? (
              <AccountSettingRow
                title="Display Number"
                titleError={
                  (errors?.settings as any)?.display_number?.masking?.value?.message ? (
                    <ErrorTooltip
                      text={(errors?.settings as any)?.display_number?.masking?.value?.message}
                    />
                  ) : null
                }
                hint="The number callers see when you call."
                description={displaySummary}
                notes={displayNumberLockNotes}
                dotOn={displaySet}
                chip={displayChip || 'Set'}
                chipTone={displaySet ? 'on' : 'plain'}
                canOpen={canEditField('display_number')}
                onOpen={() => openIfEditable('display_number', 'displayNumberModal')}
              />
            ) : null}
            {accountCallsExtra}
          </AccountGroup>

          {operational_hours?.holidays?.length && !isCampaignHours ? (
            <div className="acct-card acct-prefs-days">
              <div className="acct-card-h">
                <h3 className="acct-card-title">Custom Days</h3>
                {(errors?.settings as any)?.operational_hours?.holidays?.length && (
                  <ErrorTooltip text={'Please fill all fields'} />
                )}
              </div>
              <p className="acct-card-sub">
                Dates with their own hours. Add or change them in Business Hours.
              </p>
              <div className="acct-prefs-table">
                <HolidaysTable holidays={operational_hours?.holidays} />
              </div>
            </div>
          ) : null}

          {showAi ? (
            <AccountGroup
              title="AI"
              description="Smart features that work on your call audio."
              tag={accountAiTag}
            >
              <AccountSettingRow
                title="Automatic Transcription"
                hint="Turn recorded calls into text."
                description={`Automatic transcription is ${transcriptionOn ? 'enabled' : 'disabled'}.`}
                notes={transcriptionLockNotes}
                dotOn={transcriptionOn}
                chip={transcriptionOn ? 'On' : 'Off'}
                chipTone={transcriptionOn ? 'on' : 'plain'}
                control={
                  <Switch
                    aria-label="Automatic Transcription"
                    checked={readToggle('settings.transcription')}
                    disabled={!canEditField('transcription')}
                    onCheckedChange={(checked) => {
                      if (!canEditField('transcription')) return;
                      writeToggle('settings.transcription', checked);
                      /* AI monitoring reads the transcript, so it cannot stay on
                         once transcription is off. */
                      if (!checked) {
                        writeToggle('settings.ai_call_monitoring', false);
                      }
                    }}
                  />
                }
              />
              <AccountSettingRow
                title="AI Call Monitoring"
                hint="Review calls with AI."
                description="When enabled transcripts will be automatically triggered."
                notes={aiMonitoringLockNotes}
                dotOn={aiMonitoringOn}
                chip={aiMonitoringOn ? 'On' : 'Off'}
                chipTone={aiMonitoringOn ? 'on' : 'plain'}
                control={
                  <Switch
                    aria-label="AI Call Monitoring"
                    checked={readToggle('settings.ai_call_monitoring')}
                    disabled={!canEditField('ai_call_monitoring')}
                    onCheckedChange={(checked) => {
                      if (!canEditField('ai_call_monitoring')) return;
                      writeToggle('settings.ai_call_monitoring', checked);
                      /* Monitoring has nothing to read without a transcript, so
                         switching it on switches transcription on with it. */
                      if (checked) {
                        writeToggle('settings.transcription', true);
                      }
                    }}
                  />
                }
              />
            </AccountGroup>
          ) : null}

          <AccountGroup title="Regional" description="Where you work and how time is shown.">
            <AccountSettingRow
              title="Regional Settings"
              titleError={
                (errors.settings as any)?.operational_hours?.regional ? (
                  <ErrorTooltip text="Regional settings are required" />
                ) : null
              }
              hint="Country code and timezone."
              description={
                regionalSet ? `${regional?.timezone?.value}, ${regional?.country?.value}` : ''
              }
              notes={
                <>
                  {regionalLockNotes}
                  {/* Which clock your hours are judged on, when it is not the one
                      you would assume - see the classic row below. */}
                  {isOwnSettingsPage && personalClock.fallsBackToUtc && (
                    <p className="text-xs text-amber-700">
                      {describePersonClock(personalClock, 'first')}
                    </p>
                  )}
                </>
              }
              dotOn={regionalSet}
              chip={regionalChip}
              chipTone={regionalSet ? 'on' : 'plain'}
              canOpen={canEditField('regional')}
              onOpen={openRegionalDialog}
            />
          </AccountGroup>
        </div>
        {dialogs}
      </>
    );
  }

  return (
    <>
      {/* `shrink-0`: this block is a flex item on screens whose step is a
          flex column with a fixed height (the department editor is one). A flex
          item may be shrunk below its content, and `min-h-0` - which three call
          sites pass as customClass - removes the automatic minimum that would
          otherwise stop it, so the block collapsed to zero height and its rows
          were painted straight over the panel beneath it. */}
      <div className={`flex shrink-0 flex-col gap-4 ${customClass}  pr-1`}>
        {/* A greyed-out control with no reason given reads as broken. This says who
            locked it and where it is changed, so the answer is on the page rather
            than in a support ticket. Shown only when something is actually locked. */}
        {isOwnSettingsPage && companyPolicy.isActive && hasCompanyLockedFields && (
          <div className="rounded-md border border-gray-200 bg-gray-50 p-3 text-xs text-gray-700">
            {lockBannerText}
          </div>
        )}
        {/* 'panel': one bordered `.mcm-setcard` group instead of a grid of
            separately-boxed, separately-shadowed rows - the outer element
            below only carries that class in this mode, otherwise it is a
            plain unstyled wrapper and the grid layout is exactly what it
            was. Same rows either way; only the container changes. */}
        <div className={isPanelVariant ? 'mcm-setcard' : ''}>
          <div className={isPanelVariant ? 'mcm-setcard-body' : 'grid grid-cols-1 gap-3'}>
            {/* {IS_ADMIN ? ( */}
            {isShowRole && (
              <div className={rowClass}>
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-1">
                    <p
                      className={`font-semibold truncate text-md text-gray-900 ${(errors.settings as any)?.role?.value?.message ? 'text-red' : 'text-gray-900'}`}
                    >
                      Role
                    </p>
                    {(errors.settings as any)?.role?.value?.message && (
                      <ErrorTooltip text={(errors.settings as any)?.role?.value?.message} />
                    )}
                  </div>
                  <p className="text-gray-800 truncate text-sm">
                    {isUpdatingAdmin
                      ? data?.role_data?.name || data?.role
                      : watch('settings.role.label')}
                  </p>
                </div>
                {!isUpdatingAdmin && IS_ADMIN && !isAdminAccount ? (
                  <Button
                    type="button"
                    variant={'outline'}
                    className="w-16"
                    onClick={() => openModal('roleModal')}
                  >
                    Select
                  </Button>
                ) : null}
              </div>
            )}
            <div className={rowClass}>
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-1">
                  <p
                    className={`font-semibold truncate text-md ${(errors.settings as any)?.operational_hours?.regional ? 'text-red' : 'text-gray-900'}`}
                  >
                    Regional Settings
                  </p>
                  {(errors.settings as any)?.operational_hours?.regional && (
                    <ErrorTooltip text="Regional settings are required" />
                  )}
                </div>
                <p className="text-gray-800 truncate text-sm">
                  {' '}
                  {operational_hours?.regional?.country?.value &&
                  operational_hours?.regional?.timezone?.value
                    ? `${operational_hours?.regional?.timezone?.value}, ${operational_hours?.regional?.country?.value}`
                    : ''}
                  {/* : 'Regional settings are not configured.'} */}
                </p>
                {regionalLockNotes}
                {/* WHICH CLOCK YOUR HOURS ARE ACTUALLY JUDGED ON.
                  *
                  * The product says opening hours follow your location's
                  * timezone. The switch never reads `sites.timezone` — the zone
                  * reaches a call only as a copy taken onto the person when they
                  * were assigned, and a person who was never given one is judged
                  * on UTC. On 181, 20 Sep 2026, that is 15 of the 146 people who
                  * have a location.
                  *
                  * Shown only on somebody's own settings page, and only when it
                  * is not what they would assume. The location is not fetched
                  * here: this screen holds the person's own record, and
                  * `personClock` with no location still answers the question
                  * that matters — is a clock saved on you at all. */}
                {isOwnSettingsPage &&
                  personalClock.fallsBackToUtc && (
                    <p className="text-xs text-amber-700">
                      {/* This branch only ever renders on your own page. */}
                      {describePersonClock(personalClock, 'first')}
                    </p>
                  )}
              </div>
              <Button
                type="button"
                className="w-16"
                variant={'outline'}
                disabled={!canEditField('regional')}
                onClick={() => {
                  if (!canEditField('regional')) return;
                  const currentValues = JSON.parse(
                    JSON.stringify(watch('settings.operational_hours.regional')),
                  );
                  setInitialRegionalSettings(currentValues);
                  openModal('regionalModal');
                }}
              >
                Select
              </Button>
            </div>
            {isShowVoicemail && (
              <div className={rowClass}>
                <div className="flex flex-col gap-1.5">
                  <p className="font-semibold truncate text-md">Voicemail Settings</p>
                  <p className="text-gray-800 truncate text-sm">
                    {voicemail_pin?.users?.length
                      ? voicemail_pin.users
                          .map((item: ISELECTVALUE) => {
                            const label = item?.label || '';
                            return label.includes('/') ? label.split('/')[0] : label;
                          })
                          .join(', ')
                      : 'Voicemail settings are not configured.'}
                  </p>
                  <CompanyLockNote show={isCompanyLocked('voicemail')} wording={companyPolicy.lockWording('voicemail')} />
                <FrozenOwnValueNote
                  show={isCompanyLocked('voicemail') && companyPolicy.freezesOwnValue('voicemail')}
                  note={companyPolicy.lockNote('voicemail')}
                />
                </div>
                <Button
                  type="button"
                  className="w-16"
                  variant={'outline'}
                  onClick={() => {
                    if (!canEditField('voicemail')) return;
                    openModal('voicemailModal');
                  }}
                  disabled={!canEditField('voicemail')}
                >
                  Select
                </Button>
              </div>
            )}
            {isBussinessHours ? (
              <div className={rowClass}>
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-1">
                    <p className="font-semibold truncate text-md">
                      {isCampaignHours ? 'Campaign Hours' : 'Business Hours'}
                    </p>
                    {(errors?.settings as any)?.operational_hours?.closed_hour_action?.value
                      ?.value && (
                      <ErrorTooltip
                        text={
                          (errors?.settings as any)?.operational_hours?.closed_hour_action?.value
                            ?.value?.message
                        }
                      />
                    )}
                  </div>
                  {isCampaignHours ? (
                    <p className="text-primary truncate text-sm">
                      {' '}
                      {bussinessHourError
                        ? bussinessHourError
                        : getCampampaignDays() || 'No days selected'}
                    </p>
                  ) : (
                    <p className="text-primary truncate text-sm">
                      {' '}
                      {bussinessHourError
                        ? bussinessHourError
                        : operational_hours?.type == '24_hours'
                          ? '24 Hours, all times'
                          : getWeeklyScheduleName(operational_hours?.value)}
                    </p>
                  )}
                  {businessHoursLockNotes}
                </div>
                <Button
                  type="button"
                  className="w-16"
                  variant={'outline'}
                  onClick={() => {
                    if (!canEditField('business_hours')) return;
                    openModal('bussinessHoursModal');
                  }}
                  disabled={!canEditField('business_hours')}
                >
                  Select
                </Button>
              </div>
            ) : null}

            {features?.plan_features?.advance_call_management?.access?.RECORDING &&
              !isCampaignHours && (
                <div className={rowClassStack}>
                  <div className="flex flex-col gap-1.5">
                    <p className="font-semibold truncate text-md">
                      Automatic & On Demand Call Recording
                    </p>
                    <p className="text-gray-800 truncate text-sm">
                      {recording?.automatic?.enabled || recording?.on_demand?.enabled
                        ? `${recording?.automatic?.enabled ? 'Automatic' : ''} ${recording?.automatic?.enabled && recording?.on_demand?.enabled ? '&' : ''} ${recording?.on_demand?.enabled ? 'On Demand' : ''} call recording is enabled.`
                        : 'Automatic & on demand call recording is disabled.'}
                    </p>
                    {recordingLockNotes}
                  </div>
                  <Button
                    type="button"
                    className="w-16"
                    variant={'outline'}
                    onClick={() => {
                      if (!canEditField('recording')) return;
                      openModal('automaticRecordingModal');
                    }}
                    disabled={!canEditField('recording')}
                  >
                    Select
                  </Button>
                </div>
              )}
            {features?.plan_features?.advance_call_management?.access?.TRANSCRIPTION &&
              !hideOnQueue && (
                <>
                  <div className={rowClass}>
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <p className="font-semibold truncate text-md">Automatic Transcription</p>
                      </div>
                      <p className="text-gray-800 truncate text-sm">
                        Automatic transcription is{' '}
                        {readToggle('settings.transcription') ? 'enabled' : 'disabled'}.
                      </p>
                      {transcriptionLockNotes}
                    </div>
                    <Switch
                      checked={readToggle('settings.transcription')}
                      disabled={!canEditField('transcription')}
                      onCheckedChange={(checked) => {
                        if (!canEditField('transcription')) return;
                        writeToggle('settings.transcription', checked);
                        /* AI monitoring reads the transcript, so it cannot stay on
                       once transcription is off. */
                        if (!checked) {
                          writeToggle('settings.ai_call_monitoring', false);
                        }
                      }}
                    />
                  </div>
                  <div className={rowClassStack}>
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <p className="font-semibold truncate text-md">AI Call Monitoring</p>
                      </div>
                      <p className="text-gray-800 truncate text-sm">
                        When enabled transcripts will be automatically triggered.
                        {/* AI Call Monitoring is{' '}
                    {watch('settings.ai_call_monitoring') ? 'enabled' : 'disabled'}. */}
                      </p>
                      {aiMonitoringLockNotes}
                    </div>
                    <Switch
                      checked={readToggle('settings.ai_call_monitoring')}
                      disabled={!canEditField('ai_call_monitoring')}
                      onCheckedChange={(checked) => {
                        if (!canEditField('ai_call_monitoring')) return;
                        writeToggle('settings.ai_call_monitoring', checked);
                        /* Monitoring has nothing to read without a transcript, so
                       switching it on switches transcription on with it. */
                        if (checked) {
                          writeToggle('settings.transcription', true);
                        }
                      }}
                    />
                  </div>
                </>
              )}
            {!isCampaignHours && !hideOnQueue && (
              <div className={rowClass}>
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-1">
                    <p className="font-semibold truncate text-md">Display Number</p>
                    {(errors?.settings as any)?.display_number?.masking?.value?.message && (
                      <ErrorTooltip
                        text={(errors?.settings as any)?.display_number?.masking?.value?.message}
                      />
                    )}
                  </div>

                  {/* Read "Masking is with undefined" on a record with no
                      display number saved: the N test only catches the case
                      where a type was explicitly chosen and set to none. A
                      missing label or value means nothing is configured. */}
                  <p className="text-gray-800 truncate text-sm">
                    {maskingSummary(display_number?.masking)}
                  </p>
                  {displayNumberLockNotes}
                </div>
                <Button
                  type="button"
                  className="w-16"
                  variant={'outline'}
                  onClick={() => {
                    if (!canEditField('display_number')) return;
                    openModal('displayNumberModal');
                  }}
                  disabled={!canEditField('display_number')}
                >
                  Select
                </Button>
              </div>
            )}
          </div>
        </div>

        {isShowInternationalCalling ? (
          <SettingCard
            title="Calling other countries"
            description="Whether this person can phone numbers outside your own country. This is the control that decides how much a stolen password could cost you, because calls abroad are billed by the minute at rates the caller chooses."
            enforced
            enforcementNote={INTERNATIONAL_ACTIVE_NOTE}
          >
            <SettingRow
              label="International calling"
              /* While the company's own answer is still loading, "follows the
                 company setting" is said without guessing what that setting is.
                 Showing "nothing is restricted" for a moment on a company that
                 restricts everything would be a lie, briefly. */
              description={
                loadingCompanyRule && internationalRule.allowed === null
                  ? 'Follows the company setting.'
                  : describePersonRule(internationalRule, companyInternationalRule)
              }
              control={
                <div className="min-w-[240px]">
                  <CustomSelect
                    options={INTERNATIONAL_OPTIONS}
                    value={INTERNATIONAL_OPTIONS.find(
                      (option) => option.value === internationalChoice,
                    )}
                    isDisabled={!isEditable}
                    handleChange={(option: any) =>
                      setInternationalChoice((option?.value || 'inherit') as InternationalChoice)
                    }
                  />
                </div>
              }
            />
            <p className="mcm-setrow-note">
              Refusing somebody here always works. Allowing them does not reach past the company:
              they still cannot phone a country your company has not allowed, which is set under
              Company → Calling. Extensions, calls inside your own country and emergency numbers are
              never affected by this.
            </p>
          </SettingCard>
        ) : null}

        {operational_hours?.holidays?.length && !isCampaignHours ? (
          <div className="flex flex-col justify-between gap-1.5">
            <div className="flex items-center justify-between gap-1.5">
              <h5 className="font-semibold text-gray-900 text-md my-2">Custom Days</h5>
              {(errors?.settings as any)?.operational_hours?.holidays?.length && (
                <div className="flex justify-end">
                  <ErrorTooltip text={'Please fill all fields'} />
                </div>
              )}
            </div>
            <HolidaysTable holidays={operational_hours?.holidays} />{' '}
          </div>
        ) : null}
      </div>

      {dialogs}
    </>
  );
};

export default CommonSettingPermission;
