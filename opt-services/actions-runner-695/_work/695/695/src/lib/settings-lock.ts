/* The read-only lock, across BOTH tiers that can set one.
 *
 * -----------------------------------------------------------------------------
 * WHY THIS EXISTS, AND WHAT WAS ALREADY THERE
 *
 * The reference model governs this platform (PROGRAM-BOARD.md, "THE REFERENCE
 * MODEL GOVERNS", 20 Sep 2026). Two of its rules decide this file:
 *
 *   R-1  Company -> Office -> User, MOST SPECIFIC WINS.
 *   R-2  Locking is READ-ONLY, not a value overwrite. An admin who wants no
 *        exceptions makes the setting read-only so a person cannot create one;
 *        they do not rewrite everybody's saved choice.
 *
 * Almost all of that is already built and running, and it was checked before
 * anything here was written. On 181 (`reliablesite`, the runtime), 20 Sep 2026:
 *
 *   - The SWITCH resolves it. `resolve_policy_node`,
 *     `/opt/fs-xml-api-1.2.5/dialplan_service.py:1958` — company then office then
 *     user, with a lock that outranks. `src/lib/recording-policy.ts` already
 *     mirrors it exactly, and this file uses that mirror rather than a second
 *     copy that could drift.
 *   - The API enforces it, at BOTH tiers.
 *     `dist/middlewares/CompanyPolicyLock.js` is wired onto
 *     `POST /api/user/update/:uuid?` (`dist/routers/userRoute.js:52`) and calls
 *     `CompanyPolicyService.lockedViolations` AND
 *     `SitePolicyService.lockedViolations`, refusing with 403 and a
 *     `locked_fields` list. Company mode is `enforce` in the live `.env`
 *     (line 74); office mode has no entry and its default is `enforce` too.
 *   - The SCREEN half-enforces it. `useCompanyPolicy().allows(field)` in
 *     `src/lib/company-policy.ts` greys the control and shows
 *     `COMPANY_LOCK_WORDING`.
 *
 * THE GAP, and it is one line of it: `company-policy.ts` reads the COMPANY
 * record and nothing else. It mentions site or office ZERO times, against a
 * control of four `readRuleFlags` calls in the same file. So an office-level
 * lock is honoured by the switch, refused by the API with a 403 — and drawn on
 * the person's settings page as a control they may edit.
 *
 * That is the disease this programme exists to remove, in its second form. An
 * inert control saves and is ignored; this one accepts a change, looks accepted,
 * and is then rejected by the server. Both lie to the person at the moment they
 * act. So the lock has to be visible before the click, not discovered after it.
 *
 * -----------------------------------------------------------------------------
 * A LOCK IS NOT A VALUE. THREE THINGS, NOT ONE.
 *
 * These are separate and this module keeps them separate, because conflating
 * them is how an admin ends up believing they have done something they have not:
 *
 *   default         "use this unless an allowed exception exists"
 *   lock            "the person cannot change this"
 *   required value  "recording must be ON"
 *
 * LOCKING ALONE TURNS NOTHING ON. A lock freezes whatever value is already in
 * force; it does not assert one. An admin who wants everyone recorded needs TWO
 * instructions: a VALUE at company or office level, and a LOCK preventing
 * exceptions. Setting only the lock leaves every person exactly as they are —
 * including the 4,162 people on 181 who have automatic recording switched off —
 * and simply stops them changing it.
 *
 * That is the case an admin is most likely to be surprised by, so it is the case
 * `describeLockPreview` names first and the one `freezesOwnValue` exists for.
 * This module answers only the LOCK question: may this person change it, and who
 * says so. The VALUE question is answered by `resolvePolicyNode`, which it calls,
 * and is reported here as `source` without being confused with the lock.
 *
 * -----------------------------------------------------------------------------
 * ⚠️ THE PRECEDENCE RULE HERE IS THIS PLATFORM'S, VERIFIED. IT IS NOT A CLAIM
 * ABOUT THE REFERENCE PRODUCT PER FEATURE.
 *
 * What was verified, by reading the deployed code on 181 on 20 Sep 2026:
 * `resolve_policy_node` (dialplan_service.py:1958), `settingsHierarchy.js` and
 * `CompanyPolicyLock.js` all implement ONE precedence for ALL SEVEN governed
 * settings — company lock outranks office lock, otherwise user > office >
 * company. This module reproduces that, and `FIELD_PRECEDENCE_EVIDENCE` below
 * records it field by field so the claim can be checked rather than believed.
 *
 * What was NOT verified, and must not be read into this file: that the reference
 * product uses one precedence for every feature. It does not — it allows
 * administrator-assigned USER-level policies to override office and company
 * policies, and the rules differ per feature. So the single rule below is a
 * faithful description of what this platform does TODAY, not a decision that it
 * is right for every feature. Anyone adding a field here owes it a per-feature
 * check against the reference product FIRST, and owes `FIELD_PRECEDENCE_EVIDENCE`
 * an honest entry. An assumption recorded as a finding is the failure mode this
 * project keeps paying for.
 *
 * -----------------------------------------------------------------------------
 * WHAT A LOCK DOES TO A PERSON WHO ALREADY HAS AN EXCEPTION
 *
 * This was the open question, and the answer is already in the deployed
 * resolver rather than being invented here. Read off `resolve_policy_node`:
 *
 *   locked, NOT applied  -> `source` stays `user`. Their own value REMAINS IN
 *                           EFFECT and is simply read-only. Nothing is rewritten.
 *   locked AND applied   -> the company or office value takes effect. Their
 *                           stored value is still on their record, untouched,
 *                           so unlocking gives it back.
 *
 * In neither case is anybody's record written. That is what makes a lock safe to
 * apply to a whole company and trivial to undo: unlocking restores everyone,
 * because nobody was ever overwritten. The assertions for both are in
 * `tests/settings-lock-test.cjs`.
 *
 * -----------------------------------------------------------------------------
 * PURE. No React, no network, no query client — give it the two records and the
 * person's, get back one answer per field.
 */

