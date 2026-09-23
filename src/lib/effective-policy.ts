/* The three levels of a rule: company, office, person — resolved the way the
 * backend and the switch already resolve them.
 *
 * -----------------------------------------------------------------------------
 * WHY THIS EXISTS
 *
 * The product's model is Company rule -> Location override -> Personal
 * preference. Two of the three implementations of that model agree with each
 * other and the third does not:
 *
 *   - the switch, in dialplan_service.py `resolve_policy_node()`, on 181
 *   - default-api, in dist/services/settingsHierarchy.js `resolveSettingsHierarchy`
 *   - this app, which has no office tier at all
 *
 * src/lib/company-policy.ts answers "may this person edit this field?" from the
 * COMPANY record alone. There is no third argument and no office in it. So a
 * setting an office has locked reads as editable on the person's own settings
 * page, and the person is told they may change something that the switch will
 * override on the next call. That is the "enforced below the screen, not only
 * on it" problem in its smallest form: the screen is not wrong about the value,
 * it is wrong about who owns it.
 *
 * This module is the missing third argument, written to match the other two
 * exactly rather than to be reasonable on its own. Where the two disagree with
 * what looks sensible, they win: a lock without an apply preserves the stored
 * lower-scope value and merely makes it read-only, which reads oddly and is
 * what both implementations do.
 *
 * -----------------------------------------------------------------------------
 * WHAT WAS READ, AND FROM WHERE
 *
 * The precedence below is transcribed from two files on 104.194.8.181 on
 * 20 September 2026:
 *
 *   /var/www/prod/default-api/dist/services/settingsHierarchy.js
 *   /opt/fs-xml-api-1.2.5/dialplan_service.py  (`resolve_policy_node`, `_rule_flags`)
 *
 * They are the same algorithm in two languages. REGISTRY_VERSION below is the
 * deployed `POLICY_REGISTRY_VERSION` from dist/services/policyRegistry.js, so a
 * future divergence has a number to fail against instead of being silent.
 *
 * -----------------------------------------------------------------------------
 * NO I/O, NO REACT. The decision only, so it can be tested without a browser and
 * cannot drift between the screens that need it. See tests/effective-policy-test.cjs.
 */

import {
  readPath,
  readRuleFlags,
  ruleNodePath,
  type PolicyField,
  type RuleFlags,
} from '@/lib/company-rule-flags';

/** The deployed `POLICY_REGISTRY_VERSION` this module was written against. */
export const REGISTRY_VERSION = 4;

/** The deployed `POLICY_PRECEDENCE`, lowest authority first. */
export const POLICY_PRECEDENCE = ['company', 'office', 'user'] as const;

/**
 * The six sections an office may own, from the deployed `OFFICE_POLICY_SECTIONS`.
 *
 * `regional` and `role` are deliberately absent. The registry gives the office
 * clock to `sites.timezone` rather than to a policy section, so an office may
 * not acquire a second timezone owner inside `operational_hours`; and a company
 * may lock the editing of a role but never assign one.
 */
export const OFFICE_POLICY_SECTIONS = [
  'voicemail_pin',
  'recording',
  'transcription',
  'ai_call_monitoring',
  'display_number',
  'operational_hours',
] as const;

export type OfficePolicySection = (typeof OFFICE_POLICY_SECTIONS)[number];

/** Which policy field each office section governs. From the office-policy screen. */
export const SECTION_FIELD: Record<OfficePolicySection, PolicyField> = {
  voicemail_pin: 'voicemail',
  recording: 'recording',
  transcription: 'transcription',
  ai_call_monitoring: 'ai_call_monitoring',
  display_number: 'display_number',
  operational_hours: 'business_hours',
};

/** Fields an office may govern at all. Anything else has no office tier. */
export const OFFICE_GOVERNED_FIELDS: PolicyField[] =
  OFFICE_POLICY_SECTIONS.map((section) => SECTION_FIELD[section]);

export type PolicySource = 'company' | 'office' | 'user' | 'none';
export type PolicyLockedBy = 'company' | 'office' | null;

export interface TierState {
  apply: boolean;
  locked: boolean;
  /** Whether this tier holds a value for the field at all. */
  hasValue: boolean;
}

export interface EffectivePolicy {
  /** The value that wins, or null when no tier holds one. */
  value: any;
  /** Which tier the winning value came from. */
  source: PolicySource;
  /** Which tier locked the field, if any. */
  lockedBy: PolicyLockedBy;
  /** Whether the person may change it. Exactly `lockedBy === null`. */
  editable: boolean;
  company: TierState;
  office: TierState;
  /** Whether the person has saved anything of their own here. */
  userHasValue: boolean;
  /** False when this field has no office tier (`regional`, `role`). */
  officeGoverned: boolean;
}

