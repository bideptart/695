/* Company > Phone rules: what the five sections mean, who reads them, and how
 * each one actually composes across company, office and person.
 * -----------------------------------------------------------------------------
 *
 * The Phone rules screen saves exactly five sections:
 *
 *     operational_hours  recording  display_number  transcription  ai_call_monitoring
 *
 * They look alike on screen — each is a block of settings with one "let people
 * change this themselves" switch — and they are NOT alike underneath. They are
 * read by two different services, one of them has a hard dependency on another,
 * one has a sub-node with a separate owner, and the office tier only counts for
 * two of them in the way the screen implies. An admin who assumes one rule
 * governs all five will be wrong about three of them.
 *
 * This module is that difference, written down and tested, so the screen can be
 * honest and so a later reader does not have to re-derive it from six files.
 *
 *
 * THREE SEPARATE INSTRUCTIONS, again
 *
 * As in src/lib/voicemail-pin-policy.ts, a company can say three different things
 * about any of these sections:
 *
 *   DEFAULT         `apply`  — put the company value on a person
 *   LOCK            `locked` — the person may not change it themselves
 *   REQUIRED VALUE  — a constraint the person's own value must satisfy
 *
 * `apply` and `locked` exist across all five (src/lib/company-rule-flags.ts).
 * A REQUIRED VALUE exists for none of them: there is no "recording must be at
 * least X" anywhere in the record. That is a real and reportable absence, not an
 * oversight in this file — `requiredValue: null` below states it per section, so
 * a screen cannot invent one and a future one has a place to land.
 *
 *
 * WHO READS WHAT (measured over the live fs-xml-api snapshot committed at
 * backend-patches/central-office-policy/voicemail-pin-rollout/live/, 20 Sep 2026)
 *
 * The switch file is 6,385 lines. Occurrences of each section name in it:
 *
 *     recording           119        <- control, known to be read
 *     operational_hours    27        <- control, known to be read
 *     voicemail_pin        16
 *     display_number       15        <- control, known to be read
 *     transcription         1        <- the OFFICE_POLICY_SECTIONS tuple, and nothing else
 *     ai_call_monitoring    1        <- the same tuple, and nothing else
 *
 * A zero needs a control of the same shape, and this one has three: the same
 * grep over the same file finds the three sections that ARE wired, with two
 * orders of magnitude between them and the two that are not. So:
 *
 *   The SWITCH does not read transcription or ai_call_monitoring at all.
 *
 * That is not the same as "inert". `default-api`'s CallTranscribe controller does
 * read them, through SettingsHierarchyService, resolving company -> office ->
 * person. Different service, different moment, and — importantly — a different
 * precedence rule from the switch's. Which is the whole point of this file.
 */

export type PhoneRuleSection =
  | 'operational_hours'
  | 'recording'
  | 'display_number'
  | 'transcription'
  | 'ai_call_monitoring';

/* The sections the Phone rules tab saves, in the order the screen shows them.
   `company-rules-form.tsx` passes this as the `only:` list, so a save replaces
   these five and leaves every other key in the company blob alone. */
export const PHONE_RULE_SECTIONS: readonly PhoneRuleSection[] = [
  'operational_hours',
  'recording',
  'display_number',
  'transcription',
  'ai_call_monitoring',
] as const;

/* The Greetings tab shares the same form and the same record, which is why
   `company-rules-form.tsx` exists at all. It must never appear in the Phone
   rules scope, or one tab's save would wipe the other's work. */
export const GREETINGS_SCOPE = ['greetings'] as const;

export type EnforcementReader = 'switch' | 'default-api' | 'none';

export interface PhoneRuleContract {
  section: PhoneRuleSection;
  /* Plain English, for the screen. */
  label: string;
  /* Which service actually acts on this, named so a claim can be checked. */
  reader: EnforcementReader;
  /* The exact anchor the evidence came from. Kept in the data, not in a comment,
     so a screen can print it in a diagnostics view and an auditor does not have
     to trust prose. */
  readerAnchor: string;
  /* Whether the office tier is resolved for this section on the enforcing path. */
  officeTierResolved: boolean;
  /* Whether a REQUIRED VALUE exists for this section. None do today. */
  requiredValue: null;
  /* Sections that must be ON for this one to have any effect, whatever the
     policy says. Empty for four of the five. */
  dependsOn: readonly PhoneRuleSection[];
  /* Sub-nodes of this section that a rule at this level does NOT govern, and who
     owns them instead. */
  notGoverned: readonly { path: string; ownedBy: string }[];
}

