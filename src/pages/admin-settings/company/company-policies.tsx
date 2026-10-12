import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Eye, Globe, Mail, Mic, Play } from 'lucide-react';

import Loader from '@/components/custom/loader';
import { handleAlert } from '@/lib/utils';
import { COUNTRY_OPTIONS } from '@/lib/company-default-country';
import { describeRecording } from '@/lib/recording-description';
import { useUser } from '@/hooks/use-user';
import { COMPANY_ROOT } from './company-sections';
import { makeAnnouncementAudio } from './company-policies-announcement';
import {
  COMPLIANT_RECORDING_ANNOUNCEMENTS,
  validateRecordingAnnouncement,
} from '@/lib/recording-announcement';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  saveCompanyDefaults,
} from '@/lib/company-defaults';
import { companySaveGate } from '@/lib/company-settings-save';
import { legalHoldNote, readLegalHoldCapability } from '@/lib/voicemail-retention';
import { OFFICE_POLICY_CATALOG_QUERY_KEY, fetchOfficePolicyCatalog } from '@/lib/site-policy-api';
import {
  CrBanner,
  CrCard,
  CrField,
  CrGlance,
  CrRadioCards,
  CrRow,
  CrSection,
  CrStatus,
  CrToggle,
  useSaveUnit,
  type UnitChange,
} from './rules-kit';
import { CrcNumber, onOff, useCrcConfirm, useDraft } from './crc-shared';

/**
 * Company policies
 * -----------------------------------------------------------------------------
 * Company-wide rules are kept in the reserved user_template row called
 * "Company Default". Its `settings` column is a free-form JSON blob, so every
 * key written from here is namespaced under `settings.company_policies` and
 * nothing else in that blob is touched on save.
 *
 * Who reads what (9 Sep 2026) - keep this list true when a card's badge changes:
 *   default_language / default_country     this app (new greeting language, number search)
 *   recording_access.own / admins_all      tenant-api RecordingAccessFilter withholds the
 *                                          recording file name from anyone the rule excludes
 *                                          (reads company_settings first, template row second)
 *   voicemail.min_pin_length               default-api VoicemailPinPolicy on POST /api/user/update
 *   voicemail.max_message_minutes          the switch: vm_max_seconds on every way into voicemail,
 *                                          read by save-voicemail.lua
 *   voicemail.transcription_default        default-api seeds it onto every new person's
 *                                          settings.voicemail_pin.voicemail_to_text
 *                                          (helpers/newUserSeeds + CompanyPolicyService.
 *                                          seedNewUserSettings, live 16 Sep 2026). A value the
 *                                          caller sent for that person still wins. It does NOT
 *                                          change anyone who already exists, and it is not the
 *                                          same thing as Phone rules > Transcription, which
 *                                          decides transcription for calls
 *   call_recording.mode                    NOTHING - the switch records from the Phone rules
 *                                          `recording` section; this card mirrors it, read-only
 *   call_recording.announcement_to_caller  the switch: false skips the recording notice
 *   call_recording.announcement_scope      the switch: 'two_party_only' skips the notice for US callers
 *                                          from one-party-consent area codes (inbound only; unknown,
 *                                          blocked and non-US callers always hear it)
 *   call_recording.announcement_file       the switch: the company's own notice audio (made here
 *                                          from the wording, see company-policies-announcement.ts)
 *   data_retention.*                       default-api nightly sweep (RetentionSweepService)
 *   international_calling.new_user_default default-api CompanyPolicyService.seedNewUserSettings
 */

const POLICIES_KEY = 'company_policies';
const POLICIES_SCHEMA_VERSION = 1;

/**
 * the safe default ships 20 prompt languages. We deliberately expose a shorter list:
 * these are the languages this account can actually be given recorded prompts
 * or a TTS voice for today (English, Spanish and Hindi already have AI voices
 * in Knowledge Base) plus the markets numbers are most often bought in. A short
 * list every option can be fulfilled in beats a long list where two thirds of
 * the choices silently fall back to English.
 */
const LANGUAGE_OPTIONS = [
  { label: 'English (United States)', value: 'en-US' },
  { label: 'English (United Kingdom)', value: 'en-GB' },
  { label: 'Spanish (Spain)', value: 'es-ES' },
  { label: 'Spanish (Latin America)', value: 'es-419' },
  { label: 'French (France)', value: 'fr-FR' },
  { label: 'German (Germany)', value: 'de-DE' },
  { label: 'Portuguese (Brazil)', value: 'pt-BR' },
  { label: 'Dutch (Netherlands)', value: 'nl-NL' },
  { label: 'Hindi (India)', value: 'hi-IN' },
  { label: 'Arabic (Gulf)', value: 'ar-AE' },
];

const RETENTION_MODE_OPTIONS = [
  { label: 'Keep indefinitely (default)', value: 'indefinite' },
  { label: 'Keep for a set number of days', value: 'days' },
  { label: 'Delete on the next nightly sweep', value: 'immediate' },
];

