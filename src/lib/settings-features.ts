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

/** A person's record column a governed value can land in.
 *
 * The first four are what `POST /api/update-user-setting` accepts
 * (AuthValidator.js:206-216). `caller_id` is a DEDICATED COLUMN, not one of
 * them: `POST /api/user/update/:uuid?` takes it as a plain body field and
 * `AuthController.js:4080-4095` writes it out of the same save that writes
 * `call_forwarding.outgoing_calls.default_caller_id`. Leaving it off this list
 * is exactly the omission the audit named — a governed value with a second home
 * the table does not list.
 */
export type PersonColumn =
  | 'settings'
  | 'call_forwarding'
  | 'greetings'
  | 'notification_settings'
  | 'caller_id';

/**
 * How the lock decision compares one home of a governed value.
 *
 *   material  project it into the SETTINGS shape at `settingsPath` and let
 *             `lockedFieldViolations` compare it, which is the only comparison
 *             that understands a rule's material value.
 *   leaf      compare the raw value at this path, because the settings material
 *             reader does not read it. `display_number`'s caller id is the case:
 *             `materialDisplayNumber` reads masking, incoming and
 *             show_number_if_blocked and nothing else, so a projected caller id
 *             would be invisible to it.
 *   slot      a greeting recording, compared by `greetingSlotViolations` against
 *             the company's own greetings record. Projecting it would be worse
 *             than useless: the voicemail slot's `value` would land on
 *             `settings.voicemail_pin.value` and read as a changed PIN.
 */
export type PersonPathCompare = 'material' | 'leaf' | 'slot';

/** One home of one governed value on a person's record. */
export interface PersonPath {
  /** The column it lands in. */
  column: PersonColumn;
  /** Dotted path inside that column. '' means the whole column. */
  path: string;
  /**
   * Where this value belongs in the SETTINGS shape, for the lock comparison.
   * Null when `compare` is not 'material'.
   *
   * This is the D-1 fix. The table used to hang every non-settings location at
   * the feature's settings ROOT, so a closed-hours destination arrived where
   * the week schedule belongs and only a change of destination TYPE was ever
   * seen as a change.
   */
  settingsPath: string | null;
  /** Which comparison decides whether this home changed. */
  compare: PersonPathCompare;
}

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
  /** EVERY place a value for it sits on the PERSON's record. */
  personPaths: PersonPath[];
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

/* A settings-column home: it already IS the shape, so it projects to itself. */
const inSettings = (path: string): PersonPath => ({
  column: 'settings',
  path,
  settingsPath: path,
  compare: 'material',
});