import { RULE_NODE_PATHS, readPath, type PolicyField } from '@/lib/company-rule-flags';
import { resolvePolicyNode, type ResolvedPolicy } from '@/lib/recording-policy';
/* TYPE-ONLY. `site-policy-api` is the network client and importing a VALUE from
   it drags axios, the query client and the whole app into anything that loads
   this — including the test bundle, which then needs a browser to run. The
   shapes are all this module wants. */
import type { OfficePolicyRows, OfficePolicySection } from '@/lib/site-policy-api';

/**
 * Where each governed rule lives in an office policy row.
 *
 * Office policies are stored one row per SECTION (`voicemail_pin`,
 * `operational_hours`), while the rules are named for what an admin calls them
 * (`voicemail`, `business_hours`). The two vocabularies are different and the
 * mapping between them is written down once, here, rather than guessed at each
 * call site — this is the naming false negative that has now bitten this project
 * four times (`closed_hour_action`/`AfterHourAction`,
 * `fs-configuration-manager`/`-api`, `routes/`/`routers/`).
 *
 * `regional` has no office section of its own. It sits inside
 * `operational_hours`, exactly as it does in the company record.
 */
const OFFICE_SOURCE: Record<PolicyField, { section: OfficePolicySection; path: string } | null> = {
  voicemail: { section: 'voicemail_pin', path: '' },
  recording: { section: 'recording', path: '' },
  transcription: { section: 'transcription', path: '' },
  ai_call_monitoring: { section: 'ai_call_monitoring', path: '' },
  display_number: { section: 'display_number', path: '' },
  business_hours: { section: 'operational_hours', path: '' },
  regional: { section: 'operational_hours', path: 'regional' },
  /* `role` is governed by the admin screens that own it, never by an office
     policy. `CompanyPolicyLock` filters it out of both violation lists for the
     same reason. */
  role: null,

  /* CA-B6. None of the five has a deployed `site_policy_sections` row —
     `OFFICE_POLICY_SECTIONS` is the deployed list, and adding one is server
     work this lane does not do. See settings-features.ts's "No office level"
     note beside the same five rows. */
  barge_announce: null,
  recording_direction: null,
  recording_pause_allowed: null,
  recording_on_conference: null,
  external_transfer_scope: null,
};