export const PHONE_RULE_CONTRACTS: Record<PhoneRuleSection, PhoneRuleContract> = {
  operational_hours: {
    section: 'operational_hours',
    label: 'When the company is open',
    reader: 'switch',
    readerAnchor: 'fs-xml-api dialplan_service.py effective_policy_node(..., "operational_hours", ...)',
    officeTierResolved: true,
    requiredValue: null,
    dependsOn: [],
    /* office-policy.tsx strips `regional` out of every office draft: "The
       location record owns the timezone. An office-hours rule owns the schedule
       only; copying company regional data here would create a second,
       conflicting owner for the same location clock." The company tier still
       carries `regional`, and it has its OWN flag — POLICY_FIELDS.regional is
       'operational_hours.regional.override', separate from
       POLICY_FIELDS.business_hours. So one visible block on screen is two
       independently locked things. */
    notGoverned: [{ path: 'operational_hours.regional', ownedBy: 'the location record, per office' }],
  },
  recording: {
    section: 'recording',
    label: 'Recording calls',
    reader: 'switch',
    readerAnchor: 'fs-xml-api dialplan_service.py effective_policy_node(..., "recording", ...)',
    officeTierResolved: true,
    requiredValue: null,
    dependsOn: [],
    /* company_policies.call_recording.mode is a read-only mirror of this
       section — company-policies.tsx carries it through on save rather than
       editing it, precisely so there is one owner. Worth naming because the
       Company policies screen SHOWS a recording mode, and an admin could
       reasonably think changing it there changes recording. It does not. */
    notGoverned: [
      { path: 'company_policies.call_recording.mode', ownedBy: 'this section; the policies screen only mirrors it' },
    ],
  },
  display_number: {
    section: 'display_number',
    label: 'The number people see',
    reader: 'switch',
    readerAnchor: 'fs-xml-api dialplan_service.py effective_policy_node(..., "display_number", ...)',
    officeTierResolved: true,
    requiredValue: null,
    dependsOn: [],
    notGoverned: [],
  },
  transcription: {
    section: 'transcription',
    label: 'Writing calls out as text',
    reader: 'default-api',
    readerAnchor: 'default-api controllers/CallTranscribe centralToggle(hierarchy, "transcription")',
    /* Resolved, but conditionally: centralToggle returns null unless
       `office_policy_versions[section]` is non-zero, and then the legacy
       company->person read is used instead. So the office tier counts only once
       an office row has actually been saved for this section. */
    officeTierResolved: true,
    requiredValue: null,
    dependsOn: [],
    notGoverned: [],
  },
  ai_call_monitoring: {
    section: 'ai_call_monitoring',
    label: 'AI watching calls',
    reader: 'default-api',
    readerAnchor: 'default-api controllers/CallTranscribe centralToggle(hierarchy, "ai_call_monitoring")',
    officeTierResolved: true,
    requiredValue: null,
    /* THE PER-FEATURE DIFFERENCE THAT MATTERS.
       CallTranscribe computes `monitor = transcribe && (central ? central.value
       : legacyMonitor)`. Transcription being off defeats AI monitoring no matter
       what any tier says about it — including a company that has applied AND
       locked it on. No other section on this screen behaves that way, and the
       screen currently gives no hint of it. */
    dependsOn: ['transcription'],
    notGoverned: [],
  },
};

/* The `only:` list for one tab of the shared form.
 *
 * The bug this guards against is the reason company-rules-form.tsx has a comment
 * about it: the Phone rules tab and the Greetings tab render from one form
 * instance over one record. If either tab's save scope included the other's keys,
 * whichever was saved second would write back a stale copy of the first. The two
 * scopes are therefore required to be disjoint, and `phoneRuleSaveScope` is the
 * only place that decides it.
 */
export const phoneRuleSaveScope = (tab: 'rules' | 'greetings'): string[] =>
  tab === 'rules' ? [...PHONE_RULE_SECTIONS] : [...GREETINGS_SCOPE];

export const saveScopesAreDisjoint = (): boolean => {
  const rules = new Set(phoneRuleSaveScope('rules'));
  return phoneRuleSaveScope('greetings').every((key) => !rules.has(key));
};

/* ------------------------------------------------------- resolving one section
 *
 * The same algebra as resolvePinRule in src/lib/voicemail-pin-policy.ts, which is
 * itself the port of resolve_policy_node(). Re-exported through this module so a
 * phone-rules screen does not have to import a voicemail file to resolve a
 * recording rule.
 */
export {
  resolvePinRule as resolvePhoneRule,
  readPinFlags as readPhoneRuleFlags,
  type ResolvedRule,
  type PolicyScope,
  type PinRuleFlags as PhoneRuleFlags,
} from '@/lib/voicemail-pin-policy';

import {
  resolvePinRule,
  readPinFlags,
  type PolicyScope,
  type ResolvedRule,
} from '@/lib/voicemail-pin-policy';

export interface PhoneRuleOutcome {
  section: PhoneRuleSection;
  resolved: ResolvedRule<Record<string, any>>;
  /* True when the resolved rule will have no effect because a section it depends
     on is off. The policy is still saved and still correct; it simply cannot act. */
  defeatedByDependency: boolean;
  /* Which dependency defeated it, for the message. */
  defeatedBy: PhoneRuleSection | null;
  /* What a person may do about this on their own phone. */
  personMayChange: boolean;
  /* Where the effective value came from. */
  source: PolicyScope;
}

const enabledOf = (node: unknown): boolean => {
  if (typeof node === 'boolean') return node;
  if (!node || typeof node !== 'object') return false;
  const value = (node as Record<string, any>).enabled;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.trim().toUpperCase() === 'YES' || value.trim() === 'true';
  return false;
};

