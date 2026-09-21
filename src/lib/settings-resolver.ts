/* ONE resolver. Company -> office -> person, per feature, with the source.
 *
 * -----------------------------------------------------------------------------
 * WHAT THIS ADDS, AND WHAT IT REFUSES TO ADD
 *
 * The cascade itself is NOT reimplemented here. `resolveEffectivePolicy` in
 * `effective-policy.ts` is the transcription of the two implementations that
 * are already running — `resolve_policy_node` (dialplan_service.py:1958) and
 * `resolveSettingsHierarchy` (settingsHierarchy.js) on 181 — and this calls it.
 * A fifth copy of the rule that decides call recording is a fifth thing to keep
 * in step, and this project has already paid for two.
 *
 * What this adds is the three things a screen needs and the existing resolvers
 * do not return together:
 *
 *   source     which LEVEL supplied the value, in the words the screen uses
 *              ('person', not 'user'; 'default', not 'none')
 *   lockedAt   which level made it read-only
 *   lockedBy   WHO did it and WHEN, so a locked control can say so
 *
 * §5 of the handover pack: "Show which level supplied the value. No major
 * platform can answer 'why is this setting this way for this person?' Our
 * resolver already computes it — it just does not return the source."
 *
 * -----------------------------------------------------------------------------
 * THE THREE INSTRUCTIONS, AND THE ONE THAT SURPRISES PEOPLE
 *
 *   default         "use this unless an allowed exception exists"
 *   lock            "the person cannot change this"   -- asserts NO value
 *   required value  "recording must be ON"            -- prevents no exception
 *
 * A LOCK WITH NO VALUE freezes each person on what they already hold. Two people
 * holding different values stay different, and a person holding nothing gets the
 * default. That falls out of the resolver rather than being special-cased: with
 * nothing applied, `source` stays 'person' for anyone who has their own value
 * and 'default' for anyone who does not, while `locked` is true for both. The
 * three tests in `tests/settings-resolver-test.cjs` are the proof.
 *
 * -----------------------------------------------------------------------------
 * THE OFFICE LEVEL IS BUILT AND NOT EXERCISED.
 *
 * `site_policy_sections` held 0 rows across all 82 tenants when this was
 * written, against a control of 111 live sites, so no office has ever saved a
 * policy and C4 is what changes that. Everything below is built to the
 * `site_policy_sections` shape and its office branches are proven only by
 * fixtures. Company and person are exercised against real records.
 *
 * -----------------------------------------------------------------------------
 * PURE. No React, no network, no clock of its own. See
 * tests/settings-resolver-test.cjs, and `backend-patches/default-api/
 * c5-settings-resolver/src/services/settingsResolver.js` for the server twin
 * that has to answer identically.
 */

import { resolveEffectivePolicy, type EffectivePolicy } from '@/lib/effective-policy';
import { featureFor, isLockable, type SettingLevel } from '@/lib/settings-features';
import type { PolicyField } from '@/lib/company-policy-fields';

/** Where the value in force came from. `default` means no level set one. */
export type ValueSource = 'company' | 'office' | 'person' | 'default';

/** Who made a setting read-only, and when. Either half may be unknown. */
export interface LockAuthor {
  /** The administrator's name, or null when the store does not record one. */
  name: string | null;
  /** ISO timestamp of the change, or null when it is not recorded. */
  when: string | null;
}

export interface ResolvedSetting {
  /** The feature this answers for. */
  key: string;
  /** The value in force, or null when no level has set one. */
  value: any;
  /** Which level supplied that value. */
  source: ValueSource;
  /** Whether the person is prevented from changing it. */
  locked: boolean;
  /** Which level locked it, or null. */
  lockedAt: 'company' | 'office' | null;
  /** Who locked it and when, or null when nothing is locked. */
  lockedBy: LockAuthor | null;
  /** Whether the person may change it. Exactly `!locked`. */
  editable: boolean;
  /**
   * True when the lock is freezing the person's OWN value rather than replacing
   * it. This is the lock-with-no-value case, and it is worth saying differently
   * on screen: "you cannot change this" reads very differently from "you cannot
   * change this, and what you set is what is running".
   */
  freezesOwnValue: boolean;
  /** False when the feature may not be locked by anybody (international dialling). */
  lockable: boolean;
}

export interface ResolveSettingInput {
  /** The feature key, from the table in `settings-features.ts`. */
  key: string;
  /** The company record's settings blob, or null. */
  company?: any;
  /** This person's office policy settings for the feature, or null. */
  office?: any;
  /** The person's own settings blob, or null. */
  person?: any;
  /** Who set the company lock, when the caller knows. */
  companyLockAuthor?: LockAuthor | null;
  /** Who set the office lock, when the caller knows. */
  officeLockAuthor?: LockAuthor | null;
  /**
   * Whether policy applies on this screen at all. It applies only on somebody's
   * OWN settings page: every other screen using the shared editors is an admin
   * configuring a number, department, IVR or queue, and locking those would be
   * nonsense. The same rule `company-policy.ts` has always had.
   */
  enabled?: boolean;
}

const NO_AUTHOR: LockAuthor = { name: null, when: null };

/** `user` is what the deployed resolvers call it; `person` is what a screen says. */
const asSource = (source: EffectivePolicy['source']): ValueSource =>
  source === 'user' ? 'person' : source === 'none' ? 'default' : source;