/** The rules an office policy can lock. Everything else is company-only. */
export const OFFICE_LOCKABLE_FIELDS = (Object.keys(OFFICE_SOURCE) as PolicyField[]).filter(
  (field) => OFFICE_SOURCE[field] !== null,
);

export type LockTier = 'company' | 'office';

/**
 * Where each field's precedence rule came from, per field, so the claim can be
 * audited instead of trusted.
 *
 * `deployed-verified` means: the rule was read out of code running on 181 on
 * 20 September 2026, named below, and this module reproduces it.
 *
 * `reference-unverified` means: nobody has checked what the reference product
 * does for THIS feature specifically. Every field is currently in that state,
 * because what was checked is the reference product's general settings cascade,
 * not its per-feature rules — and the reference product is known to vary them,
 * allowing administrator-assigned user-level policies to outrank office and
 * company for some features.
 *
 * Both flags are deliberately separate. A field can be a faithful copy of what
 * this platform does and still be wrong about what it SHOULD do.
 */
export interface PrecedenceEvidence {
  /** Read out of code that is running, with the file and line. */
  platform: 'deployed-verified' | 'assumed';
  /** Checked against the reference product for this feature specifically. */
  reference: 'verified' | 'reference-unverified';
  where: string;
}

const DEPLOYED = 'dialplan_service.py:1958 + settingsHierarchy.js:22-49 + CompanyPolicyLock.js:82-98, read on 181, 20 Sep 2026';

export const FIELD_PRECEDENCE_EVIDENCE: Record<PolicyField, PrecedenceEvidence> = {
  voicemail: { platform: 'deployed-verified', reference: 'reference-unverified', where: DEPLOYED },
  recording: { platform: 'deployed-verified', reference: 'reference-unverified', where: DEPLOYED },
  transcription: { platform: 'deployed-verified', reference: 'reference-unverified', where: DEPLOYED },
  ai_call_monitoring: { platform: 'deployed-verified', reference: 'reference-unverified', where: DEPLOYED },
  display_number: { platform: 'deployed-verified', reference: 'reference-unverified', where: DEPLOYED },
  business_hours: { platform: 'deployed-verified', reference: 'reference-unverified', where: DEPLOYED },
  regional: { platform: 'deployed-verified', reference: 'reference-unverified', where: DEPLOYED },
  /* `role` is not resolved by this cascade at all. It is governed by the admin
     screens that own it and is filtered out of both violation lists in
     `CompanyPolicyLock`. It is also the field most likely to be affected by the
     reference role model, which is larger than this project's notes said — it
     includes a distinct Contact Center Admin alongside Company, Regional, Office
     and Department Admin, Supervisor and User. THIS MODULE ENCODES NO ROLE LIST
     and must not start: that belongs to the roles lane. */
  role: { platform: 'assumed', reference: 'reference-unverified', where: 'not resolved here — see the roles lane' },

  /* CA-B6. Not deployed, not read on any live path — the shape mirrors
     `resolveEffectivePolicy` (`platform: 'assumed'` is honest: nothing on 181
     runs it for these five keys today). See
     backend-patches/default-api/ca-b6-supervision-policy/README.md. */
  barge_announce: {
    platform: 'assumed',
    reference: 'reference-unverified',
    where: 'not resolved on any live path — CA-B6, see backend-patches/default-api/ca-b6-supervision-policy/README.md',
  },
  recording_direction: {
    platform: 'assumed',
    reference: 'reference-unverified',
    where: 'not resolved on any live path — CA-B6, see backend-patches/default-api/ca-b6-supervision-policy/README.md',
  },
  recording_pause_allowed: {
    platform: 'assumed',
    reference: 'reference-unverified',
    where: 'not resolved on any live path — CA-B6, see backend-patches/default-api/ca-b6-supervision-policy/README.md',
  },
  recording_on_conference: {
    platform: 'assumed',
    reference: 'reference-unverified',
    where: 'not resolved on any live path — CA-B6, see backend-patches/default-api/ca-b6-supervision-policy/README.md',
  },
  external_transfer_scope: {
    platform: 'assumed',
    reference: 'reference-unverified',
    where: 'not resolved on any live path — CA-B6, see backend-patches/default-api/ca-b6-supervision-policy/README.md',
  },
};

