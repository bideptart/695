/* THE FEATURE TABLE. One declaration per governed setting, read by everything.
 *
 * -----------------------------------------------------------------------------
 * WHY A TABLE AND NOT A RULE
 *
 * §3.1 of the developer specification: "Precedence is per feature, not global.
 * Do not implement one global 'company always wins' rule." The same paragraph
 * names the counter-example this platform already has — international dialling
 * carries its value on the PERSON and the switch reads it there
 * (dialplan_service.py `international_refusal`, `settings.international_calling`).
 * A global rule cannot express that, so the levels a feature may live at are
 * declared per feature, here, and every consumer asks the table instead of
 * assuming.
 *
 * -----------------------------------------------------------------------------
 * THIS IS A MIRROR OF A LIVE REGISTRY, NOT A NEW INVENTION
 *
 * `dist/services/policyRegistry.js` on 181 (read 21 September 2026) already
 * declares exactly this for eight keys: `POLICY_REGISTRY_VERSION = 4`,
 * `POLICY_PRECEDENCE = ["company","office","user"]`, and per key a `scopes`
 * list, an `office_section`, a `value_kind`, an `owners` map and
 * `inherit_value`. The browser had no copy of it, which is why the screens have
 * been deciding the same questions from four different hand-kept lists
 * (`POLICY_FIELDS`, `OFFICE_SOURCE`, `OFFICE_GOVERNED_FIELDS`, `FIELD_NOUN`).
 * This file is that registry, transcribed, plus the two things the browser needs
 * and the server does not: where the value lands on a PERSON's record per
 * column, and whether the feature is lockable at all.
 *
 * `REGISTRY_VERSION` below is the deployed number. `tests/settings-features-test.cjs`
 * pins every mirrored field against it, so a server change fails a test here
 * rather than showing somebody a control that is wrong about who owns it.
 *
 * -----------------------------------------------------------------------------
 * PURE. No React, no network. See tests/settings-features-test.cjs.
 */

import { POLICY_FIELDS, type PolicyField } from '@/lib/company-policy-fields';
import { RULE_NODE_PATHS } from '@/lib/company-rule-flags';

/** The deployed `POLICY_REGISTRY_VERSION` this table was transcribed from. */
export const REGISTRY_VERSION = 4;

/** The deployed `POLICY_PRECEDENCE`, lowest authority first. */
export const LEVELS = ['company', 'office', 'person'] as const;
export type SettingLevel = (typeof LEVELS)[number];

/** Which store owns a feature at one level, or null when it may not live there. */
export type LevelOwner =
  | 'company_settings'
  | 'site_policy_sections'
  | 'sites.timezone'
  | 'users.settings'
  | 'users.call_forwarding'
  | 'users.greetings'
  | 'authorization'
  | null;

/** The person's record columns `POST /api/update-user-setting` accepts. */
export type PersonColumn = 'settings' | 'call_forwarding' | 'greetings' | 'notification_settings';

export interface SettingFeature {
  /** The key every layer names this feature by. */
  key: string;
  /** Plain English, for a sentence. */
  noun: string;
  /** The levels this feature may carry a value at, most general first. */
  levels: SettingLevel[];
  /** Whether any level may make it read-only. */
  lockable: boolean;
  /** Which store owns it at each level. The "who owns it" column. */
  owners: Record<SettingLevel, LevelOwner>;
  /** The office policy row this feature is stored in, or null. */
  officeSection: string | null;
  /** Where a value for it sits on the PERSON's record, per column. */
  personPaths: { column: PersonColumn; path: string }[];
  /** Whether a parent value is inherited downwards at all. */
  inheritValue: boolean;
  /**
   * EVERY home this feature's value has, and every writer that can put one
   * there. Optional, and added by C10 rather than backfilled, so nothing
   * already in this table changes shape.
   *
   * WHY THIS FIELD EXISTS. "A governed value with a second home the table does
   * not list" is a defect class this project has now hit twice: §10.4 was
   * opening hours reaching a person through `settings` AND `call_forwarding`
   * with only the first guarded, and the voicemail features below are worse —
   * the PIN minimum lives under `company_policies` while the PIN itself lives
   * under `voicemail_pin`, and to-email lives in a third place again. A lock
   * or a cascade that knows one home and not the others is a lock with a hole
   * in it, and nobody can see the hole from the code that reads one path.
   *
   * `path` is where the value really is; `writer` is what puts it there, named
   * as the endpoint or the screen a person would go and look at.
   */
  homes?: { level: SettingLevel; store: string; path: string; writer: string }[];
}