/* `definition` mirrors the live registry's own helper so the two read alike. */
const definition = (
  key: string,
  noun: string,
  levels: SettingLevel[],
  officeSection: string | null,
  personPaths: PersonPath[],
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
    inSettings('voicemail_pin'),
    /* The recording, not the PIN. Compared as a SLOT against the company's
       greetings record, the way the switch reads it (greeting_file_for). */
    { column: 'greetings', path: 'voicemail', settingsPath: null, compare: 'slot' },
  ]),
  recording: definition('recording', 'call recording', ['company', 'office', 'person'], 'recording', [
    inSettings('recording'),
  ]),
  transcription: definition('transcription', 'automatic transcription', ['company', 'office', 'person'], 'transcription', [
    inSettings('transcription'),
  ]),
  ai_call_monitoring: definition('ai_call_monitoring', 'AI call monitoring', ['company', 'office', 'person'], 'ai_call_monitoring', [
    inSettings('ai_call_monitoring'),
  ]),
  /* THREE homes, and the audit found the table listing one. My Phone and the
     People drawer both save the Default Caller ID, and that one save writes
     `call_forwarding.outgoing_calls.default_caller_id` AND `users.caller_id`
     (AuthController.js:4080-4095 on 181). Both are leaf comparisons because
     `materialDisplayNumber` reads neither. */
  display_number: definition('display_number', 'the number people show', ['company', 'office', 'person'], 'display_number', [
    inSettings('display_number'),
    {
      column: 'call_forwarding',
      path: 'outgoing_calls.default_caller_id',
      settingsPath: null,
      compare: 'leaf',
    },
    { column: 'caller_id', path: '', settingsPath: null, compare: 'leaf' },
  ]),
  business_hours: definition('business_hours', 'opening hours', ['company', 'office', 'person'], 'operational_hours', [
    inSettings('operational_hours'),
    /* The second door, hung at its FULL settings path. `materialBusinessHours`
       reads `node.closed_hour_action`, so a node hung at `operational_hours`
       was read as the hours type and the week schedule instead. */
    {
      column: 'call_forwarding',
      path: 'incoming_calls.closed_hour_action',
      settingsPath: 'operational_hours.closed_hour_action',
      compare: 'material',
    },
  ]),
  /* An office schedule belongs to `site_policy_sections`, but the office clock
     belongs to `sites.timezone`, so the registry gives `regional` no office
     section. Transcribed, not decided here. */
  regional: definition('regional', 'country and time zone', ['company', 'person'], null, [
    inSettings('operational_hours.regional'),
  ]),
  /* A company may lock the EDITING of a role and never assign one, which is why
     `inherit_value` is false in the deployed registry too. */
  role: definition('role', 'the role', ['company', 'person'], null, [inSettings('role')], {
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
    [inSettings('international_calling')],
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
    [inSettings('voicemail_notify')],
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
    [inSettings('voicemail_pin.voicemail_to_text')],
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
    [inSettings('voicemail_pin.retention')],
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
  /* ---- CA-B6: supervisor barge, recording refinements and transfer scope --
   *
   * Five rows, 24 Sep 2026. NOT in the deployed registry (REGISTRY_VERSION 4
   * knows nothing of them) and NOT READ BY ANYTHING today - unlike the C10 rows
   * above, which the switch or default-api already resolve for other reasons,
   * these five have no live consumer at all yet. See company-supervision-
   * policy.ts's ENFORCEMENT table: a screen must not present one as a working
   * control until its own row there says 'live'.
   *
   * `effective_recording_policy()` and its siblings on 181 read a company/office/
   * person rule by SECTION NAME through `effective_policy_node(db_name,
   * company_uuid, site_uuid, section, user_node)` - the same generic function for
   * "recording", "display_number" and "operational_hours" alike
   * (dialplan_service.py:1988, read 23 Sep 2026). So a top-level settings key
   * named for the field, exactly like the eight above, is what a future reader
   * would ask for; nothing new has to be invented on the switch side to make
   * these readable, only a caller that asks.
   *
   * No office level is declared for any of them: `OFFICE_POLICY_SECTIONS` is the
   * deployed list of `site_policy_sections` rows a server will accept, and none
   * of these five has a row there. Declaring `office` in `levels` before that
   * exists would let this table promise an office admin a control the server
   * has nowhere to save. Person is left out for the same reason as
   * `voicemail_pin_policy`: these are policy DECISIONS about a call, not a
   * personal preference, and nothing on this platform lets a person override
   * them. */
  barge_announce: definition(
    'barge_announce',
    'whether a supervisor barge announces itself to the call',
    ['company'],
    null,
    [],
    {
      homes: [
        {
          level: 'company',
          store: 'company_settings / user_template "Company Default"',
          path: 'barge_announce.value',
          writer: 'Company › Call supervision policy (CA-B6; enforcement: none)',
        },
      ],
    },
  ),
  recording_direction: definition(
    'recording_direction',
    'which direction of a call the company records',
    ['company'],
    null,
    [],
    {
      homes: [
        {
          level: 'company',
          store: 'company_settings / user_template "Company Default"',
          path: 'recording_direction.value',
          writer: 'Company › Call supervision policy (CA-B6; enforcement: none)',
        },
      ],
    },
  ),
  /* Registry-only: no on-call pause control exists on this platform yet, so
     nothing renders this even as a disabled row. See supervisionFieldRenderMode
     in company-supervision-policy.ts. */
  recording_pause_allowed: definition(
    'recording_pause_allowed',
    'whether a person may pause their own recording',
    ['company'],
    null,
    [],
    {
      homes: [
        {
          level: 'company',
          store: 'company_settings / user_template "Company Default"',
          path: 'recording_pause_allowed.value',
          writer: 'Company › Call supervision policy (CA-B6; registry-only, not rendered)',
        },
      ],
    },
  ),
  recording_on_conference: definition(
    'recording_on_conference',
    'what happens to a recording when a conference changes',
    ['company'],
    null,
    [],
    {
      homes: [
        {
          level: 'company',
          store: 'company_settings / user_template "Company Default"',
          path: 'recording_on_conference.value',
          writer: 'Company › Call supervision policy (CA-B6; enforcement: none)',
        },
      ],
    },
  ),
  /* Single-level on purpose: this field does not cascade a VALUE, it chooses
     which existing rule (transfers.allow_external, company-wide today) governs
     external transfers - company-wide, or resolved per office. Not lockable,
     the same reasoning as `international_calling`: one level has nothing to be
     locked against. */
  external_transfer_scope: definition(
    'external_transfer_scope',
    'whether external-transfer permission is decided company-wide or per office',
    ['company'],
    null,
    [],
    {
      lockable: false,
      homes: [
        {
          level: 'company',
          store: 'company_settings / user_template "Company Default"',
          path: 'external_transfer_scope.value',
          writer: 'Company › Call supervision policy (CA-B6; enforcement: none)',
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

/** Every governed home in one column, with the feature it belongs to. */
export const pathsInColumn = (column: PersonColumn): (PersonPath & { key: string })[] =>
  FEATURE_KEYS.flatMap((key) =>
    SETTING_FEATURES[key].personPaths
      .filter((p) => p.column === column)
      .map((p) => ({ ...p, key })),
  );

/* ---- Who writes a person's record, and what stands between them and a lock -- */

/**
 * WHAT A GUARD MEANS HERE.
 *
 *   lock-middleware  the request passes `CompanyPolicyLock`, which refuses a
 *                    locked change with 403 before the controller runs.
 *   policy-read      no middleware; the writer reads the policy itself and
 *                    records what it did. Used by admin actions that are
 *                    ALLOWED to overwrite a locked value but must not do it
 *                    silently.
 *   policy-refusal   no middleware; the writer reads the policy itself and
 *                    REFUSES, with the same 403 and the same `locked_fields`
 *                    body `CompanyPolicyLock` sends. This is the PERSON case,
 *                    and it needed its own word: a person changing their own
 *                    governed value is exactly who a lock is against, so an
 *                    audit entry is the wrong answer and `policy-read` would
 *                    have said the wrong thing. The decision itself is not a
 *                    second opinion — `governedFieldGuard` asks the two policy
 *                    services the middleware asks, so it refuses exactly when
 *                    the middleware would.
 *   not-governed     the writer cannot reach a governed path at all, and
 *                    `confinedTo` says which paths it does write so that claim
 *                    is checkable rather than asserted.
 *   admin-audited    an ADMIN or SYSTEM action that is ALLOWED to change a
 *                    governed value - assigning, releasing, importing, removing
 *                    - routed through `governedWriteGuard` by C6, so it records
 *                    an audit entry when a lock was in force and the value
 *                    really moved, and re-resolves the default when it clears
 *                    the value instead of leaving the person showing nothing.
 *   dead             it CAN reach a governed home and CANNOT BE REACHED ITSELF.
 *                    `deadEvidence` carries the grep and its control, because
 *                    "nothing imports it" is exactly the kind of zero that
 *                    proves nothing on its own.
 *   unaudited        it CAN reach a governed home and has none of the above.
 *                    This is the DEFECT category. It is kept in the union so a
 *                    new door can be declared honestly the moment it is found.
 *                    `tests/settings-features-test.cjs` pins WHICH rows carry
 *                    it, by name, so the known-open set stays visible and a new
 *                    one still fails the gate.
 *
 * C5 left nine writers `unaudited`. C6 re-ran the sweep, found five more the
 * first grep shape could not see, and closed or classified all of them — and
 * the RE-AUDIT then found three the C6 re-run had missed as well, because that
 * re-run still read the payload from the line the call opens on. A third sweep
 * on that shape (`…/c6-governed-writers/live/user-record-writers-r1.json`,
 * 181, 21 Sep 16:41 UTC) found ten writers, of which five were left open.
 *
 * THOSE FIVE ARE NOW CLOSED (`…/c6b-governed-writers-final/`), and a FOURTH
 * sweep found a sixth door none of the three earlier ones could see.
 *
 * The fourth sweep (`…/c6b-governed-writers-final/live/user-record-writers-r2
 * .json`, 181, 21 Sep 2026) is the first that does not grep for a call shape.
 * All three earlier sweeps described what a write LOOKS like and then searched
 * for that description, which is a guess about the code dressed up as a search;
 * each one was defeated by a payload sitting somewhere it had not imagined.
 * R-2 never matches a payload. It finds every file that BINDS the User model,
 * then every write VERB on that binding whatever follows it, then raw SQL
 * across line breaks, then the two company-level stores, then every cron and
 * worker, then every other service on the host holding credentials for the same
 * database. Its method is written up so it can be re-run rather than trusted.
 *
 * It found `person-delete-routing-clear` — a raw `UPDATE users SET
 * call_forwarding` at `UserController.js:881` whose verb and table name are on
 * DIFFERENT LINES, which is precisely why three sweeps missed it. It writes the
 * second declared home of `business_hours`. It was recorded `unaudited` and
 * NAMED first, because closing it meant changing a module another lane had
 * already delivered, and an honest open row beats a guessed clearance. It was
 * then closed on an explicit instruction, additively — the sweep file records
 * both states in order rather than only today's answer.
 *
 * So: the phrase "and no more" still does not appear in this file. Four sweeps
 * have now each believed they were complete, and the fourth found something the
 * other three could not. What has changed is that the fourth one's population
 * is structural rather than a guess, so the next sweep can argue with the
 * METHOD instead of adding one more shape to a list.
 */
export type WriterGuard =
  | 'lock-middleware'
  | 'policy-read'
  | 'policy-refusal'
  | 'admin-audited'
  | 'not-governed'
  | 'dead'
  | 'unaudited';

export interface SettingWriter {
  /** How the code names it, for a test failure that points somewhere. */
  id: string;
  /** The route or call site, as read on 181. */
  where: string;
  /** Which of the person's columns this writer can replace. */
  columns: PersonColumn[];
  /** What stands between it and a locked value. */
  guard: WriterGuard;
  /**
   * For a `not-governed` writer only: the exact `column:path` pairs it writes.
   * This is what makes "not governed" checkable instead of asserted — every one
   * of them must fail to match any feature's home.
   */
  confinedTo?: string[];
  /**
   * For a `dead` writer only: the grep that found no importer, and the control
   * that proves the grep works. A zero with no control is not evidence.
   */
  deadEvidence?: { grep: string; result: string; control: string };
  /** Why, in one line. */
  note: string;
}

/**
 * EVERY writer of a person's record that this platform has, as read out of
 * `/var/www/prod/default-api/dist` on 181 on 21 September 2026.
 *
 * This list is the other half of "the table is the single source of truth". A
 * table of homes with no table of writers still lets a value in through a door
 * nobody listed — which is the shape of every defect in the C5 audit.
 * `tests/settings-features-test.cjs` checks this list against the writer inventory in
 * `backend-patches/default-api/c5-settings-resolver/live/` grepped off 181 and fails when
 * a writer can reach a governed column with `guard: 'not-governed'`.
 */
export const SETTING_WRITERS: SettingWriter[] = [
  {
    id: 'update-user-setting',
    where: 'POST /api/update-user-setting (authRoute.js:104)',
    columns: ['settings', 'call_forwarding', 'greetings', 'notification_settings'],
    guard: 'lock-middleware',
    note: 'One {key,value} column per call. All four keys judged since C5.',
  },
  {
    id: 'user-update',
    where: 'POST /api/user/update/:uuid? (userRoute.js:52, UserController.js:1470)',
    columns: ['settings', 'call_forwarding', 'greetings', 'caller_id'],
    guard: 'lock-middleware',
    note: 'Plain body fields, not {key,value}. Every governed column in the body is judged.',
  },
  {
    id: 'profile-self',
    where: 'POST /api/user/update (no uuid) — the same route, editing yourself',
    columns: ['settings', 'call_forwarding', 'greetings', 'caller_id'],
    guard: 'lock-middleware',
    note: 'userRoute.js:51 — "No uuid means myself". Same middleware, same judgement.',
  },
  {
    id: 'number-assignment',
    where: 'DidController.js:258 assignPoolNumberToPerson',
    columns: ['call_forwarding', 'caller_id'],
    guard: 'policy-read',
    note: 'Admin action. Allowed to set the caller id, and must say so when a lock was in force.',
  },
  /* THE NINE C5 LEFT OPEN, PLUS THE FIVE THE FIRST SWEEP COULD NOT SEE.
     C5's grep was anchored on `User.update({` with an object LITERAL, which
     cannot see a write whose argument is a variable, a differently-numbered
     import binding, a bulkCreate, or raw SQL. All four shapes exist. The
     re-run is `backend-patches/default-api/c6-governed-writers/live/
     user-record-writers-c6.json` and every row below is classified from it. */
  {
    id: 'did-unassign-caller-id',
    where: 'DidController.js:109 unassignDidNumber (reached from :995 and :1046)',
    columns: ['caller_id', 'call_forwarding'],
    guard: 'admin-audited',
    note: 'The writer C5 never saw: it writes BOTH homes through a variable. It re-resolved already; C6 made it say so.',
  },
  {
    id: 'did-create-caller-id',
    where: 'DidController.js:663',
    columns: ['caller_id', 'call_forwarding'],
    guard: 'admin-audited',
    note: 'A bought number becomes the displayed number. C6 writes the second home too and records a locked override.',
  },
  {
    id: 'did-assign-caller-id',
    where: 'DidController.js:805',
    columns: ['caller_id', 'call_forwarding'],
    guard: 'admin-audited',
    note: 'An ordered number becomes the displayed number. Same two homes, same record.',
  },
  {
    id: 'did-release-caller-id',
    where: 'DidController.js:883',
    columns: ['caller_id', 'call_forwarding'],
    guard: 'admin-audited',
    note: 'Release. C6 scopes it to the company, re-resolves a number the person still holds, and records the override.',
  },
  {
    id: 'did-release-caller-id-2',
    where: 'DidController.js:1091',
    columns: ['caller_id', 'call_forwarding'],
    guard: 'admin-audited',
    note: 'The routing-removal path. Identical treatment.',
  },
  {
    id: 'didww-own-create-caller-id',
    where: 'DidwwControllerOwn.js:1236',
    columns: ['caller_id', 'call_forwarding'],
    guard: 'admin-audited',
    note: 'An included number is assigned when the displayed number is stale.',
  },
  {
    id: 'didww-own-release-caller-id',
    where: 'DidwwControllerOwn.js:1454',
    columns: ['caller_id', 'call_forwarding'],
    guard: 'admin-audited',
    note: 'The DID update above it was company-scoped and this was not. C6 scopes it to the same company.',
  },
  {
    id: 'didww-release-caller-id',
    where: 'DidwwController.js:506',
    columns: ['caller_id', 'call_forwarding'],
    guard: 'admin-audited',
    note: 'Provider release. Scoped, re-resolved and recorded.',
  },
  {
    id: 'person-removal',
    where: 'DeletedUserService.js:67',
    columns: ['caller_id'],
    guard: 'admin-audited',
    note: 'The person is gone, so nothing is re-resolved and nothing is refused — but a locked override is recorded.',
  },
  /* RE-AUDIT R-1. TWO MORE DOORS THAT NEITHER SWEEP SAW.
     C5's grep could not follow a payload built into a variable; C6's re-run
     enumerated every binding but still worked from `User_1.default.update({`
     with the payload on the SAME line, and both of these put `caller_id: null`
     on the line after. The re-auditor's wider sweep found them, and this lane
     re-read both off 181 on 21 Sep 2026 at 16:41 UTC. They write BOTH declared
     homes of `display_number` in one statement, and neither had a policy read,
     an audit entry or a middleware. `backend-patches/default-api/
     c6-governed-writers/live/user-record-writers-r1.json` is the re-read and
     every claim below is checkable from it. */
  {
    id: 'common-helper-release',
    where: 'CommonHelper.js:2426 releaseDidForwarding (declared :2374)',
    columns: ['caller_id', 'call_forwarding'],
    guard: 'admin-audited',
    note: 'Reached from PaymentController:1088, DidController:1312 and CronController:841 — two of the three have no admin behind them.',
  },
  {
    id: 'cron-purge-release',
    where: 'CronController.js:926 releaseDidForwardingForPurge (declared :878, reached only from :1060)',
    columns: ['caller_id', 'call_forwarding'],
    guard: 'admin-audited',
    note: 'A cron: no request, no actor. The guard builds a system actor from the person’s own company so there is something to audit against.',
  },
  {
    id: 'user-add-member-settings',
    where: 'UserController.js:1333 addMember — POST /api/user/add-member (userRoute.js:49)',
    columns: ['settings'],
    guard: 'admin-audited',
    note: 'CREATION. :1331 runs CompanyPolicyService.seedNewUserSettings over the blob first, so the company rules are applied before it lands.',
  },
  /* THE FIVE R-1 LEFT OPEN, NOW CLOSED (`…/c6b-governed-writers-final/`).
     Two of them turned out not to be the class R-1 and the brief assumed. The
     live bytes of `setDefaultDid` take the uuid from the TOKEN and already
     check the DID is the caller's, so it is a person editing their own value
     rather than an admin side effect — and the answer for a person is a
     refusal, not an audit entry. `buyVirtualDid` is bound to its token by
     `signupPurchaseAuth` (SignupTokenAuth.js:94-107) and confined by its own
     `existingDid` refusal to a company that has never held a number, so it is
     a first-number creation path. Both differences are recorded here rather
     than smoothed over. */
  {
    id: 'user-update-caller-id',
    where: 'UserController.js:2463 updateCallerId — POST /api/user/update-caller-id (userRoute.js:67)',
    columns: ['caller_id', 'call_forwarding'],
    guard: 'policy-refusal',
    note: 'The widest of the five, and self-only: 403 with locked_fields when locked, and it now asks whether the number is yours.',
  },
  {
    id: 'did-set-default',
    where: 'DidController.js:1124 setDefaultDid — POST /api/did/set-default-did (didRoute.js:49)',
    columns: ['caller_id', 'call_forwarding'],
    guard: 'policy-refusal',
    note: 'A person setting their OWN displayed number, not an admin side effect. It wrote one home of two; it now writes both.',
  },
  {
    id: 'did-buy-virtual',
    where: 'DidController.js:1921 buyVirtualDid — POST /api/did/buy-virtual-did (didRoute.js:42)',
    columns: ['caller_id', 'settings', 'call_forwarding'],
    guard: 'admin-audited',
    note: 'A first-number purchase. Never refused after a carrier order, but the company rules now seed the generated blob and a locked number is kept.',
  },
  {
    id: 'user-status-call-forwarding',
    where: 'UserController.js:2423 updateUserStatus — POST /api/user/update-status (userRoute.js:66)',
    columns: ['call_forwarding'],
    guard: 'not-governed',
    confinedTo: ['call_forwarding:status'],
    note: 'It rewrites the whole column; the governed sub-paths are re-imposed from a fresh read, so the confinement is true by construction.',
  },
  {
    id: 'user-bulk-role-settings',
    where: 'UserController.js:2320 assignBulkRoleToUser — POST /api/user/assign-role-bulk-users (userRoute.js:55)',
    columns: ['settings'],
    guard: 'admin-audited',
    note: 'It moves settings.role and nothing else. Every other governed value the person holds is re-imposed, and one entry per run carries the counts.',
  },
  /* R-2. THE FOURTH SWEEP'S OWN FINDING, NOW CLOSED.
     A raw `UPDATE users SET call_forwarding` whose verb and table name sit on
     different lines, inside a template literal, inside a transaction — which is
     exactly why C5, C6 and R-1 all missed it. It writes the second declared
     home of `business_hours`: removalRouting.js:183-185 rewrites
     `incoming_calls.closed_hour_action` to the colleague's own voicemail when
     it pointed at the person being removed.

     THE WRITE IS RIGHT AND IS NOT TOUCHED. Removing somebody has to be able to
     re-point routing that named them, or the company is left ringing a person
     who is gone. It is admin-only and company-scoped. What was wrong was the
     SILENCE when the rule is locked, and that is what `noteRoutingRewrite`
     fixes — added to `governedWriteGuard` ADDITIVELY, as a new export that
     takes the lock ANSWER rather than reading one, so nothing that module
     already exported changed and its own suite passes untouched.

     Closed by `…/c6b-governed-writers-final/patchers/
     patch_c6b_person_delete_routing.py`, which chains after C7. */
  {
    id: 'person-delete-routing-clear',
    where: 'UserController.js:881 delete (declared :756) — DELETE /api/user/delete/:uuid (userRoute.js:43)',
    columns: ['call_forwarding'],
    guard: 'admin-audited',
    note: 'Removing a person re-points a colleague’s closed-hours action. Allowed and never refused, but a locked business_hours rule is now recorded.',
  },
  {
    id: 'did-buy-virtual-old',
    where: 'DidController.js:1698 buyVirtualDidOLD (declared :1517)',
    columns: ['caller_id'],
    guard: 'dead',
    deadEvidence: {
      grep: 'grep -rn buyVirtualDidOLD --include=*.js . on 181',
      result: 'six hits, every one inside the method’s own body — the declaration and five of its own console messages',
      control: 'grep -c "buyVirtualDid\\b" routers/didRoute.js returns 2 for the live twin, so the zero for the OLD spelling is real',
    },
    note: 'Unreachable.',
  },
  {
    id: 'crm-socket-status',
    where: 'CRMController.js:801 (top level, not controllers/CRM/)',
    columns: ['call_forwarding'],
    guard: 'dead',
    deadEvidence: {
      grep: 'the same grep as crm-delete-caller-id — one file, so one answer',
      result: 'no importer of controllers/CRMController.js anywhere in the dist',
      control: 'the same grep finds routers/crmRoute.js:8 requiring the CRM/ spelling, so the zero is real',
    },
    note: 'A THIRD writer in the dead file the other two rows name. Unreachable.',
  },
  /* DEAD. `controllers/CRMController.js` is a different file from the
     `controllers/CRM/CRMController.js` the router imports, and nothing imports
     it at all. C5 declared the first of these `unaudited`, one category too
     severe; the second was never listed. */
  {
    id: 'crm-delete-caller-id',
    where: 'CRMController.js:259 (top level, not controllers/CRM/)',
    columns: ['caller_id'],
    guard: 'dead',
    deadEvidence: {
      grep: 'grep -rnoE \'require\\("[^"]*CRMController"\\)\' --include=*.js . on 181',
      result: 'one hit: routers/crmRoute.js:8 requires "../controllers/CRM/CRMController" — a different file',
      control: 'the same grep finds that subdirectory file\u2019s importer, so a zero here is a real zero',
    },
    note: 'Unreachable. Cleared caller_id immediately before User.destroy.',
  },
  {
    id: 'crm-update-person',
    where: 'CRMController.js:406 (top level, not controllers/CRM/)',
    columns: ['settings', 'caller_id'],
    guard: 'dead',
    deadEvidence: {
      grep: 'the same grep as crm-delete-caller-id — one file, so one answer',
      result: 'no importer of controllers/CRMController.js anywhere in the dist',
      control: 'grep -rn "controllers/CRMController" excluding the file itself exits 1, while the CRM/ spelling exits 0',
    },
    note: 'Unreachable. Builds obj["settings"] and obj["caller_id"] and writes them.',
  },
  /* THE CONTRADICTION R-1 NAMED, RESOLVED FROM THE LIVE BYTES.
     This row used to say, flatly, that starter settings are saved through
     `user-update` and therefore inherit its refusal. R-1 called that a
     contradiction with `user-bulk-role-settings`, which writes `settings`
     directly. Reading both: the row was right about the WEBSITE and silent
     about the server. `withStarterSettings` and `offerStarterOnRoleChange` in
     `src/lib/role-templates.ts` do save through `POST /api/user/update/:uuid?`,
     which carries `CompanyPolicyLock` — but `POST /api/user/assign-role-bulk
     -users` does not go anywhere near that route, and the live server applies
     NO template at all: the only settings key it moves is `role`, which the
     deployed middleware refuses to enforce anyway (`.filter(field => field !==
     "role")`, twice in CompanyPolicyLock.js). So the two rows do not contradict
     each other once each says which half it is about, and that is what they
     now say. */
  {
    id: 'role-starter-template',
    where: 'Add person / role change — withStarterSettings and offerStarterOnRoleChange, src/lib/role-templates.ts',
    columns: ['settings'],
    guard: 'lock-middleware',
    note: 'THE WEBSITE HALF ONLY. It saves through user-update, so the same refusal applies. The server half is user-bulk-role-settings, which applies no template.',
  },
  {
    id: 'bulk-import',
    where: 'Add people in bulk — the same POST per row',
    columns: ['settings', 'call_forwarding', 'caller_id'],
    guard: 'lock-middleware',
    note: 'Editing existing people in bulk is one user-update per row, so the same refusal applies.',
  },
  {
    id: 'bulk-create',
    where: 'UserController.js:1269 User.bulkCreate(values)',
    columns: ['settings', 'call_forwarding'],
    guard: 'admin-audited',
    note: 'CREATION, not an overwrite: there is no stored person value for a lock to protect, and the company rules are applied by the seeder.',
  },
  {
    id: 'profile-self-write',
    where: 'ProfileSelfService.js:192 — raw `update users set`',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: 'The one writer no ORM grep can see. Confined to the five CENTRAL_PROFILE_FIELDS, none of them a governed column.',
  },
  {
    id: 'scim-email',
    where: 'ScimService.js:127 User.update(fields)',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: '`fields` only ever holds email (ScimService.js:118-126). Names go through ProfileSelfService instead.',
  },
  {
    id: 'company-member-status',
    where: 'Admin/CompanyController.js:880 and :890',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: '`updated_data` is only ever a status, a plan status or a plan block. No governed column.',
  },
  {
    id: 'low-balance-email-flag',
    where: 'Stripe/PaymentController.js:64 and CronController.js:765',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: 'Instance-style `user.update({ low_balance_settings })`. Listed so the instance-style shape is on the record as looked at.',
  },
  {
    id: 'scim',
    where: 'ScimService.js:110',
    columns: ['settings'],
    guard: 'not-governed',
    confinedTo: ['settings:scim_external_id'],
    note: 'Writes one key, which no feature row claims.',
  },
  {
    id: 'admin-scope',
    where: 'AdminScopeService.js:347',
    columns: ['settings'],
    guard: 'not-governed',
    confinedTo: ['settings:admin_scope'],
    note: 'Writes one key, which no feature row claims.',
  },
  {
    id: 'notification-settings',
    where: 'PUT /api/user/update-settings/ (UserController.js:1608)',
    columns: ['notification_settings'],
    guard: 'not-governed',
    confinedTo: ['notification_settings:'],
    note: 'No feature row lists notification_settings, so nothing governed can arrive here.',
  },
  {
    id: 'tenant-api-greeting',
    where: 'tenant-api /greeting/* endpoints',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: 'IVR and queue media files. Never touches users.greetings.',
  },
  /* R-2. EVERYTHING ELSE THE STRUCTURAL SWEEP FOUND.
     None of these is a defect. They are here because the population R-2
     enumerated is "every write verb on a User binding, whatever the payload",
     and a row that is absent from this table is indistinguishable from a row
     nobody looked at. `…/c6b-governed-writers-final/live/user-record-writers
     -r2.json` carries each one's evidence. */
  {
    id: 'auth-signup-create',
    where: 'AuthController.js:319, :1572, :1957 and :3440 — User.create at sign-up',
    columns: ['settings', 'call_forwarding', 'caller_id'],
    guard: 'admin-audited',
    note: 'CREATION, and at sign-up there is not yet a company policy for a lock to protect.',
  },
  {
    id: 'admin-portal-create-person',
    where: 'Admin/UserController.js:113 and Admin/CompanyController.js:1071 — User.create',
    columns: ['settings', 'call_forwarding'],
    guard: 'admin-audited',
    note: 'CREATION from the internal admin portal. Same reasoning as bulk-create.',
  },
  {
    id: 'user-auto-recharge',
    where: 'UserController.js:2218 — POST /api/user/update-auto-recharge-settings (userRoute.js:53)',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: 'Writes users.auto_recharge_setting only, self-only. No feature row claims it.',
  },
  {
    id: 'user-low-balance-settings',
    where: 'UserController.js:2235 — POST /api/user/update-low-balance-settings (userRoute.js:54)',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: 'The third site of the shape low-balance-email-flag already names. Self-only.',
  },
  {
    id: 'payment-status-writes',
    where: 'Stripe/PaymentController.js:1021, :1184, :2055, :2140, :2873, :2930, :3030 and :3776',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: 'Only status, deleted_at and custom_role_uuid. `custom_role_uuid` is a COLUMN this table declares no home for — see the R-2 sweep.',
  },
  {
    id: 'cron-status-writes',
    where: 'CronController.js:1113, :1719, :1782, :1885 and :1903',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: 'Only status and deleted_at, company-scoped.',
  },
  {
    id: 'auth-password',
    where: 'AuthController.js:3807 and :4020',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: 'Writes users.password only.',
  },
  {
    id: 'auth-notification-settings',
    where: 'AuthController.js:4078',
    columns: ['notification_settings'],
    guard: 'not-governed',
    confinedTo: ['notification_settings:'],
    note: 'No feature row lists notification_settings.',
  },
  {
    id: 'user-invite-accept',
    where: 'UserInviteService.js:217',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: 'Password and status, company-scoped, in a transaction.',
  },
  {
    id: 'person-state',
    where: 'PersonStateService.js:197 and :230',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: 'Suspend and reinstate. Status only, company-scoped.',
  },
  {
    id: 'last-login-stamp',
    where: 'AuthMiddleware.js:252',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: 'last_login_at, fire and forget, hooks off.',
  },
  {
    id: 'didww-own-entitlement',
    where: 'DidwwControllerOwn.js:1239',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: 'did_entitlement_used only.',
  },
  {
    id: 'tenant-api-company-settings',
    where: 'tenant-api CompanySettingsRepository.js:205, :293 and :302 — POST user/company-settings/save',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: 'The writer of the COMPANY-level homes, not of a person’s record. The only writer of company_settings on the host.',
  },
  {
    id: 'tenant-api-user-template',
    where: 'tenant-api api.js:197 — POST user/template/upsert',
    columns: [],
    guard: 'not-governed',
    confinedTo: [],
    note: 'The writer of the `user_template "Company Default"` store. Again a company home rather than a person’s record.',
  },
  {
    id: 'crm-auto-recharge',
    where: 'CRMController.js:770 (top level, not controllers/CRM/)',
    columns: [],
    guard: 'dead',
    deadEvidence: {
      grep: 'the same grep as crm-delete-caller-id — one file, so one answer',
      result: 'no importer of controllers/CRMController.js anywhere in the dist',
      control: 'the same grep finds routers/crmRoute.js:8 requiring the CRM/ spelling, so the zero is real',
    },
    note: 'A FOURTH writer in the dead file, found only by the structural sweep. Unreachable.',
  },
];

/**
 * Writers that can reach a governed value with nothing deciding the lock.
 *
 * Two kinds end up here: anything declared `unaudited`, and anything declared
 * `not-governed` whose own `confinedTo` paths contradict that. The second kind
 * is what makes this a check rather than a restatement of the `guard` field —
 * adding a `caller_id` home to the table, as D-4 did, would have moved the
 * number-assignment writer into this list by itself.
 *
 * C6b closed the five R-1 left open; the fourth sweep immediately found a
 * sixth; that one was closed too, on an explicit instruction, once it was clear
 * what closing it cost. So the list IS empty today — but it was not empty for
 * most of the work, and the history is in the sweep files rather than smoothed
 * out of them.
 *
 * `tests/settings-features-test.cjs` pins the set against the sweep files
 * rather than against a typed list, together with the control that a planted
 * bad row is still caught. An empty list from a check that cannot fail is worth
 * nothing, and the emptiness here is the result of the check, not its
 * assumption.
 *
 * `admin-audited` and `dead` are not counted. An admin action that records what
 * it did is not an unguarded door, and neither is code nothing can call. Both
 * claims are checkable rather than asserted: `admin-audited` rows are the ones
 * C6's patchers route through `governedWriteGuard`, and `dead` rows must carry
 * `deadEvidence` with a control.
 */
export const unguardedWriters = (writers: SettingWriter[] = SETTING_WRITERS): string[] => {
  const homes = new Set<string>();
  FEATURE_KEYS.forEach((key) =>
    SETTING_FEATURES[key].personPaths.forEach((p) => homes.add(`${p.column}:${p.path}`)),
  );
  /* A governed home is reached by a path that IS it, or that contains it, or
     that sits inside it. `settings:` (the whole column) reaches every settings
     home; `call_forwarding:outgoing_calls` reaches the caller id under it. */
  const reachesAHome = (claim: string): boolean => {
    const [column, path = ''] = [claim.slice(0, claim.indexOf(':')), claim.slice(claim.indexOf(':') + 1)];
    return Array.from(homes).some((home) => {
      const [homeColumn, homePath = ''] = [home.slice(0, home.indexOf(':')), home.slice(home.indexOf(':') + 1)];
      if (homeColumn !== column) return false;
      if (path === '' || homePath === '') return true;
      return path === homePath || path.startsWith(`${homePath}.`) || homePath.startsWith(`${path}.`);
    });
  };

  return writers
    .filter((writer) => writer.guard === 'unaudited' || writer.guard === 'not-governed')
    .filter((writer) => {
      /* No `confinedTo` means nobody has checked what it writes. That is not a
         clearance, so the whole column counts as reachable. */
      const claims = writer.confinedTo ?? writer.columns.map((column) => `${column}:`);
      return claims.some(reachesAHome);
    })
    .map((writer) => writer.id);
};

/**
 * Rows that claim to be unreachable without showing why, and rows that claim an
 * audited admin write without naming where it is audited.
 *
 * `dead` and `admin-audited` are the two classifications that let a writer off
 * the hook, so both have to be checkable. A `dead` row must carry
 * `deadEvidence` with a grep, a result AND a control — a zero with no control
 * proves nothing, which is the rule this project lost five tracker rows to.
 * An `admin-audited` row must name a real call site, so it can be found.
 *
 * Expected empty, pinned by the test, and the test plants a bad row of each
 * kind to prove the check can fail.
 */
export const unevidencedWriters = (writers: SettingWriter[] = SETTING_WRITERS): string[] =>
  writers
    .filter((writer) => {
      if (writer.guard === 'dead') {
        const evidence = writer.deadEvidence;
        return (
          !evidence ||
          !evidence.grep?.trim() ||
          !evidence.result?.trim() ||
          !evidence.control?.trim()
        );
      }
      /* `policy-refusal` is let off the same hook as `admin-audited` and owes
         the same thing: a real call site, so the refusal can be found and run.
         A row that claims to refuse without naming where is not checkable. */
      if (writer.guard === 'admin-audited' || writer.guard === 'policy-refusal') {
        return !/[.:]\d+|bulkCreate|Add people|role-templates\.ts/.test(writer.where);
      }
      return false;
    })
    .map((writer) => writer.id);

/** Every writer still declared with the defect category. Expected empty. */
export const unauditedWriters = (writers: SettingWriter[] = SETTING_WRITERS): string[] =>
  writers.filter((writer) => writer.guard === 'unaudited').map((writer) => writer.id);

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
    /* A company-only field (CA-B6) has no person-level home at all, so there is
       nothing here to drift against; only a feature that DOES claim a settings
       home on a person is held to matching RULE_NODE_PATHS. */
    const settingsPath = feature.personPaths.find((p) => p.column === 'settings')?.path;
    if (settingsPath !== undefined && settingsPath !== RULE_NODE_PATHS[field]) {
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