export interface FieldLock {
  /** May this person change this setting on their own page? */
  editable: boolean;
  /** Who locked it, or null when nobody has. */
  lockedBy: LockTier | null;
  /**
   * The sentence shown AT the control, so a greyed-out control is never mistaken
   * for a broken one — and so the person knows who to ask. "Ask an admin" is not
   * an answer in a company with an office tier.
   */
  reason: string;
  /** Which tier's value is actually in force. `user` means their own survives. */
  source: ResolvedPolicy['source'];
  /** True when the person has a value of their own that the lock is freezing
      rather than replacing. Nothing is written to them either way. */
  freezesOwnValue: boolean;
}

/** Said at a company-locked control. THE one home for this sentence: it was
    declared here and again in `company-policy.ts` after the lane merge, and
    `company-policy.ts` now re-exports this one rather than keeping a twin. */
export const COMPANY_LOCK_WORDING = 'Set by your company, so you cannot change it here.';

/** The office equivalent. A different sentence on purpose: an office lock is
    changed by a different person, and telling somebody to ask the wrong one
    wastes a support round trip. */
export const OFFICE_LOCK_WORDING = 'Set by your office, so you cannot change it here.';

export const LOCK_WORDING: Record<LockTier, string> = {
  company: COMPANY_LOCK_WORDING,
  office: OFFICE_LOCK_WORDING,
};

/**
 * The sentence for a control this tier has locked — the only place a screen
 * should get it from.
 *
 * Returns '' when no tier locked it, because a control nobody locked has
 * nothing to say. Reading `LOCK_WORDING[tier]` directly with a tier that can be
 * null yields `undefined`, and `undefined` rendered beside a greyed-out control
 * is exactly the journey-04 regression: the lock was visible and the reason was
 * not.
 *
 * An office keeps its own name when we know it. "Set by your office" is true
 * but sends somebody looking for the wrong administrator in a company with
 * several offices.
 */
export const lockWordingFor = (
  tier: LockTier | null | undefined,
  placeName?: string | null,
): string => {
  if (!tier) return '';
  const name = String(placeName ?? '').trim();
  if (tier === 'office' && name) return `Set by ${name}, so you cannot change it here.`;
  return LOCK_WORDING[tier];
};

const UNLOCKED: Omit<FieldLock, 'source' | 'freezesOwnValue'> = {
  editable: true,
  lockedBy: null,
  reason: '',
};

/** One office policy row's node for a rule, or undefined when the office has
    said nothing about it. */
export const officeNodeFor = (
  officePolicies: OfficePolicyRows | null | undefined,
  field: PolicyField,
): any => {
  const source = OFFICE_SOURCE[field];
  if (!source || !officePolicies) return undefined;
  const row = officePolicies[source.section];
  if (!row) return undefined;
  const settings = row.settings;
  if (settings === undefined || settings === null) return undefined;
  return source.path ? readPath(settings, source.path) : settings;
};

/** The company's node for a rule, or undefined when it has said nothing. */
export const companyNodeFor = (companySettings: unknown, field: PolicyField): any => {
  if (companySettings === undefined || companySettings === null) return undefined;
  return readPath(companySettings, RULE_NODE_PATHS[field]);
};