export interface EffectivePolicyInput {
  /** The company record's settings blob, or null when no company record exists. */
  company: any;
  /**
   * The office's settings for this field, or null. Null is the state of every
   * office on the platform today: `site_policy_sections` held 0 rows across all
   * 82 tenants when this was written.
   */
  office: any;
  /** The person's own settings blob, or null. */
  user: any;
  field: PolicyField;
  /**
   * Whether an office may govern this field at all.
   *
   * Omitted, this is `OFFICE_GOVERNED_FIELDS.indexOf(field) !== -1`, which is
   * exactly what it has always been. It is an input rather than a lookup only
   * so the C5 feature table — which declares the levels of every feature,
   * including ones that are not `PolicyField`s — can answer for its own rows
   * instead of a second list having to be kept in step with it.
   *
   * `tests/settings-resolver-test.cjs` asserts the two answers are identical
   * for all nine features the table and the deployed registry share, so this
   * cannot become a way of quietly disagreeing with the switch.
   */
  officeGoverned?: boolean;
}

const valueAt = (settings: any, field: PolicyField): any =>
  settings == null ? undefined : readPath(settings, ruleNodePath(field));

/**
 * Resolve one field across the three tiers.
 *
 * Transcribed from `resolveSettingsHierarchy` and `resolve_policy_node`. The
 * shape of the branching is kept deliberately close to theirs, including the
 * two places where a lock reaches down and adopts the person's stored value,
 * because a tidier rewrite is how two implementations of one rule start to
 * disagree.
 */
export const resolveEffectivePolicy = ({
  company,
  office,
  user,
  field,
  officeGoverned: officeGovernedInput,
}: EffectivePolicyInput): EffectivePolicy => {
  const officeGoverned =
    officeGovernedInput === undefined
      ? OFFICE_GOVERNED_FIELDS.indexOf(field) !== -1
      : officeGovernedInput === true;

  const companyFlags: RuleFlags = readRuleFlags(company, field);
  /* An office may not govern what the registry did not give it. Reading flags
     off an office blob for `regional` would invent a second owner for the
     office clock, which the deployed registry explicitly refuses. */
  const officeFlags: RuleFlags = officeGoverned
    ? readRuleFlags(office, field)
    : { apply: false, locked: false };

  const companyValue = valueAt(company, field);
  const officeValue = officeGoverned ? valueAt(office, field) : undefined;
  const userValue = valueAt(user, field);

  const companyHasValue = companyValue !== undefined;
  const officeHasValue = officeValue !== undefined;
  const userHasValue = userValue !== undefined;

  let value: any = undefined;
  let source: PolicySource = 'none';
  let lockedBy: PolicyLockedBy = null;

  if (companyFlags.apply && companyHasValue) {
    value = companyValue;
    source = 'company';
  }

  if (companyFlags.locked) {
    lockedBy = 'company';
    /* A company lock with nothing applied does not erase the person's setting.
       It freezes it. */
    if (source === 'none' && userHasValue) {
      value = userValue;
      source = 'user';
    }
  } else {
    if (officeFlags.apply && officeHasValue) {
      value = officeValue;
      source = 'office';
    }
    if (officeFlags.locked) {
      lockedBy = 'office';
      if (source === 'none' && userHasValue) {
        value = userValue;
        source = 'user';
      }
    } else if (userHasValue) {
      value = userValue;
      source = 'user';
    }
  }

  return {
    value: value === undefined ? null : value,
    source,
    lockedBy,
    editable: lockedBy === null,
    company: {
      apply: companyFlags.apply,
      locked: companyFlags.locked,
      hasValue: companyHasValue,
    },
    office: {
      apply: officeFlags.apply,
      locked: officeFlags.locked,
      hasValue: officeHasValue,
    },
    userHasValue,
    officeGoverned,
  };
};

/* ---- What to tell the person looking at the control --------------------- */

/**
 * One sentence saying where this setting comes from and whether they may change
 * it. This is the "effective setting metadata" a person's settings page has
 * never shown: today it either lets them edit, or greys the control with
 * COMPANY_LOCK_WORDING, and an office lock is invisible in both directions.
 *
 * Written for the person, not the model: it says what happens, and never uses
 * the words apply, locked, override, tier or scope.
 */
export const describeEffectivePolicy = (resolved: EffectivePolicy): string => {
  const { source, lockedBy } = resolved;

  if (lockedBy === 'company') {
    if (source === 'company') return 'Your company sets this, and you cannot change it.';
    if (source === 'user')
      return 'Your company has locked this, so your saved choice stays as it is and cannot be changed here.';
    return 'Your company has locked this setting.';
  }

  if (lockedBy === 'office') {
    if (source === 'office') return 'Your location sets this, and you cannot change it.';
    if (source === 'user')
      return 'Your location has locked this, so your saved choice stays as it is and cannot be changed here.';
    return 'Your location has locked this setting.';
  }

  if (source === 'user') return 'This is your own choice. You can change it.';
  if (source === 'office')
    return 'This comes from your location. You can change it for yourself.';
  if (source === 'company')
    return 'This comes from your company. You can change it for yourself.';

  return 'Nobody has set this yet. You can choose it.';
};

