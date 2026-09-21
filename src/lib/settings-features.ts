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
  }: { lockable?: boolean; inheritValue?: boolean; personOwner?: LevelOwner } = {},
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