export interface ResolveFieldLockInput {
  /** The company default template's settings blob, or null when none exists. */
  companySettings: unknown;
  /** The office policy rows for THIS person's office, or null when they have
      none — a person with no office, or an office that has set no policy. */
  officePolicies?: OfficePolicyRows | null;
  /** The person's own settings blob. */
  userSettings?: unknown;
  field: PolicyField;
  /**
   * Whether the lock applies at all on this screen.
   *
   * It applies only on somebody's own settings page. Every other screen using
   * the shared editor is an admin configuring a number, department, IVR or
   * queue, and locking those would be nonsense — the same rule
   * `company-policy.ts` has always had, carried across rather than re-argued.
   */
  enabled?: boolean;
}

/**
 * Whether this person may change one setting, and who says so.
 *
 * The cascade itself is NOT reimplemented here: it calls `resolvePolicyNode`,
 * which mirrors the switch's `resolve_policy_node` line for line and is already
 * in the core regression gate. A second implementation of a rule that decides
 * call recording is a second thing to keep in step, and this project has already
 * lost a week to two copies of a policy disagreeing.
 */
export const resolveFieldLock = ({
  companySettings,
  officePolicies = null,
  userSettings = null,
  field,
  enabled = true,
}: ResolveFieldLockInput): FieldLock => {
  const userNode = readPath(userSettings ?? null, RULE_NODE_PATHS[field]);
  const hasOwn = userNode !== undefined && userNode !== null;

  if (!enabled) {
    return { ...UNLOCKED, source: hasOwn ? 'user' : 'none', freezesOwnValue: false };
  }

  const companyNode = companyNodeFor(companySettings, field);
  const officeNode = officeNodeFor(officePolicies, field);

  const { source, lockedBy } = resolvePolicyNode(
    companyNode ?? null,
    officeNode ?? null,
    userNode ?? null,
  );

  if (!lockedBy) {
    return { ...UNLOCKED, source, freezesOwnValue: false };
  }

  return {
    editable: false,
    lockedBy,
    reason: LOCK_WORDING[lockedBy],
    source,
    /* Their own value is what is still in force, and the lock is freezing it
       rather than replacing it. Worth saying differently on screen: "you cannot
       change this" reads very differently from "you cannot change this, and what
       you set is what is running". */
    freezesOwnValue: source === 'user' && hasOwn,
  };
};

/** Every governed rule at once, for a screen that draws them all. */
export const resolveAllLocks = (
  input: Omit<ResolveFieldLockInput, 'field'>,
): Record<PolicyField, FieldLock> => {
  const out = {} as Record<PolicyField, FieldLock>;
  (Object.keys(RULE_NODE_PATHS) as PolicyField[]).forEach((field) => {
    out[field] = resolveFieldLock({ ...input, field });
  });
  return out;
};

/* ---------------------------------------------------------------------------
 * THE PREVIEW
 *
 * A lock rewrites nobody, so it cannot lose data — but an admin about to make a
 * setting read-only across a whole company should still be able to see who it
 * lands on before they do it. Two groups matter and they are different:
 *
 *   frozen     — people whose own exception stays in force and becomes
 *                read-only. Nothing changes for them except that they can no
 *                longer edit it.
 *   overridden — people whose own exception stops being in force, because the
 *                lock arrives together with an applied company or office value.
 *                Their record is untouched and unlocking gives it straight back,
 *                but the phone behaves differently from today.
 *
 * The second group is the one worth a confirmation. It is also the one an admin
 * cannot otherwise see, because nothing about their record changes.
 * ------------------------------------------------------------------------- */

export interface LockPreviewPerson {
  uuid: string;
  name: string;
  field: PolicyField;
}

export interface LockPreview {
  field: PolicyField;
  /** Own value stays in force, and becomes read-only. */
  frozen: LockPreviewPerson[];
  /** Own value stops being in force while the lock stands. */
  overridden: LockPreviewPerson[];
  /** Had no value of their own; nothing to freeze or override. */
  unaffected: number;
}