const INTERNATIONAL_OPTIONS = [
  { label: 'Blocked for new users (recommended)', value: 'blocked' },
  { label: 'Allowed for new users', value: 'allowed' },
];

const PIN_MIN = 4;
const PIN_MAX = 10;
const MESSAGE_MIN_MINUTES = 3;
const MESSAGE_MAX_MINUTES = 15;
const RETENTION_MIN_DAYS = 1;
/* The nightly sweep (default-api RetentionSweepService) keeps 1 to 3650 days;
   this screen used to stop at 100 from before the sweep existed. */
const RETENTION_MAX_DAYS = 3650;

type RetentionMode = 'indefinite' | 'days' | 'immediate';

interface RetentionForm {
  mode: RetentionMode;
  days: string;
}

interface PoliciesForm {
  default_language: string;
  voicemail_min_pin_length: string;
  voicemail_max_message_minutes: string;
  recording_announcement: boolean;
  /* Who hears the notice: everyone, or all except US callers from one-party-
     consent states. Inbound only, decided by area code on the switch. */
  recording_announcement_scope: 'all' | 'two_party_only';
  recording_announcement_text: string;
  /* The audio made from the wording, and the wording it was made from. When the
     two drift apart the file is dropped on save, so callers never hear wording
     an admin has since changed. */
  recording_announcement_file: string;
  recording_announcement_file_text: string;
  default_country: string;
  recording_access_own: boolean;
  recording_access_admins_all: boolean;
  /* New people start with voicemail-to-text on. Seeded by default-api when the
     person is created, so it never touches anyone who already exists. */
  voicemail_transcription_default: boolean;
  retention_recordings: RetentionForm;
  retention_voicemails: RetentionForm;
  international_new_user_default: string;
}

const DEFAULT_FORM: PoliciesForm = {
  default_language: 'en-US',
  voicemail_min_pin_length: '4',
  voicemail_max_message_minutes: '3',
  // Announcement defaults on: in most places it is the caller's legal notice.
  recording_announcement: true,
  recording_announcement_scope: 'all',
  recording_announcement_text: '',
  recording_announcement_file: '',
  recording_announcement_file_text: '',
  /* Both true, matching how the product behaves today, so switching this on
     changes nothing until an admin decides otherwise. */
  /* Empty means not chosen, which is exactly today's behaviour. */
  default_country: '',
  recording_access_own: true,
  recording_access_admins_all: true,
  /* Off, so a company that never opens this page keeps today's behaviour: a new
     person starts with voicemail-to-text off unless an admin asks for it. */
  voicemail_transcription_default: false,
  retention_recordings: { mode: 'indefinite', days: '30' },
  retention_voicemails: { mode: 'indefinite', days: '30' },
  // established systems blocks international dialling by default as fraud prevention. Same here.
  international_new_user_default: 'blocked',
};