/* `definition` mirrors the live registry's own helper so the two read alike. */
const definition = (
  key: string,
  noun: string,
  levels: SettingLevel[],
  officeSection: string | null,
  personPaths: { column: PersonColumn; path: string }[],
  {
    lockable = true,
    inheritValue = true,
    personOwner = 'users.settings' as LevelOwner,
    homes,
  }: {
    lockable?: boolean;
    inheritValue?: boolean;
    personOwner?: LevelOwner;
    homes?: SettingFeature['homes'];
  } = {},
): SettingFeature => ({
  key,
  noun,
  levels,
  lockable,
  owners: {
    company: levels.includes('company') ? 'company_settings' : null,
    office: officeSection ? 'site_policy_sections' : key === 'regional' ? 'sites.timezone' : null,
    person: levels.includes('person') ? personOwner : null,
  },
  officeSection,
  personPaths,
  inheritValue,
  ...(homes ? { homes } : {}),
});

/* The eight keys the deployed registry governs, plus `international_calling`.
 *
 * `personPaths` is the half the server registry does not carry and the half
 * that closes §10.4. A feature is written onto a person from more than one
 * screen and therefore into more than one COLUMN, and the lock was only ever
 * checked against `settings`. `business_hours` is the case that matters: the
 * switch reads `settings.operational_hours.closed_hour_action` first and falls
 * back to `call_forwarding.incoming_calls.closed_hour_action`
 * (dialplan_service.py:2891-2892, read on 181 on 21 Sep 2026), and My Phone
 * writes the second one. */
