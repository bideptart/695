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
import { readPath, ruleNodePath } from '@/lib/company-rule-flags';
import { lockWordingFor } from '@/lib/settings-lock';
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

/* The three flag keys describe the RULE, never a person. `stripRuleFlags` on 181
   (companyRuleFlags.js:194) exists for exactly this and says so in its own
   comment: "They are dropped whenever a company node is copied onto a person or
   compared for a lock." A screen handed `resolved.value` with them still
   attached round-trips the company's `apply` and `locked` into the person's own
   record on the next save. */
const RULE_FLAG_KEYS = ['apply', 'locked', 'override'];

const isPlainObject = (value: unknown): value is Record<string, any> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const stripRuleFlags = (value: any): any => {
  if (Array.isArray(value)) return value.map(stripRuleFlags);
  if (!isPlainObject(value)) return value;
  const out: Record<string, any> = {};
  Object.keys(value).forEach((key) => {
    if (RULE_FLAG_KEYS.includes(key)) return;
    out[key] = stripRuleFlags(value[key]);
  });
  return out;
};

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

  /* ---- The two corrections this layer makes to the deployed cascade ------
   *
   * `resolveEffectivePolicy` is a faithful transcription of what 181 runs, and
   * it stays one — `tests/effective-policy-test.cjs` pins it against
   * `resolvePolicyNode` over all 72 flag combinations, and a browser that
   * silently disagreed with the switch would be worse than either answer. So
   * the two corrections the C5 audit found are made HERE, where C5's own
   * screens read, and are declared rather than buried:
   *
   *   1. A PERSON NODE STORED AS `null` IS NOT A CHOICE. The deployed cascade
   *      counts `userValue !== undefined`, so a null — which is what these JSON
   *      columns come back holding where a screen once wrote one — reads as
   *      "Set by you" to somebody who set nothing, and under a valueless lock
   *      adds "your own setting is still what runs" about a value that does not
   *      exist. The company side is already read this way; this makes the person
   *      side agree. An explicit `false` is untouched: that IS a choice.
   *
   *   2. A LOCK ASSERTS NO VALUE (§3.2). When the locking level did not itself
   *      apply a value, the person's own value stands and is frozen — whatever
   *      a level ABOVE the lock applied as a default. The deployed cascade
   *      adopts the person's value only when nothing was applied above it, so
   *      an office lock over an applied company default moves the person off
   *      their own value onto the company's. That breaks §3.1's "user beats
   *      office beats company" in the one case where an admin would least
   *      expect somebody's recording setting to change. It cannot happen today
   *      (`site_policy_sections` held 0 rows against a control of 111 sites on
   *      181) and C4 is what makes it reachable.
   *
   * The switch has the same office branch and needs the same correction before
   * an office lock can be trusted end to end. That is a VoIP change, not this
   * one, and it is written down rather than assumed.
   */
  /* READ THE PERSON'S NODE AT THE PATH THE CASCADE READS IT AT.
   *
   * `resolveEffectivePolicy` takes the person's value from `ruleNodePath(key)`.
   * This used to take it from the feature table's `personPaths` settings entry
   * instead, which was wrong for C10's voicemail keys: their table path
   * describes the RAW person record (`voicemail_pin.voicemail_to_text`) while
   * the cascade is handed a NORMALISED blob keyed by the feature name.
   *
   * The re-audit measured all three candidate readings against `ruleNodePath()`
   * in the LIVE `companyRuleFlags.js` on 181, for all eight governed fields.
   * This lane's own settings personPath agrees with `ruleNodePath` on all eight.
   * THE BARE FEATURE KEY IS WRONG FOR THREE OF THEM: `voicemail` is stored at
   * `voicemail_pin`, `business_hours` at `operational_hours`, and `regional` at
   * `operational_hours.regional`. Falling back to the key reads `person.regional`
   * where the record holds `operational_hours.regional` — a silent "this person
   * has never chosen" about somebody who has.
   *
   * So there is no fallback any more. `ruleNodePath` is the single reading, and
   * for a key it does not know it returns the key itself, which is the same
   * answer the fallback gave for the one feature that needed it
   * (`international_calling`, where key, personPath and node path are one
   * string). What went is the case where BOTH readings existed and the wrong
   * one could win.
   *
   * The 1741-case parity suite could not have caught this: it resolved only
   * `recording` and `international_calling`, and both are keys where path and
   * key coincide. It now runs the whole truth table on every governed feature
   * where key differs from path, and a mutant that reads by the bare key has to
   * fail it.
   */
  const settingsPath = ruleNodePath(key);
  const personBlob = mayUse('person', person);
  const personNode = personBlob == null ? undefined : readPath(personBlob, settingsPath);
  const personHasValue = personNode !== undefined && personNode !== null;

  const resolved = resolveEffectivePolicy({
    company: mayUse('company', company),
    office: mayUse('office', office),
    /* Correction 1, applied by handing the cascade what it would have been
       handed if the null had never been written. The cascade itself is
       unchanged and still answers exactly as 181 answers. */
    user: personHasValue ? personBlob : null,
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

  /* Not lockable means not locked, whatever a stray flag says. The table is the
     authority on which features a lock may reach. */
  const lockedAt = lockable ? resolved.lockedBy : null;
  const locked = lockedAt !== null && enabled;

  let value = resolved.value;
  let source = asSource(resolved.source);

  /* Correction 2. `source !== lockedAt` is "the level that locked did not
     assert a value of its own". */
  if (lockedAt !== null && source !== lockedAt && personHasValue) {
    value = personNode;
    source = 'person';
  }

  return {
    key,
    value: stripRuleFlags(value),
    source,
    locked,
    lockedAt: locked ? lockedAt : null,
    lockedBy: locked
      ? (lockedAt === 'company' ? companyLockAuthor : officeLockAuthor) ?? NO_AUTHOR
      : null,
    editable: !locked,
    freezesOwnValue: locked && source === 'person' && personHasValue,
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
 * It OPENS with the tier's own sentence from settings-lock.ts, and that is
 * load-bearing rather than decorative. A greyed-out control that says "Locked
 * by your company — set on 20 September 2026." names who and when and never
 * says the person cannot change it here, which is the one thing they are
 * looking at the control to find out. Journey 04 caught exactly that.
 *
 * Every clause after it is dropped rather than faked when the store does not
 * carry it: `company_settings` records `updated_at` and no name, while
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

  const name = String(resolved.lockedBy?.name ?? '').trim();
  const when = asDate(resolved.lockedBy?.when);

  let sentence = lockWordingFor(resolved.lockedAt, officeName);
  if (name && when) sentence += ` Last changed by ${name} on ${when}.`;
  else if (name) sentence += ` Last changed by ${name}.`;
  else if (when) sentence += ` Last changed on ${when}.`;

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