const personName = (person: any): string => {
  const stored = person?.user_info || person || {};
  const name = `${stored?.first_name ?? ''} ${stored?.last_name ?? ''}`.trim();
  return name || String(person?.uuid ?? stored?.uuid ?? '');
};

const asSettings = (person: any): unknown => {
  const stored = person?.user_info || person || {};
  const raw = person?.settings ?? stored?.settings;
  if (typeof raw !== 'string') return raw ?? null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export interface PreviewLockInput {
  companySettings: unknown;
  officePolicies?: OfficePolicyRows | null;
  people: any[];
  field: PolicyField;
}

/**
 * Who a lock would land on, computed from the same resolver that will enforce
 * it. Nothing is written and nothing is sent; this is a reading of records that
 * already exist.
 */
export const previewLock = ({
  companySettings,
  officePolicies = null,
  people,
  field,
}: PreviewLockInput): LockPreview => {
  const frozen: LockPreviewPerson[] = [];
  const overridden: LockPreviewPerson[] = [];
  let unaffected = 0;

  (Array.isArray(people) ? people : []).forEach((person) => {
    const userSettings = asSettings(person);
    const userNode = readPath(userSettings ?? null, RULE_NODE_PATHS[field]);
    if (userNode === undefined || userNode === null) {
      unaffected += 1;
      return;
    }

    const lock = resolveFieldLock({ companySettings, officePolicies, userSettings, field });
    if (!lock.lockedBy) {
      unaffected += 1;
      return;
    }

    const entry: LockPreviewPerson = {
      uuid: String(person?.uuid ?? (person?.user_info || {}).uuid ?? ''),
      name: personName(person),
      field,
    };
    if (lock.source === 'user') frozen.push(entry);
    else overridden.push(entry);
  });

  return { field, frozen, overridden, unaffected };
};

/**
 * The office sections a lock can be set on, restated here rather than imported.
 *
 * `site-policy-api` owns the canonical list, and importing it would pull the
 * network client into every consumer of this module — see the type-only import
 * at the top. The two are kept in step by `OFFICE_SECTIONS_MATCH_API` below,
 * which is a compile-time assertion: if `OfficePolicySection` ever gains or
 * loses a member, this file stops type-checking.
 */
export const LOCKABLE_OFFICE_SECTIONS = [
  'voicemail_pin',
  'recording',
  'transcription',
  'ai_call_monitoring',
  'display_number',
  'operational_hours',
] as const;

/* Both directions, so neither list can quietly grow past the other. */
type _SectionsCover = OfficePolicySection extends (typeof LOCKABLE_OFFICE_SECTIONS)[number]
  ? true
  : never;
type _SectionsSubset = (typeof LOCKABLE_OFFICE_SECTIONS)[number] extends OfficePolicySection
  ? true
  : never;
export const OFFICE_SECTIONS_MATCH_API: _SectionsCover & _SectionsSubset = true;

const countPeople = (count: number) => `${count} ${count === 1 ? 'person' : 'people'}`;

/**
 * The sentence an admin reads before locking a setting.
 *
 * Leads with the group whose phone behaviour changes, because that is the only
 * part that can surprise anybody, and says plainly that nothing is deleted —
 * an admin who fears a bulk change will not make one, and the safe mechanism
 * going unused is its own kind of failure.
 */
export const describeLockPreview = (preview: LockPreview): string => {
  const parts: string[] = [];

  if (preview.overridden.length > 0) {
    parts.push(
      `${countPeople(preview.overridden.length)} had chosen their own and will now follow this setting instead.`,
    );
  }
  if (preview.frozen.length > 0) {
    parts.push(
      `${countPeople(preview.frozen.length)} keep what they chose, and can no longer change it.`,
    );
  }
  if (parts.length === 0) {
    return 'Nobody has chosen their own setting for this, so locking it changes nothing today. It will stop people changing it from now on.';
  }

  parts.push('Nothing is deleted — unlocking gives everyone their own setting back.');
  return parts.join(' ');
};