/**
 * One feature, resolved across the three levels.
 *
 * A feature the table says may not live at a level is not read at that level at
 * all — that is the whole point of a per-feature table. International dialling
 * therefore never acquires a company or office answer here, however the company
 * record happens to be shaped, and its person value survives untouched.
 */
export const resolveSetting = ({
  key,
  company = null,
  office = null,
  person = null,
  companyLockAuthor = null,
  officeLockAuthor = null,
  enabled = true,
}: ResolveSettingInput): ResolvedSetting => {
  const feature = featureFor(key);
  const lockable = isLockable(key);

  /* A feature with no row is not governed. Saying "editable, nobody has set
     this" is the honest answer; inventing a lock for a key nobody declared
     would grey out a control for a reason no admin could find. */
  if (!feature) {
    return {
      key,
      value: null,
      source: 'default',
      locked: false,
      lockedAt: null,
      lockedBy: null,
      editable: true,
      freezesOwnValue: false,
      lockable: false,
    };
  }

  const mayUse = (level: SettingLevel, blob: any) => (feature.levels.includes(level) ? blob : null);

  const resolved = resolveEffectivePolicy({
    company: mayUse('company', company),
    office: mayUse('office', office),
    user: mayUse('person', person),
    /* The cascade is keyed by the governed-field name, which every feature in
       the deployed registry shares with its table row. A person-only feature
       reaches here with both parent blobs already nulled, so the cascade can
       only answer `person` or `default` for it whatever the key resolves to. */
    field: key as PolicyField,
    /* The table answers for its own rows. For the nine features that are also
       in the deployed registry this is identical to the list the resolver would
       have consulted, and a test pins that; for C10's voicemail rows, which are
       not `PolicyField`s at all, it is the only correct answer. */
    officeGoverned: feature.levels.includes('office'),
  });

  const source = asSource(resolved.source);
  /* Not lockable means not locked, whatever a stray flag says. The table is the
     authority on which features a lock may reach. */
  const lockedAt = lockable ? resolved.lockedBy : null;
  const locked = lockedAt !== null && enabled;

  return {
    key,
    value: resolved.value,
    source,
    locked,
    lockedAt: locked ? lockedAt : null,
    lockedBy: locked
      ? (lockedAt === 'company' ? companyLockAuthor : officeLockAuthor) ?? NO_AUTHOR
      : null,
    editable: !locked,
    freezesOwnValue: locked && source === 'person' && resolved.userHasValue,
    lockable,
  };
};

/* ---- The words on the screen -------------------------------------------- */

/**
 * "Which level decided this?", in one short tag.
 *
 * Deliberately short: it sits beside a control, not under it, and a sentence
 * there is read as an error. The long form is `describeLock` below.
 */
export const sourceTag = (
  resolved: Pick<ResolvedSetting, 'source'>,
  officeName?: string | null,
): string => {
  if (resolved.source === 'company') return 'From company default';
  if (resolved.source === 'office') {
    const name = String(officeName ?? '').trim();
    return name ? `From ${name}` : 'From your office';
  }
  if (resolved.source === 'person') return 'Set by you';
  return 'Not set';
};

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/* Written out rather than left to `toLocaleDateString`, which answers
   differently on the browser and under node depending on the machine's default
   locale — so a sentence a test pins would pass here and read differently in
   front of a customer. UTC for the same reason the rest of the platform stores
   UTC: the date a rule was set is not a fact about the reader's clock. */
const asDate = (when: string | null | undefined): string => {
  const raw = String(when ?? '').trim();
  if (!raw) return '';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  return `${parsed.getUTCDate()} ${MONTHS[parsed.getUTCMonth()]} ${parsed.getUTCFullYear()}`;
};

/**
 * What a locked control says. Never a bare "Locked".
 *
 * Every clause is dropped rather than faked when the store does not carry it:
 * `company_settings` records `updated_at` and no name, while
 * `site_policy_sections` records `updated_by_name` and `updated_at` both
 * (columns read on 181, 21 Sep 2026). Writing "set by an administrator" where
 * no name exists would be inventing a fact on a control that governs call
 * recording.
 */
export const describeLock = (
  resolved: ResolvedSetting,
  officeName?: string | null,
): string => {
  if (!resolved.locked) return '';

  const who =
    resolved.lockedAt === 'company'
      ? 'your company'
      : String(officeName ?? '').trim() || 'your office';

  const name = String(resolved.lockedBy?.name ?? '').trim();
  const when = asDate(resolved.lockedBy?.when);

  let sentence = `Locked by ${who}`;
  if (name && when) sentence += ` — set by ${name} on ${when}`;
  else if (name) sentence += ` — set by ${name}`;
  else if (when) sentence += ` — set on ${when}`;
  sentence += '.';

  /* The lock-with-no-value case, said plainly. Leaving it out is how somebody
     assumes the company replaced their choice when it did not. */
  if (resolved.freezesOwnValue) {
    sentence += ' Your own setting is still what runs; it can no longer be changed here.';
  }
  return sentence;
};

/** The `aria-describedby` text for a locked control: the tag and the reason. */
export const lockAccessibleNote = (
  resolved: ResolvedSetting,
  officeName?: string | null,
): string =>
  resolved.locked
    ? describeLock(resolved, officeName)
    : sourceTag(resolved, officeName);