export const SETTING_FEATURES: Record<string, SettingFeature> = {
  voicemail: definition('voicemail', 'the voicemail rule', ['company', 'office', 'person'], 'voicemail_pin', [
    { column: 'settings', path: 'voicemail_pin' },
    { column: 'greetings', path: 'voicemail' },
  ]),
  recording: definition('recording', 'call recording', ['company', 'office', 'person'], 'recording', [
    { column: 'settings', path: 'recording' },
  ]),
  transcription: definition('transcription', 'automatic transcription', ['company', 'office', 'person'], 'transcription', [
    { column: 'settings', path: 'transcription' },
  ]),
  ai_call_monitoring: definition('ai_call_monitoring', 'AI call monitoring', ['company', 'office', 'person'], 'ai_call_monitoring', [
    { column: 'settings', path: 'ai_call_monitoring' },
  ]),
  display_number: definition('display_number', 'the number people show', ['company', 'office', 'person'], 'display_number', [
    { column: 'settings', path: 'display_number' },
  ]),
  business_hours: definition('business_hours', 'opening hours', ['company', 'office', 'person'], 'operational_hours', [
    { column: 'settings', path: 'operational_hours' },
    { column: 'call_forwarding', path: 'incoming_calls.closed_hour_action' },
  ]),
  /* An office schedule belongs to `site_policy_sections`, but the office clock
     belongs to `sites.timezone`, so the registry gives `regional` no office
     section. Transcribed, not decided here. */
  regional: definition('regional', 'country and time zone', ['company', 'person'], null, [
    { column: 'settings', path: 'operational_hours.regional' },
  ]),
  /* A company may lock the EDITING of a role and never assign one, which is why
     `inherit_value` is false in the deployed registry too. */
  role: definition('role', 'the role', ['company', 'person'], null, [{ column: 'settings', path: 'role' }], {
    inheritValue: false,
    personOwner: 'authorization',
  }),

  /* NOT IN THE DEPLOYED REGISTRY, AND DELIBERATELY DIFFERENT.
   *
   * §3.1 names this as the feature where the person level carries the value.
   * The switch reads `settings.international_calling` off the PERSON
   * (`international_refusal`), the company's choice is a seed for NEW people
   * only (`seedInternationalCalling` in CompanyPolicyService.js: it is skipped
   * entirely whenever the caller sent a value for this person), and no lock
   * flag for it exists anywhere in the platform. So: one level, not lockable.
   * Declaring it here is what stops a future "company always wins" pass from
   * quietly taking it over. */
  international_calling: definition(
    'international_calling',
    'international dialling',
    ['person'],
    null,
    [{ column: 'settings', path: 'international_calling' }],
    { lockable: false, inheritValue: false },
  ),

  /* ---- C10: the four voicemail settings that cascade ---------------------
   *
   * §6.1 of the specification lists six voicemail settings. Two of them do NOT
   * cascade and so have no row here: the mailbox itself ("no — each has its own,
   * or none") and who else may listen ("per mailbox, no"). Those two live in
   * `voicemail-mailbox.ts`. The other four are cascade features and belong in
   * this table, which is why C10 adds them here rather than building a second
   * resolver of its own.
   *
   * ALL FOUR SHARE ONE OFFICE SECTION. `voicemail_pin` is already one of the six
   * `OFFICE_POLICY_SECTIONS`, here, in `effective-policy.ts`, in
   * `dist/services/policyRegistry.js:73` and in `dialplan_service.py:1781` on 181
   * (read 21 Sep 2026). Putting retention and the PIN policy inside that existing
   * section means no seventh section has to be added to four lists on two hosts.
   *
   * THE PATHS BELOW ARE NORMALISED NAMES, NOT STORAGE PATHS. Each of these four
   * is stored somewhere different at each level — the company PIN minimum lives
   * at `company_policies.voicemail.min_pin_length`, the office one in the
   * `voicemail_pin` policy row, retention at `company_policies.data_retention
   * .voicemails`. `voicemail-cascade.ts` reads each level from where it really
   * is and hands the resolver one common shape. That normaliser is the ONLY
   * place that knows the storage, which is the point. */

  voicemail_pin_policy: definition(
    'voicemail_pin_policy',
    'the voicemail PIN rule',
    /* No person level on purpose: the admin sets the RULE, the person sets the
       PIN. A person holding their own minimum length would be no minimum. */
    ['company', 'office'],
    'voicemail_pin',
    [],
    {
      /* TWO HOMES AT THE COMPANY, and the live one is not the obvious one. The
         minimum that is actually enforced today sits under `company_policies`,
         nowhere near the `voicemail_pin` node that holds everything else about
         voicemail. Two readers on 181 go straight to it and neither consults a
         cascade: VoicemailPinPolicy.js:57 and dialplan_service.py:1912. */
      homes: [
        {
          level: 'company',
          store: 'company_settings / user_template "Company Default"',
          path: 'company_policies.voicemail.min_pin_length',
          writer: 'Company › Policies › Voicemail policy (POST /api/tenant/user/company-settings/save)',
        },
        {
          level: 'company',
          store: 'company_settings / user_template "Company Default"',
          path: 'voicemail_pin.pin_policy',
          writer: 'Company › Ringing & voicemail (C10; not deployed)',
        },
        {
          level: 'office',
          store: 'site_policy_sections',
          path: "section 'voicemail_pin' → pin_policy",
          writer: 'Office policy (POST /api/site/policy/save; C10 fields not deployed)',
        },
      ],
    },
  ),
  voicemail_to_email: definition(
    'voicemail_to_email',
    'emailing a copy of a voicemail',
    ['company', 'office', 'person'],
    'voicemail_pin',
    [{ column: 'settings', path: 'voicemail_notify' }],
    {
      /* `voicemail_notify` is a key of its own rather than a field inside
         `voicemail_pin`, and deliberately so: that block is copied wholesale
         onto a person when an admin sets them up, and forty people provisioned
         from one record would all mail their voicemail to one inbox. The
         comment in company-voicemail.tsx is where that decision is written. */
      homes: [
        {
          level: 'company',
          store: 'company_settings / user_template "Company Default"',
          path: 'voicemail_notify',
          writer: 'Company › Ringing & voicemail (POST /api/tenant/user/company-settings/save)',
        },
        {
          level: 'office',
          store: 'site_policy_sections',
          path: "section 'voicemail_pin' → voicemail_notify",
          writer: 'Office policy (POST /api/site/policy/save; C10 field not deployed)',
        },
        {
          level: 'person',
          store: 'users.settings',
          path: 'voicemail_notify',
          writer: 'POST /api/user/update/:uuid and POST /api/update-user-setting',
        },
      ],
    },
  ),
  voicemail_to_text: definition(
    'voicemail_to_text',
    'the written copy of a voicemail',
    ['company', 'office', 'person'],
    'voicemail_pin',
    [{ column: 'settings', path: 'voicemail_pin.voicemail_to_text' }],
    {
      /* FOUR WRITERS, not three. Besides the two save endpoints and the office
         policy, `newUserSeeds.js` writes this onto a NEW person from the
         company block at creation time, and `voicemail_to_text_chosen` beside
         it is what tells the sender a stored 'NO' was a choice rather than a
         seed. A cascade that ignores the seeding writer reads every new
         person as having opted out. */
      homes: [
        {
          level: 'company',
          store: 'user_template "Company Default"',
          path: 'voicemail_pin.voicemail_to_text',
          writer: 'Company › Ringing & voicemail (POST /api/tenant/user/company-settings/save)',
        },
        {
          level: 'office',
          store: 'site_policy_sections',
          path: "section 'voicemail_pin' → voicemail_to_text",
          writer: 'Office policy (POST /api/site/policy/save) — LIVE key, validated at policyRegistry.js:134',
        },
        {
          level: 'person',
          store: 'users.settings',
          path: 'voicemail_pin.voicemail_to_text',
          writer: 'the shared voicemail dialog, via POST /api/user/update/:uuid and POST /api/update-user-setting',
        },
        {
          level: 'person',
          store: 'users.settings',
          path: 'voicemail_pin.voicemail_to_text_chosen',
          writer: 'the same dialog — the flag that distinguishes a choice from a seed',
        },
        {
          level: 'person',
          store: 'users.settings',
          path: 'voicemail_pin.voicemail_to_text',
          writer: 'newUserSeeds.js, at person creation, from the company block',
        },
      ],
    },
  ),
  /* Retention is the one with a fourth level — a department or contact centre
     sits between the office and the person. The deployed three-tier resolvers
     cannot carry it, so `resolveVoicemailRetention` interposes that one level
     around this row rather than a fourth copy of the cascade being written. */
  voicemail_retention: definition(
    'voicemail_retention',
    'how long a voicemail is kept',
    ['company', 'office', 'person'],
    'voicemail_pin',
    [{ column: 'settings', path: 'voicemail_pin.retention' }],
    {
      /* THE LIVE HOME IS UNDER `company_policies`, and it is the only one
         anything reads today: RetentionSweepService.js:90 and :116 on 181. The
         four levels below it are C10's and none of them is deployed. The
         GROUP level has no row in this table at all, because the table has
         three levels and a department is a fourth — `voicemail-retention.ts`
         interposes it and says so. Its home is listed here anyway, because the
         point of this field is that no home goes unlisted. */
      homes: [
        {
          level: 'company',
          store: 'company_settings section company_policies',
          path: 'company_policies.data_retention.voicemails',
          writer: 'Company › Policies › Data retention (POST /api/tenant/user/company-settings/save) — the LIVE key the nightly sweep reads',
        },
        {
          level: 'company',
          store: 'company_settings / user_template "Company Default"',
          path: 'voicemail_pin.retention',
          writer: 'Company › Ringing & voicemail (C10; not deployed)',
        },
        {
          level: 'office',
          store: 'site_policy_sections',
          path: "section 'voicemail_pin' → retention",
          writer: 'Office policy (POST /api/site/policy/save; C10 field not deployed)',
        },
        {
          level: 'person',
          store: 'users.settings',
          path: 'voicemail_pin.retention',
          writer: 'POST /api/user/update/:uuid and POST /api/update-user-setting',
        },
        {
          /* Not a level this table has. Recorded so it is not a home nobody
             listed; `resolveVoicemailRetention` is what reads it. */
          level: 'office',
          store: 'ring_groups (tenant DB) — the DEPARTMENT level, between office and person',
          path: 'settings.voicemail.retention',
          writer: 'the department editor (POST /api/tenant/department/upsert/:uuid?)',
        },
      ],
    },
  ),
};