/* ---- The same sentences, from the resolver the screens actually use ------ */

/**
 * The shape `settings-lock.ts` returns. Declared structurally rather than
 * imported, so this module stays free of `site-policy-api` and its network
 * client and can go on being tested without a browser.
 */
export interface ResolvedLockLike {
  lockedBy: 'company' | 'office' | null;
  source: 'none' | 'company' | 'office' | 'user';
}

/**
 * THE WIRE. One sentence for a person, built from an ALREADY-RESOLVED lock.
 *
 * `resolveEffectivePolicy` above and `resolveFieldLock` in `settings-lock.ts`
 * are two implementations of one cascade, and this repo does not need two
 * deciding call recording. `settings-lock` is the one the screens call (it
 * delegates to `resolvePolicyNode`, the line-for-line mirror of the switch's
 * `resolve_policy_node`), so it decides; this function contributes only the
 * wording, which is the half `settings-lock` does not have. The two resolvers
 * are pinned to each other by the conformance group in
 * `tests/effective-policy-test.cjs`, so a future divergence fails a test rather
 * than showing somebody the wrong sentence.
 *
 * Why the wording is worth having at all: today a locked control says "Set by
 * your company, so you cannot change it here" and stops. That leaves out the
 * thing the person is actually looking at — which value is in force. When a
 * company locks without applying, THEIR OWN saved choice is what is still
 * running, and telling them only that they cannot change it invites them to
 * assume the company's value replaced theirs. It did not.
 */
export const describeFieldLock = (lock: ResolvedLockLike): string =>
  describeEffectivePolicy({
    value: null,
    source: lock.source,
    lockedBy: lock.lockedBy,
    editable: lock.lockedBy === null,
    company: { apply: false, locked: lock.lockedBy === 'company', hasValue: false },
    office: { apply: false, locked: lock.lockedBy === 'office', hasValue: false },
    userHasValue: lock.source === 'user',
    officeGoverned: true,
  });

/**
 * The sentence for the admin who has to work out why somebody's setting is not
 * doing what they expect. Names the owning level, which the person-facing one
 * deliberately does not dwell on.
 */
export const explainPolicyOwner = (resolved: EffectivePolicy): string => {
  const owner =
    resolved.lockedBy === 'company'
      ? 'the company rule'
      : resolved.lockedBy === 'office'
        ? "the location's rule"
        : resolved.source === 'company'
          ? 'the company rule'
          : resolved.source === 'office'
            ? "the location's rule"
            : resolved.source === 'user'
              ? "the person's own setting"
              : 'nothing';

  if (resolved.source === 'none' && resolved.lockedBy === null)
    return 'No level has set this, so the phone system keeps whatever it does today.';

  const lock = resolved.editable ? 'The person may change it.' : 'The person may not change it.';
  return `The value in force comes from ${owner}. ${lock}`;
};

/* ---- The office tier, honestly ------------------------------------------ */

export interface OfficeTierReadiness {
  /** Whether an office rule exists for this field. */
  configured: boolean;
  /** Whether this field can have an office rule at all. */
  governable: boolean;
  /**
   * What to tell an admin. Not a warning when the tier is simply unused: an
   * unconfigured office is a legitimate state and means "the company rule and
   * the person's own setting decide", which is exactly what happens.
   */
  note: string;
}

/**
 * Whether the middle tier is carrying anything for this field.
 *
 * Worth saying out loud on a screen because of a fact that is true of the whole
 * platform and invisible from any one screen: on 20 September 2026 the office
 * tier held **no rules at all** — `site_policy_sections` had 0 rows against a
 * control of 98 live locations — while the Office Policy screen that writes it
 * was built, deployed and linked. An admin reading "Company -> Location ->
 * Person" on a settings page has no way to tell that the middle word has never
 * applied to them.
 */
export const officeTierReadiness = (
  resolved: EffectivePolicy,
): OfficeTierReadiness => {
  if (!resolved.officeGoverned) {
    return {
      configured: false,
      governable: false,
      note: 'This setting has no location level. The company rule and the person’s own setting decide it.',
    };
  }

  if (resolved.office.apply || resolved.office.locked || resolved.office.hasValue) {
    return {
      configured: true,
      governable: true,
      note: 'This location has its own rule for this setting.',
    };
  }

  return {
    configured: false,
    governable: true,
    note: 'This location has no rule of its own, so the company rule and the person’s own setting decide it.',
  };
};