const toSettingsObject = (rawSettings: any): Record<string, any> => {
  if (!rawSettings) return {};
  if (typeof rawSettings === 'string') {
    try {
      const parsed = JSON.parse(rawSettings);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof rawSettings === 'object' ? rawSettings : {};
};

const toGreetingsObject = (rawGreetings: any): Record<string, any> =>
  toSettingsObject(rawGreetings);

const toRetentionForm = (stored: any, fallback: RetentionForm): RetentionForm => {
  const mode = stored?.mode;
  const isKnownMode = mode === 'indefinite' || mode === 'days' || mode === 'immediate';
  const days = stored?.days;
  return {
    mode: isKnownMode ? mode : fallback.mode,
    days: typeof days === 'number' || typeof days === 'string' ? String(days) : fallback.days,
  };
};

const toNumericString = (value: any, fallback: string): string =>
  typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')
    ? String(value)
    : fallback;

const buildFormFromSettings = (settings: Record<string, any>): PoliciesForm => {
  const policies = settings?.[POLICIES_KEY] || {};
  const voicemail = policies?.voicemail || {};
  const recording = policies?.call_recording || {};
  const retention = policies?.data_retention || {};
  const international = policies?.international_calling || {};

  return {
    default_language:
      LANGUAGE_OPTIONS.find((option) => option.value === policies?.default_language)?.value ||
      DEFAULT_FORM.default_language,
    voicemail_min_pin_length: toNumericString(
      voicemail?.min_pin_length,
      DEFAULT_FORM.voicemail_min_pin_length,
    ),
    voicemail_max_message_minutes: toNumericString(
      voicemail?.max_message_minutes,
      DEFAULT_FORM.voicemail_max_message_minutes,
    ),
    recording_announcement:
      typeof recording?.announcement_to_caller === 'boolean'
        ? recording.announcement_to_caller
        : DEFAULT_FORM.recording_announcement,
    recording_announcement_scope:
      recording?.announcement_scope === 'two_party_only' ? 'two_party_only' : 'all',
    recording_announcement_text: `${recording?.announcement_text || ''}`,
    recording_announcement_file: `${recording?.announcement_file || ''}`,
    recording_announcement_file_text: `${recording?.announcement_file_text || ''}`,
    /* Only a stored boolean counts as a decision. A tenant that never opened
       this page has no value here, and reading that as "no" would take away
       everyone's own recordings the day this ships. */
    default_country:
      COUNTRY_OPTIONS.find(
        (option) => option.value === String(policies?.default_country || '').toUpperCase(),
      )?.value || DEFAULT_FORM.default_country,
    recording_access_own:
      typeof policies?.recording_access?.own === 'boolean'
        ? policies.recording_access.own
        : DEFAULT_FORM.recording_access_own,
    recording_access_admins_all:
      typeof policies?.recording_access?.admins_all === 'boolean'
        ? policies.recording_access.admins_all
        : DEFAULT_FORM.recording_access_admins_all,
    voicemail_transcription_default: voicemail?.transcription_default === true,
    retention_recordings: toRetentionForm(
      retention?.call_recordings,
      DEFAULT_FORM.retention_recordings,
    ),
    retention_voicemails: toRetentionForm(retention?.voicemails, DEFAULT_FORM.retention_voicemails),
    international_new_user_default:
      INTERNATIONAL_OPTIONS.find((option) => option.value === international?.new_user_default)
        ?.value || DEFAULT_FORM.international_new_user_default,
  };
};

const buildRetentionPayload = (form: RetentionForm) => ({
  mode: form.mode,
  // `days` is only meaningful in "days" mode; keep it null otherwise so a reader
  // can never mistake a leftover number for an active limit.
  days: form.mode === 'days' ? Number(form.days) : null,
});

/* True when the audio on file was made from exactly this wording. */
const announcementAudioCurrent = (form: PoliciesForm): boolean =>
  Boolean(form.recording_announcement_file) &&
  form.recording_announcement_file_text.trim() === form.recording_announcement_text.trim();

/* `stored` is the section as last saved. One key is carried through rather than
   edited here: `call_recording.mode` (the switch records from the Phone rules
   `recording` section; this screen only mirrors it). Dropping it would read as a
   change to anyone diffing the history; rewriting it from this form would be
   inventing a value.

   `voicemail.transcription_default` IS edited here as of 16 Sep 2026: default-api
   now seeds it onto each new person as they are created, so it needed a way to be
   switched on. Before that nothing could set it and nothing read it. */
const buildPoliciesPayload = (form: PoliciesForm, stored: any) => ({
  version: POLICIES_SCHEMA_VERSION,
  updated_at: new Date().toISOString(),
  default_language: form.default_language,
  voicemail: {
    min_pin_length: Number(form.voicemail_min_pin_length),
    max_message_minutes: Number(form.voicemail_max_message_minutes),
    transcription_default: form.voicemail_transcription_default,
  },
  call_recording: {
    mode: typeof stored?.call_recording?.mode === 'string' ? stored.call_recording.mode : 'off',
    announcement_to_caller: form.recording_announcement,
    announcement_scope: form.recording_announcement_scope,
    announcement_text: form.recording_announcement_text.trim(),
    announcement_file: announcementAudioCurrent(form) ? form.recording_announcement_file : null,
    announcement_file_text: announcementAudioCurrent(form)
      ? form.recording_announcement_file_text.trim()
      : null,
  },
  default_country: form.default_country || null,
  recording_access: {
    own: form.recording_access_own,
    admins_all: form.recording_access_admins_all,
  },
  data_retention: {
    call_recordings: buildRetentionPayload(form.retention_recordings),
    voicemails: buildRetentionPayload(form.retention_voicemails),
  },
  international_calling: {
    new_user_default: form.international_new_user_default,
  },
});

const isWholeNumberInRange = (value: string, min: number, max: number) => {
  if (!/^\d+$/.test(value.trim())) return false;
  const parsed = Number(value);
  return parsed >= min && parsed <= max;
};

const validateForm = (form: PoliciesForm): Record<string, string> => {
  const errors: Record<string, string> = {};

  if (!isWholeNumberInRange(form.voicemail_min_pin_length, PIN_MIN, PIN_MAX)) {
    errors.voicemail_min_pin_length = `Enter a whole number between ${PIN_MIN} and ${PIN_MAX}`;
  }
  if (
    !isWholeNumberInRange(
      form.voicemail_max_message_minutes,
      MESSAGE_MIN_MINUTES,
      MESSAGE_MAX_MINUTES,
    )
  ) {
    errors.voicemail_max_message_minutes = `Enter a whole number between ${MESSAGE_MIN_MINUTES} and ${MESSAGE_MAX_MINUTES}`;
  }
  if (
    form.retention_recordings.mode === 'days' &&
    !isWholeNumberInRange(form.retention_recordings.days, RETENTION_MIN_DAYS, RETENTION_MAX_DAYS)
  ) {
    errors.retention_recordings = `Enter a whole number of days between ${RETENTION_MIN_DAYS} and ${RETENTION_MAX_DAYS}`;
  }
  if (
    form.retention_voicemails.mode === 'days' &&
    !isWholeNumberInRange(form.retention_voicemails.days, RETENTION_MIN_DAYS, RETENTION_MAX_DAYS)
  ) {
    errors.retention_voicemails = `Enter a whole number of days between ${RETENTION_MIN_DAYS} and ${RETENTION_MAX_DAYS}`;
  }

  /* The announcement check was only rendered, never enforced, so wording that
     the screen flagged in red still saved without complaint — an admin could
     reasonably conclude it had been accepted. Blank is allowed (the wording is
     optional); wording that has been entered must pass. */
  if (form.recording_announcement && form.recording_announcement_text.trim()) {
    const check = validateRecordingAnnouncement(form.recording_announcement_text);
    if (!check.valid) errors.recording_announcement_text = check.reason;
  }

  return errors;
};

const labelOf = (options: { label: string; value: string }[], value: string, empty = '') =>
  options.find((option) => option.value === value)?.label || empty || value;

const describeRetention = (r: RetentionForm) =>
  r.mode === 'indefinite'
    ? 'Kept indefinitely'
    : r.mode === 'immediate'
      ? 'Deleted on the next sweep'
      : `Kept for ${r.days} days`;

/* Did the retention get shorter? Then the nightly sweep deletes more. */
const retentionShortened = (before: RetentionForm, after: RetentionForm) =>
  (before.mode !== 'immediate' && after.mode === 'immediate') ||
  (before.mode === 'indefinite' && after.mode === 'days') ||
  (before.mode === 'days' && after.mode === 'days' && Number(after.days) < Number(before.days));

const STOCK_NOTICE_HINT = 'Leave empty to use the stock notice, or type your own.';

/* Company › Policies, laid out as the owner's prototype (12 Oct 2026): glance
   tiles, then one block per policy. Saved by the header's Save settings. */
const CompanyPolicies = () => {
  const queryClient = useQueryClient();
  const { user } = useUser();
  const [makingAudio, setMakingAudio] = useState(false);
  const [confirm, confirmElement] = useCrcConfirm();

  /* AUDIT D-3. Whether a legal hold can be RECORDED at all. False while the
     catalogue is loading and false if the request fails, because the safe
     answer is always the one that does not promise a hold nothing can store. */
  const { data: policyCatalog } = useQuery({
    queryKey: OFFICE_POLICY_CATALOG_QUERY_KEY,
    queryFn: fetchOfficePolicyCatalog,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const legalHoldAvailable = readLegalHoldCapability(policyCatalog);

  const {
    data: companyDefaultTemplate = null,
    isLoading,
    isError,
  } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });

  const savedSettings = useMemo(
    () => toSettingsObject(companyDefaultTemplate?.settings),
    [companyDefaultTemplate],
  );

  const savedForm = useMemo(() => buildFormFromSettings(savedSettings), [savedSettings]);
  const {
    draft: form,
    setDraft: setForm,
    baseline,
    dirty,
    markSaved,
    discard,
  } = useDraft<PoliciesForm>(savedForm);

  /* What the switch actually records from: the Phone rules `recording` section.
     Read here so the card can say it, never written from here. */
  const recordingRule = useMemo(() => {
    const rule = toSettingsObject(savedSettings?.recording);
    const automatic = toSettingsObject(rule?.automatic);
    const onDemand = toSettingsObject(rule?.on_demand);
    return describeRecording({
      automaticEnabled: automatic?.enabled === true,
      direction: typeof automatic?.value === 'string' ? automatic.value : null,
      onDemandEnabled: onDemand?.enabled === true,
    });
  }, [savedSettings]);

  const { mutateAsync: savePolicies, isPending: isSaving } = useMutation({
    mutationFn: saveCompanyDefaults,
    onSuccess: (response: any) => {
      handleAlert({
        text: response?.data?.message || 'Company policies saved',
        type: 'success',
      });
      /* The whole company record is invalidated, not just this card. Holidays,
         emergency address and phone rules all read the same row, so a save here
         must make them re-read — otherwise the next card saves a merge built on
         a stale blob and silently drops what was just written. */
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['userTemplateList'] });
    },
  });

  const updateForm = (patch: Partial<PoliciesForm>) => setForm((prev) => ({ ...prev, ...patch }));

  /* Checked as the admin types; the header's Save stops on the first one. */
  const errors = useMemo(() => validateForm(form), [form]);

  /* Saving is refused while the company record is still loading or - the one
     that loses data - failed to load. With the read failed the form holds this
     screen's built-in defaults rather than the company's saved values, and
     `only` does not help: it protects every OTHER section and writes the
     defaults straight over this one. */
  const gate = companySaveGate({ loading: isLoading, loadFailed: isError, saving: false });

  /* The prototype's warnings before saving: each one is a change that is easy
     to make and hard to take back. */
  const risks = () => {
    const out: string[] = [];
    if (baseline.recording_announcement && !form.recording_announcement)
      out.push('Recording announcement turned off. Many countries require telling callers.');
    if (retentionShortened(baseline.retention_recordings, form.retention_recordings))
      out.push(
        'Shorter recording retention. Recordings past the new limit are deleted by the nightly clean-up and cannot be restored.',
      );
    if (retentionShortened(baseline.retention_voicemails, form.retention_voicemails))
      out.push(
        'Shorter voicemail retention. Voicemails past the new limit are deleted by the nightly clean-up and cannot be restored.',
      );
    if (baseline.recording_access_admins_all && !form.recording_access_admins_all)
      out.push('Admins can no longer play other people’s calls. Tell your team first.');
    return out;
  };

  const save = async () => {
    const warnings = risks();
    if (warnings.length) {
      const ok = await confirm({
        title: 'Check before you save',
        confirmLabel: 'Save anyway',
        message: (
          <ul className="list-disc pl-4">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        ),
      });
      if (!ok) return false;
    }
    // Merge, never replace: the Company Default row also carries the rest of the
    // company defaults blob, and other screens write into it.
    const nextSettings = {
      ...savedSettings,
      [POLICIES_KEY]: buildPoliciesPayload(form, toSettingsObject(savedSettings?.[POLICIES_KEY])),
    };
    try {
      await savePolicies({
        uuid: companyDefaultTemplate?.uuid,
        settings: nextSettings,
        greetings: toGreetingsObject(companyDefaultTemplate?.greetings),
        only: [POLICIES_KEY],
      });
      markSaved(form);
      return true;
    } catch {
      return false;
    }
  };

  const changes = (): UnitChange[] => {
    const a = baseline;
    const b = form;
    const out: UnitChange[] = [];
    const add = (label: string, from: string, to: string, anchor: string) => {
      if (from !== to) out.push({ label, from, to, anchor });
    };
    add(
      'Prompt language',
      labelOf(LANGUAGE_OPTIONS, a.default_language),
      labelOf(LANGUAGE_OPTIONS, b.default_language),
      'pol-language',
    );
    add(
      'Default country',
      labelOf(COUNTRY_OPTIONS, a.default_country, 'No default'),
      labelOf(COUNTRY_OPTIONS, b.default_country, 'No default'),
      'pol-language',
    );
    add(
      'People can play their own calls',
      onOff(a.recording_access_own),
      onOff(b.recording_access_own),
      'pol-access',
    );
    add(
      'Admins can play anyone’s calls',
      onOff(a.recording_access_admins_all),
      onOff(b.recording_access_admins_all),
      'pol-access',
    );
    add(
      'Minimum voicemail PIN length',
      `${a.voicemail_min_pin_length} digits`,
      `${b.voicemail_min_pin_length} digits`,
      'pol-voicemail',
    );
    add(
      'Maximum voicemail length',
      `${a.voicemail_max_message_minutes} minutes`,
      `${b.voicemail_max_message_minutes} minutes`,
      'pol-voicemail',
    );
    add(
      'New people start with voicemail-to-text',
      onOff(a.voicemail_transcription_default),
      onOff(b.voicemail_transcription_default),
      'pol-voicemail',
    );
    add(
      'Announce recording to callers',
      onOff(a.recording_announcement),
      onOff(b.recording_announcement),
      'pol-notice',
    );
    const scope = (v: string) =>
      v === 'all' ? 'All callers' : 'All except one-party-consent states';
    add(
      'Recording notice played for',
      scope(a.recording_announcement_scope),
      scope(b.recording_announcement_scope),
      'pol-notice',
    );
    const wording = (v: string) => v.trim() || 'Stock notice';
    add(
      'Announcement wording',
      wording(a.recording_announcement_text),
      wording(b.recording_announcement_text),
      'pol-notice',
    );
    if (a.recording_announcement_file !== b.recording_announcement_file)
      out.push({
        label: 'Announcement audio',
        from: a.recording_announcement_file || 'None',
        to: b.recording_announcement_file || 'None',
        anchor: 'pol-notice',
      });
    add(
      'Recording retention',
      describeRetention(a.retention_recordings),
      describeRetention(b.retention_recordings),
      'pol-retention',
    );
    add(
      'Voicemail retention',
      describeRetention(a.retention_voicemails),
      describeRetention(b.retention_voicemails),
      'pol-retention',
    );
    add(
      'International calling for new users',
      labelOf(INTERNATIONAL_OPTIONS, a.international_new_user_default),
      labelOf(INTERNATIONAL_OPTIONS, b.international_new_user_default),
      'pol-intl',
    );
    return out;
  };

  const firstError = Object.values(errors)[0] || null;
  useSaveUnit({
    id: 'policies',
    label: 'Policies',
    anchor: 'pol-language',
    dirty,
    saving: isSaving,
    blockedReason: gate.canSave ? null : gate.reason,
    invalid: firstError,
    save,
    discard,
    changes,
  });

  const handleMakeAudio = async () => {
    const text = form.recording_announcement_text.trim();
    const check = validateRecordingAnnouncement(text);
    if (!text || !check.valid) {
      handleAlert({ text: 'Fix the wording first.', type: 'error' });
      return;
    }
    setMakingAudio(true);
    try {
      const made = await makeAnnouncementAudio({
        text,
        locale: form.default_language,
        companyUuid: user?.company_info?.uuid,
      });
      updateForm({
        recording_announcement_file: made.file_name,
        recording_announcement_file_text: text,
      });
      handleAlert({ text: 'Audio made. Save the page and callers will hear it.', type: 'success' });
    } catch (error: any) {
      handleAlert({
        text:
          error?.response?.data?.message ||
          error?.message ||
          'The audio could not be made. Try again in a moment.',
        type: 'error',
      });
    } finally {
      setMakingAudio(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-full w-full items-center justify-center py-10">
        <Loader />
      </div>
    );
  }

  const wordingText = form.recording_announcement_text;
  const wordingCheck = wordingText.trim() ? validateRecordingAnnouncement(wordingText) : null;
  const audioCurrent = announcementAudioCurrent(form);

  const toggleRow = (
    id: string,
    title: string,
    desc: string,
    key:
      | 'recording_access_own'
      | 'recording_access_admins_all'
      | 'voicemail_transcription_default'
      | 'recording_announcement',
  ) => (
    <CrRow
      title={title}
      titleId={`${id}-t`}
      desc={desc}
      control={
        <CrToggle
          labelledby={`${id}-t`}
          checked={form[key]}
          onChange={(checked) => updateForm({ [key]: checked } as Partial<PoliciesForm>)}
        />
      }
    />
  );

  const retentionField = (key: 'retention_recordings' | 'retention_voicemails', title: string) => {
    const value = form[key];
    const id = `pol-${key}`;
    return (
      <div className="crc-ret">
        <CrField label={title} htmlFor={`${id}-mode`}>
          <select
            id={`${id}-mode`}
            className="cr-sel"
            value={value.mode}
            onChange={(e) =>
              updateForm({
                [key]: { ...value, mode: e.target.value as RetentionMode },
              } as Partial<PoliciesForm>)
            }
          >
            {RETENTION_MODE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </CrField>
        {value.mode === 'days' ? (
          <CrField
            label="Keep for (days)"
            htmlFor={`${id}-days`}
            hint={`${RETENTION_MIN_DAYS} to ${RETENTION_MAX_DAYS} days. Deletion is permanent.`}
            error={errors[key]}
          >
            <CrcNumber
              id={`${id}-days`}
              value={value.days}
              min={RETENTION_MIN_DAYS}
              max={RETENTION_MAX_DAYS}
              suffix="days"
              invalid={!!errors[key]}
              onChange={(days) =>
                updateForm({ [key]: { ...value, days } } as Partial<PoliciesForm>)
              }
            />
          </CrField>
        ) : null}
      </div>
    );
  };

  return (
    <div className="cr-stack">
      {isError ? (
        <CrBanner tone="danger" title="We could not load the saved policies">
          Saving is off until they load. Reload the page.
        </CrBanner>
      ) : null}

      <CrGlance
        items={[
          {
            icon: <Mic />,
            label: 'Recording notice',
            value: form.recording_announcement ? 'Announced' : 'Not announced',
            sub: form.recording_announcement
              ? form.recording_announcement_scope === 'all'
                ? 'To all callers'
                : 'Except one-party-consent states'
              : 'Check local rules',
            tone: form.recording_announcement ? 'ok' : 'warn',
          },
          {
            icon: <Clock />,
            label: 'Recording retention',
            value: describeRetention(form.retention_recordings),
            sub: `Voicemail: ${describeRetention(form.retention_voicemails).toLowerCase()}`,
            tone:
              form.retention_recordings.mode === 'indefinite'
                ? 'neutral'
                : form.retention_recordings.mode === 'immediate'
                  ? 'warn'
                  : 'info',
          },
          {
            icon: <Eye />,
            label: 'Who may listen',
            value: form.recording_access_admins_all ? 'Admins hear all' : 'Admins: own calls',
            sub: form.recording_access_own
              ? 'People hear their own calls'
              : 'People cannot play their own',
          },
          {
            icon: <Globe />,
            label: 'New users abroad',
            value: form.international_new_user_default === 'blocked' ? 'Blocked' : 'Allowed',
            sub: 'Default for people added later',
            tone: form.international_new_user_default === 'blocked' ? 'ok' : 'warn',
          },
        ]}
      />

      <CrSection
        id="pol-language"
        icon={<Globe />}
        title="Defaults"
        badges={<CrStatus kind="active" />}
      >
        <CrCard>
          <div className="cr-grid2">
            <CrField
              label="Default language"
              htmlFor="pol-language-sel"
              hint="Used for voicemail prompts and phone-menu (IVR) voices."
            >
              <select
                id="pol-language-sel"
                className="cr-sel"
                value={form.default_language}
                onChange={(e) => updateForm({ default_language: e.target.value })}
              >
                {LANGUAGE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </CrField>
            <CrField
              label="Default country"
              htmlFor="pol-country-sel"
              hint="The country your number search opens on."
            >
              <select
                id="pol-country-sel"
                className="cr-sel"
                value={form.default_country}
                onChange={(e) => updateForm({ default_country: e.target.value })}
              >
                <option value="">No default chosen</option>
                {COUNTRY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </CrField>
          </div>
        </CrCard>
      </CrSection>

      <CrSection
        id="pol-access"
        icon={<Eye />}
        title="Who may listen to call recordings"
        badges={<CrStatus kind="active" />}
      >
        <CrCard>
          {toggleRow(
            'pol-own',
            'People can play their own calls',
            'Off: nobody hears their own calls.',
            'recording_access_own',
          )}
          {toggleRow(
            'pol-admins',
            'Admins can play anyone’s calls',
            'Off: admins see only their own. Tell your team before changing.',
            'recording_access_admins_all',
          )}
        </CrCard>
      </CrSection>

      <CrSection
        id="pol-voicemail"
        icon={<Mail />}
        title="Voicemail policy"
        badges={<CrStatus kind="active" />}
      >
        <CrCard>
          <div className="cr-grid2">
            <CrField
              label="Minimum PIN length"
              htmlFor="pol-pin"
              hint={`${PIN_MIN} to ${PIN_MAX} digits. Checked when a person sets a new PIN.`}
              error={errors.voicemail_min_pin_length}
            >
              <CrcNumber
                id="pol-pin"
                value={form.voicemail_min_pin_length}
                min={PIN_MIN}
                max={PIN_MAX}
                suffix="digits"
                invalid={!!errors.voicemail_min_pin_length}
                onChange={(v) => updateForm({ voicemail_min_pin_length: v })}
              />
            </CrField>
            <CrField
              label="Maximum message length"
              htmlFor="pol-maxmin"
              hint={`${MESSAGE_MIN_MINUTES} to ${MESSAGE_MAX_MINUTES} minutes. The system stops the recording at this length.`}
              error={errors.voicemail_max_message_minutes}
            >
              <CrcNumber
                id="pol-maxmin"
                value={form.voicemail_max_message_minutes}
                min={MESSAGE_MIN_MINUTES}
                max={MESSAGE_MAX_MINUTES}
                suffix="minutes"
                invalid={!!errors.voicemail_max_message_minutes}
                onChange={(v) => updateForm({ voicemail_max_message_minutes: v })}
              />
            </CrField>
          </div>
          {toggleRow(
            'pol-totext',
            'New people start with voicemail-to-text on',
            'Applies to people added from now on; it is applied once, when each person is created.',
            'voicemail_transcription_default',
          )}
        </CrCard>
      </CrSection>

      <CrSection
        id="pol-notice"
        icon={<Mic />}
        title="Call recording notice"
        badges={<CrStatus kind="active" />}
        desc="What callers are told about recording. This is not legal advice — check local rules."
      >
        <CrCard>
          {/* Read-only on purpose. There used to be a "Recording mode" box here
              that the switch never read, next to the Phone rule it does read -
              two answers to one question. One source of truth: the Phone rule. */}
          <dl className="crc-kvrow">
            <dt>What is recorded today</dt>
            <dd>
              {recordingRule}{' '}
              <Link to={`${COMPANY_ROOT}/phone-rules`} className="cr-link">
                Phone rules › Call recording
              </Link>
            </dd>
          </dl>
          {toggleRow(
            'pol-announce',
            'Announce recording to callers',
            'Many countries require it. Check local rules before turning it off.',
            'recording_announcement',
          )}
          {!form.recording_announcement ? (
            <CrBanner tone="warn" compact title="Callers will not be told">
              Turning the announcement off is not allowed in many places. Check local rules.
            </CrBanner>
          ) : (
            <div className="cr-stack">
              {/* The two-party-consent choice: play the notice to everyone, or
                  skip it for US callers whose state needs only one party's
                  consent. The switch decides by area code (consent_notice.py),
                  inbound only; a blocked, unknown or non-US caller always hears
                  it. */}
              <CrField label="Play the notice for">
                <CrRadioCards
                  label="Play the notice for"
                  value={form.recording_announcement_scope}
                  onChange={(v) => updateForm({ recording_announcement_scope: v })}
                  options={[
                    {
                      value: 'all',
                      title: 'All callers',
                      desc: 'Every recorded call. The safe choice.',
                    },
                    {
                      value: 'two_party_only',
                      title: 'All except one-party-consent states',
                      desc: 'Skips US one-party-consent states by area code. Incoming calls only.',
                    },
                  ]}
                />
              </CrField>

              {/* Compliance guidance rejects wording that mentions recording but
                  not that a third party may be doing it. The check runs as you
                  type, and the header's Save stops on wording that fails it. */}
              <div className="cr-fld">
                <label className="cr-fld-l" htmlFor="pol-wording">
                  Announcement wording
                </label>
                <div className="crc-wording-chips">
                  <span className="cr-mut">Ready-made:</span>
                  {COMPLIANT_RECORDING_ANNOUNCEMENTS.map((example, i) => (
                    <button
                      key={example.id}
                      type="button"
                      className="crc-chip-btn"
                      title={example.text}
                      aria-label={`Option ${i + 1}: ${example.label}`}
                      aria-pressed={wordingText.trim() === example.text}
                      onClick={() => updateForm({ recording_announcement_text: example.text })}
                    >
                      Option {i + 1}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="crc-chip-btn"
                    aria-pressed={!wordingText.trim()}
                    onClick={() => updateForm({ recording_announcement_text: '' })}
                  >
                    Use stock notice
                  </button>
                </div>
                <textarea
                  id="pol-wording"
                  className="cr-inp"
                  rows={3}
                  value={wordingText}
                  placeholder="Empty — callers hear the stock notice"
                  aria-invalid={!!errors.recording_announcement_text || undefined}
                  aria-describedby="pol-wording-h"
                  onChange={(e) => updateForm({ recording_announcement_text: e.target.value })}
                />
                <div className="cr-fld-h" id="pol-wording-h">
                  {STOCK_NOTICE_HINT} Say the call is recorded and that a third party may be doing
                  it.
                </div>
                {wordingCheck ? (
                  <div className={`crc-check ${wordingCheck.valid ? 'ok' : 'bad'}`} role="status">
                    {wordingCheck.reason}
                  </div>
                ) : null}
              </div>

              {/* The wording only reaches a caller as audio. The switch plays the
                  file named here; wording without a file plays the stock notice. */}
              <div className="crc-audio">
                <span>
                  {!wordingText.trim() ? (
                    'No wording: callers hear the stock notice.'
                  ) : audioCurrent ? (
                    <>
                      <span className="ok">Audio ready.</span> Callers hear this wording (
                      {form.recording_announcement_file}).
                    </>
                  ) : form.recording_announcement_file ? (
                    <>
                      <span className="warn">Wording changed.</span> Make the audio again, or
                      callers hear the stock notice.
                    </>
                  ) : (
                    <>
                      <span className="warn">No audio yet.</span> Callers hear the stock notice.
                    </>
                  )}
                </span>
                {wordingText.trim() && !audioCurrent ? (
                  <button
                    type="button"
                    className="cr-btn sm"
                    disabled={makingAudio || isSaving}
                    onClick={handleMakeAudio}
                  >
                    {makingAudio ? 'Making the audio…' : 'Make the audio'}
                  </button>
                ) : null}
              </div>

              <div className="crc-preview">
                <Play size={14} aria-hidden />
                <div>
                  <small>What callers hear before the call connects</small>
                  <p>
                    {audioCurrent && wordingText.trim()
                      ? `“${wordingText.trim()}”`
                      : 'The stock recording notice.'}
                  </p>
                </div>
              </div>
            </div>
          )}
        </CrCard>
      </CrSection>

      <CrSection
        id="pol-retention"
        icon={<Clock />}
        title="Data retention"
        badges={<CrStatus kind="active" />}
      >
        {/* AUDIT D-3: this used to say a legal hold stops a deletion. No hold
            table exists on this platform, so it stopped nothing. Feature-
            detected, absent means not available. */}
        <CrBanner tone="warn" title="Deleted audio and transcripts cannot be restored">
          {legalHoldNote(legalHoldAvailable)}
        </CrBanner>
        <CrCard>
          <div className="cr-grid2">
            {retentionField('retention_recordings', 'Call recordings')}
            {retentionField('retention_voicemails', 'Voicemail messages')}
          </div>
        </CrCard>
      </CrSection>

      <CrSection
        id="pol-intl"
        icon={<Globe />}
        title="International calling"
        badges={<CrStatus kind="active" />}
      >
        <CrCard>
          <CrRow
            title="Default for new users"
            titleId="pol-intl-t"
            desc="Whether newly created users may dial abroad. Blocked is recommended."
            control={
              <select
                className="cr-sel w"
                aria-labelledby="pol-intl-t"
                value={form.international_new_user_default}
                onChange={(e) => updateForm({ international_new_user_default: e.target.value })}
              >
                {INTERNATIONAL_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            }
          />
        </CrCard>
      </CrSection>
      {confirmElement}
    </div>
  );
};

export default CompanyPolicies;