export const FEATURE_KEYS = Object.keys(SETTING_FEATURES);

export const featureFor = (key: string): SettingFeature | null =>
  Object.prototype.hasOwnProperty.call(SETTING_FEATURES, key) ? SETTING_FEATURES[key] : null;

/** Whether a level may set this feature at all. */
export const levelMaySet = (key: string, level: SettingLevel): boolean =>
  featureFor(key)?.levels.includes(level) === true;

/** Whether this feature can be made read-only by anybody. */
export const isLockable = (key: string): boolean => featureFor(key)?.lockable === true;

/** Every column a person's value for this feature can arrive in. */
export const personColumnsFor = (key: string): PersonColumn[] =>
  Array.from(new Set((featureFor(key)?.personPaths ?? []).map((p) => p.column)));

/** The features any value in this column could belong to. */
export const featuresInColumn = (column: PersonColumn): SettingFeature[] =>
  FEATURE_KEYS.map((key) => SETTING_FEATURES[key]).filter((feature) =>
    feature.personPaths.some((p) => p.column === column),
  );

/* ---- Pinned to the two lists that already existed ------------------------ */

/**
 * Every key in `POLICY_FIELDS` has a row here, and every mirrored row's
 * `settings`-column path is the one `RULE_NODE_PATHS` already uses.
 *
 * Checked rather than asserted: a table that agrees with nothing is a fifth
 * hand-kept list, which is the disease rather than the cure.
 */
export const featureTableDrift = (): string[] => {
  const problems: string[] = [];
  (Object.keys(POLICY_FIELDS) as PolicyField[]).forEach((field) => {
    const feature = featureFor(field);
    if (!feature) {
      problems.push(`${field} is governed by POLICY_FIELDS and has no feature row`);
      return;
    }
    const settingsPath = feature.personPaths.find((p) => p.column === 'settings')?.path;
    if (settingsPath !== RULE_NODE_PATHS[field]) {
      problems.push(
        `${field} settings path is "${settingsPath}", but RULE_NODE_PATHS says "${RULE_NODE_PATHS[field]}"`,
      );
    }
    if (!feature.levels.includes('company')) {
      problems.push(`${field} is a company rule and its feature row does not list the company level`);
    }
  });
  return problems;
};