export interface TierNodes {
  company?: unknown;
  office?: unknown;
  person?: unknown;
}

/* Resolve one section across its tiers, then apply that section's own
   per-feature rules. `siblings` supplies the already-resolved outcome of any
   section this one depends on, so the caller controls the order and there is no
   recursion to reason about. */
export const resolvePhoneRuleSection = (
  section: PhoneRuleSection,
  tiers: TierNodes,
  siblings: Partial<Record<PhoneRuleSection, PhoneRuleOutcome>> = {},
): PhoneRuleOutcome => {
  const contract = PHONE_RULE_CONTRACTS[section];
  const resolved = resolvePinRule(
    tiers.company ?? null,
    /* The office tier is dropped for a section whose enforcing reader does not
       resolve it. Keeping it would make the screen show an effective value the
       reader will never produce — which is precisely the inert-control shape
       this programme exists to remove. Today every section's contract says
       `officeTierResolved: true`; the branch stays because the evidence that
       makes it true is measured, not permanent. */
    contract.officeTierResolved ? (tiers.office ?? null) : null,
    tiers.person ?? null,
  );

  let defeatedBy: PhoneRuleSection | null = null;
  for (const dependency of contract.dependsOn) {
    const sibling = siblings[dependency];
    const on = sibling ? enabledOf(sibling.resolved.value) : false;
    if (!on) {
      defeatedBy = dependency;
      break;
    }
  }

  return {
    section,
    resolved,
    defeatedByDependency: defeatedBy !== null,
    defeatedBy,
    personMayChange: resolved.lockedBy === null,
    source: resolved.source,
  };
};

/* All five, in dependency order, so `ai_call_monitoring` sees the real
   transcription outcome rather than a guess. */
export const resolveAllPhoneRules = (
  tiers: Record<PhoneRuleSection, TierNodes>,
): Record<PhoneRuleSection, PhoneRuleOutcome> => {
  const out = {} as Record<PhoneRuleSection, PhoneRuleOutcome>;
  const ordered = [...PHONE_RULE_SECTIONS].sort(
    (a, b) => PHONE_RULE_CONTRACTS[a].dependsOn.length - PHONE_RULE_CONTRACTS[b].dependsOn.length,
  );
  ordered.forEach((section) => {
    out[section] = resolvePhoneRuleSection(section, tiers[section] || {}, out);
  });
  return out;
};

/* --------------------------------------------------------------- honest labels
 *
 * One sentence per section saying what will actually happen, including when the
 * answer is "nothing yet". The programme's rule is that a screen must not imply a
 * guarantee it cannot keep, and these are the words for it.
 */
export const enforcementLabel = (section: PhoneRuleSection): string => {
  const contract = PHONE_RULE_CONTRACTS[section];
  switch (contract.reader) {
    case 'switch':
      return 'The call switch acts on this.';
    case 'default-api':
      return 'Acted on when a call is processed, not by the call switch.';
    default:
      return 'Saved, but nothing reads this yet.';
  }
};

export const describePhoneRuleOutcome = (outcome: PhoneRuleOutcome): string => {
  const contract = PHONE_RULE_CONTRACTS[outcome.section];
  if (outcome.defeatedByDependency) {
    return `${contract.label} cannot take effect while ${
      PHONE_RULE_CONTRACTS[outcome.defeatedBy!].label.toLowerCase()
    } is off, whatever this rule says.`;
  }
  const where =
    outcome.source === 'company'
      ? 'the company rule'
      : outcome.source === 'office'
        ? 'this office'
        : outcome.source === 'person'
          ? "the person's own setting"
          : 'nothing — no rule is set at any level';
  const lock = outcome.personMayChange
    ? 'The person may change it.'
    : `Locked by ${outcome.resolved.lockedBy}.`;
  return `${contract.label}: taken from ${where}. ${lock}`;
};

/* Warnings an admin should see BEFORE saving, not after. Each is a real
   consequence of the per-feature differences above. */
export const phoneRuleSaveWarnings = (
  outcomes: Record<PhoneRuleSection, PhoneRuleOutcome>,
): string[] => {
  const warnings: string[] = [];
  PHONE_RULE_SECTIONS.forEach((section) => {
    const outcome = outcomes[section];
    if (!outcome) return;
    if (outcome.defeatedByDependency) {
      warnings.push(describePhoneRuleOutcome(outcome));
    }
  });
  PHONE_RULE_SECTIONS.forEach((section) => {
    PHONE_RULE_CONTRACTS[section].notGoverned.forEach((note) => {
      warnings.push(`${note.path} is not changed by this screen — it is owned by ${note.ownedBy}.`);
    });
  });
  return warnings;
};

/* Exported for the tests and for a diagnostics view: the flag read, on its own,
   so the three instructions can be asserted independently of each other. */
export const phoneRuleInstructions = (node: unknown) => {
  const flags = readPinFlags(node);
  return {
    /* DEFAULT: put the company value on a new person. */
    isDefault: flags.apply,
    /* LOCK: the person may not change it. Asserts no value. */
    isLocked: flags.locked,
    /* REQUIRED VALUE: none of these five sections has one. */
    requiredValue: null as null,
  };
};
