/* DEFAULT, LOCK and REQUIRED VALUE are three instructions, not one.
 *
 * -----------------------------------------------------------------------------
 * THE DEFECT THIS EXISTS FOR, AND IT IS LIVE
 *
 * Company → Phone rules (`/admin-settings/company/phone-rules`) draws two
 * switches per governed rule, and they are the right two:
 *
 *     Give this to everyone   ->  apply    "copy the company value onto people"
 *     Lock it                 ->  locked   "nobody may change it on their phone"
 *
 * `src/lib/company-rule-flags.ts` separated those two, and the switches were
 * built. What was never built is the sentence that says what the PAIR means.
 * The page's own footer still described the single switch that was replaced —
 * "leave it off and the company setting stands for everyone" — which is the
 * exact opposite of what happens. Left off, `apply` is false: the company value
 * is copied onto nobody.
 *
 * So the combination an admin is most likely to choose for a rule they care
 * about — Lock it ON, Give this to everyone OFF, because "lock" sounds like the
 * strong one — does this:
 *
 *     nobody receives the value, and everybody is frozen at whatever they had.
 *
 * On 181 on 20 September 2026 that is not a hypothetical. 4,162 of 4,166 people
 * have automatic recording switched OFF. An admin who turns recording on in the
 * company record and sets only the lock has, in the product's own words, "set
 * call recording for everyone" — and has recorded nobody, permanently, with the
 * switch that would have fixed it now greyed out on all 4,162 phones.
 *
 * -----------------------------------------------------------------------------
 * THE THREE INSTRUCTIONS, KEPT APART
 *
 *     Default         "use this unless an allowed exception exists"
 *     Lock            "the person cannot change the effective setting"
 *     Required value  "recording must be ON"
 *
 * A LOCK DOES NOT ASSERT A VALUE. It freezes whatever is in force. An admin who
 * wants everyone recorded needs BOTH a value and a lock. That is the whole
 * content of this module: it reads the pair of flags plus whether the company
 * node actually carries a value, and answers what will happen — in words, before
 * the admin saves, rather than in a support ticket six weeks later.
 *
 * -----------------------------------------------------------------------------
 * PRECEDENCE AND VALUE-SHAPE ARE PER FIELD. NO GLOBAL RULE IS INVENTED HERE.
 *
 * "Does this rule carry a value?" has a different answer per field and there is
 * no general way to ask it. `recording` carries `automatic.enabled`;
 * `transcription` is a bare boolean in some records and `{enabled}` in others;
 * `operational_hours` carries a weekly schedule; `regional` carries a country
 * and a clock. VALUE_PROBE below states each one explicitly and is the only
 * place in this module that knows any field's shape. A field with no probe is
 * reported as `unknown`, never as "no value" — claiming a company has set
 * nothing when the reader simply does not understand the field is the failure
 * this project keeps paying for.
 *
 * The CASCADE is not reimplemented here at all. `resolvePolicyNode` in
 * `recording-policy.ts` mirrors the switch's `resolve_policy_node`
 * (dialplan_service.py:1958) and `settings-lock.ts` already calls it. A fourth
 * copy of the rule that decides call recording is a fourth thing to keep in
 * step.
 *
 * -----------------------------------------------------------------------------
 * NO I/O, NO REACT. See tests/policy-instruction-test.cjs.
 */

import {
  RULE_FIELDS,
  readRuleFlags,
  readPath,
  ruleNodePath,
  type PolicyField,
} from '@/lib/company-rule-flags';

/* ---- Does this field's node actually carry a value? --------------------- */

/**
 * How to tell whether a company (or office) node for one field holds a real
 * setting, as opposed to holding only the two flags.
 *
 * `null` means "this field has no probe": its value shape has not been read out
 * of the deployed record, so nothing is claimed about it. See `ValueState`.
 *
 * Every probe below is written against a shape read from 181 on 20 September
 * 2026 and is deliberately tolerant of the legacy shape beside it, because both
 * are in the data. None of them guesses.
 */
export type ValueState = 'set' | 'empty' | 'unknown';

const isFilled = (value: unknown): boolean => {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value as object).length > 0;
  return true;
};

/**
 * "Set" here means THE COMPANY HAS EXPRESSED A CHOICE, not "the choice is on".
 *
 * The two are different and conflating them is the same mistake in miniature:
 * a company that has saved `recording.automatic.enabled = false` HAS decided
 * something — everyone off — and applying that is a real instruction. Whether
 * the choice is on is a separate question, asked by `readValueOn` below and
 * used only where "must be ON" is what the admin asked for.
 */
const VALUE_PROBE: Record<PolicyField, ((node: any) => ValueState) | null> = {
  /* Shape read from 181, tenant mcm_1788249250757:
       { apply, locked, override, automatic: {label,value,enabled,recording_on},
         on_demand: {...} }
     An explicit boolean `enabled` is a decision either way. No `automatic` node
     at all is a rule nobody has opened. */
  recording: (node) => {
    if (!node || typeof node !== 'object') return 'empty';
    const automatic = (node as any).automatic;
    if (!automatic || typeof automatic !== 'object') return 'empty';
    return typeof (automatic as any).enabled === 'boolean' ? 'set' : 'empty';
  },

  /* Both live shapes: a bare boolean from before these grew flags, and
     `{enabled, apply, locked, override}` since (mcm_1787817157170). A node that
     holds only flags and no `enabled` has never been decided. */
  transcription: (node) => {
    if (typeof node === 'boolean') return 'set';
    if (!node || typeof node !== 'object') return 'empty';
    return typeof (node as any).enabled === 'boolean' ? 'set' : 'empty';
  },
  ai_call_monitoring: (node) => {
    if (typeof node === 'boolean') return 'set';
    if (!node || typeof node !== 'object') return 'empty';
    return typeof (node as any).enabled === 'boolean' ? 'set' : 'empty';
  },

  /* Shape read from 181: `{ type: '24_hours', holidays: [], regional: {...} }`.
     `type` is the decision — `24_hours` means always open and carries no weekly
     schedule at all, so probing `value` alone would report a configured company
     as unset. The weekly shape (`value`, read by `getWeeklyScheduleName`) counts
     too. */
  business_hours: (node) => {
    if (!node || typeof node !== 'object') return 'empty';
    return isFilled((node as any).type) || isFilled((node as any).value) ? 'set' : 'empty';
  },

  /* Shape read from 181: `regional: { timezone: {label,value}, apply, locked,
     override }` — a clock and NO country. Half-set is set: the switch reads the
     clock on its own (`business_hours_state`, dialplan_service.py:2225) and
     will use it. */
  regional: (node) => {
    if (!node || typeof node !== 'object') return 'empty';
    const zone = readPath(node, 'timezone.value');
    const country = readPath(node, 'country.value');
    return isFilled(zone) || isFilled(country) ? 'set' : 'empty';
  },

  /* Shape read from 181:
       `{ masking: {type:'N', label:'None', value:''}, incoming: {label:'Yes', value:true} }`
     `masking.value` is EMPTY on that record and the rule is still configured —
     `type: 'N'` is the choice "show the real number". Probing `masking.value`
     would have reported a decided company as undecided, which is the false
     accusation this module refuses to make. */
  display_number: (node) => {
    if (!node || typeof node !== 'object') return 'empty';
    return isFilled(readPath(node, 'masking.type')) ? 'set' : 'empty';
  },

  /* NO PROBE, DELIBERATELY.
   *
   * The stored node is `voicemail_pin: { users: [], value: '', override: false,
   * voicemail_to_text: 'YES' }` (181, mcm_1787817157170), and the company-wide
   * PIN rule this app actually enforces is read from somewhere else entirely —
   * `settings.company_policies.voicemail.min_pin_length`, in
   * `company-policy.ts`. Which of `value`, `voicemail_to_text` or the
   * `company_policies` minimum constitutes "the company has set the voicemail
   * rule" has not been established from the deployed readers, so nothing is
   * claimed. `unknown` withdraws the warnings rather than guessing; see
   * `readPolicyInstruction`.
   */
  voicemail: null,

  /* `role` is not resolved by this cascade — `CompanyPolicyLock` filters it out
     of both violation lists, and the roles lane owns it. No probe, and this
     module must not grow one: a wrong answer about a role assignment is the one
     answer on this screen nobody can afford. */
  role: null,

  /* CA-B6. All five share one shape — `writeSupervisionField` in
     supervision-recording-policy.ts always writes `{apply, locked, override,
     value}` — so one probe covers all five: a stored `value` (including an
     explicit `false`) is a decision, its absence is not. None of these five is
     read on any live path yet; see that module's ENFORCEMENT registry. */
  barge_announce: (node) => (isFilled((node as any)?.value) ? 'set' : 'empty'),
  recording_direction: (node) => (isFilled((node as any)?.value) ? 'set' : 'empty'),
  recording_pause_allowed: (node) => (isFilled((node as any)?.value) ? 'set' : 'empty'),
  recording_on_conference: (node) => (isFilled((node as any)?.value) ? 'set' : 'empty'),
  external_transfer_scope: (node) => (isFilled((node as any)?.value) ? 'set' : 'empty'),
};

/**
 * Whether the decided value is ON, for the fields where "on" means anything.
 *
 * Kept apart from `readValueState` on purpose. "The company has decided" and
 * "the company has decided YES" are the two halves an admin merges when they
 * think a lock turns something on.
 */
export type ValueOn = 'on' | 'off' | 'unknown';

const ON_PROBE: Record<PolicyField, ((node: any) => ValueOn) | null> = {
  recording: (node) => {
    const automatic = node && typeof node === 'object' ? (node as any).automatic : null;
    if (!automatic || typeof (automatic as any).enabled !== 'boolean') return 'unknown';
    return (automatic as any).enabled ? 'on' : 'off';
  },
  transcription: (node) => {
    if (typeof node === 'boolean') return node ? 'on' : 'off';
    if (!node || typeof node !== 'object') return 'unknown';
    return typeof (node as any).enabled === 'boolean'
      ? ((node as any).enabled ? 'on' : 'off')
      : 'unknown';
  },
  ai_call_monitoring: (node) => {
    if (typeof node === 'boolean') return node ? 'on' : 'off';
    if (!node || typeof node !== 'object') return 'unknown';
    return typeof (node as any).enabled === 'boolean'
      ? ((node as any).enabled ? 'on' : 'off')
      : 'unknown';
  },
  /* These four are not on/off settings at all. A time zone is not "on". */
  business_hours: null,
  regional: null,
  display_number: null,
  voicemail: null,
  role: null,

  /* CA-B6. `recording_pause_allowed` is a real boolean — the other four are
     enums (an announce mode, a direction, a conference behaviour, a scope) and
     are not "on" or "off" any more than a time zone is. */
  recording_pause_allowed: (node) => {
    const value = node && typeof node === 'object' ? (node as any).value : undefined;
    return typeof value === 'boolean' ? (value ? 'on' : 'off') : 'unknown';
  },
  barge_announce: null,
  recording_direction: null,
  recording_on_conference: null,
  external_transfer_scope: null,
};

/**
 * Whether this field is an on-or-off setting AT ALL.
 *
 * Separate from `readValueOn` returning `unknown`, and the distinction matters:
 * "a time zone is not on or off" is a fact about the field, while "this company
 * has not decided" is a fact about one record. Folding them together made
 * `checkRequiredValue` tell an admin with no company record that call recording
 * is not an on-or-off setting, which is nonsense.
 */
export const isOnOffField = (field: PolicyField): boolean => ON_PROBE[field] !== null;

/** Whether the company's decided value for an on/off rule is on. */
export const readValueOn = (settings: unknown, field: PolicyField): ValueOn => {
  const probe = ON_PROBE[field];
  if (!probe) return 'unknown';
  if (settings === undefined || settings === null) return 'unknown';
  const node = readPath(settings, ruleNodePath(field));
  if (node === undefined) return 'unknown';
  return probe(node);
};

/** Whether this field's value shape is known to this module at all. */
export const hasValueProbe = (field: PolicyField): boolean => VALUE_PROBE[field] !== null;

/**
 * Whether a settings blob holds a real value for one field.
 *
 * `unknown` when the field has no probe. It is NOT folded into `empty`: the
 * warnings below all hinge on "the admin set a lock but no value", and firing
 * that at somebody because the reader does not understand the field would be a
 * false accusation on a screen that governs call recording.
 */
export const readValueState = (settings: unknown, field: PolicyField): ValueState => {
  const probe = VALUE_PROBE[field];
  if (!probe) return 'unknown';
  if (settings === undefined || settings === null) return 'empty';
  const node = readPath(settings, ruleNodePath(field));
  if (node === undefined) return 'empty';
  return probe(node);
};

/* ---- The four things the pair of switches can say ----------------------- */

/**
 * What the two switches, taken together with whether a value is present,
 * actually instruct.
 *
 *   silent           no opinion at all. Nothing copied, nothing frozen.
 *   default-only     a value people receive and may then change.
 *   lock-only        ⚠ nothing copied, everybody frozen where they stand.
 *   required-value   a value people receive and may not change. The strong one.
 *   empty-default    "give this to everyone" with nothing to give.
 */
export type InstructionKind =
  | 'silent'
  | 'default-only'
  | 'lock-only'
  | 'required-value'
  | 'empty-default';

export interface PolicyInstruction {
  field: PolicyField;
  apply: boolean;
  locked: boolean;
  valueState: ValueState;
  kind: InstructionKind;
  /** Whether a value is actually asserted onto people. `locked` alone is not. */
  assertsValue: boolean;
  /** Whether people are prevented from changing the effective setting. */
  preventsChange: boolean;
  /**
   * The sentence that names a trap, or null when there is none. Only ever set
   * for a combination that does something other than what its name suggests —
   * a warning on every card teaches admins to ignore warnings.
   */
  warning: string | null;
  /** What will happen, in one sentence, whether or not there is a warning. */
  consequence: string;
  /** True when the record still carries only the old single `override` flag. */
  isLegacy: boolean;
}

/** How each field is named to an admin, so a sentence reads as English. */
export const FIELD_NOUN: Record<PolicyField, string> = {
  recording: 'call recording',
  transcription: 'automatic transcription',
  ai_call_monitoring: 'AI call monitoring',
  business_hours: 'opening hours',
  regional: 'country and time zone',
  display_number: 'the number people show',
  voicemail: 'the voicemail PIN rule',
  role: 'the role',
  barge_announce: 'whether a supervisor barge announces itself',
  recording_direction: 'which direction of a call is recorded',
  recording_pause_allowed: 'whether a person may pause their own recording',
  recording_on_conference: 'what happens to a recording on a conference',
  external_transfer_scope: 'whether external-transfer permission is company-wide or per office',
};

/**
 * `unknown` NEVER produces `empty-default`. With no probe the only honest
 * classifications are the two that do not mention a value at all: what the two
 * flags say, and nothing more.
 */
const classify = (
  apply: boolean,
  locked: boolean,
  valueState: ValueState,
): InstructionKind => {
  const empty = valueState === 'empty';
  if (apply && locked) return empty ? 'empty-default' : 'required-value';
  if (apply) return empty ? 'empty-default' : 'default-only';
  if (locked) return 'lock-only';
  return 'silent';
};

/**
 * Read one field's instruction out of a company settings blob.
 *
 * `settings` is the company record's settings object as the Phone rules form
 * holds it, so this can be called on every keystroke from unsaved form state —
 * which is the point. The warning has to arrive before Save, not after.
 */
export const readPolicyInstruction = (
  settings: unknown,
  field: PolicyField,
): PolicyInstruction => {
  const flags = readRuleFlags(settings ?? null, field);
  const valueState = readValueState(settings, field);
  const kind = classify(flags.apply, flags.locked, valueState);
  const noun = FIELD_NOUN[field] ?? String(field);

  let warning: string | null = null;
  let consequence: string;

  switch (kind) {
    case 'silent':
      consequence = `Your company has no opinion on ${noun}. Everyone keeps what they have and may change it.`;
      break;

    case 'default-only':
      consequence = `Everyone gets your company's ${noun}, and may change it on their own phone afterwards.`;
      break;

    case 'required-value':
      consequence = `Everyone gets your company's ${noun} and nobody can change it.`;
      break;

    case 'lock-only':
      /* The whole reason this module exists. Named as a consequence an admin can
         picture — people, not flags — and never as "invalid": it is a legitimate
         instruction ("hands off, freeze what they have"), it is simply almost
         never the one somebody means when they tick a box called Lock it. */
      warning =
        `Locking does not switch anything on. Everyone keeps ${noun} exactly as they have it today — ` +
        `including anyone who has it switched off — and can no longer change it. ` +
        `To set ${noun} for everyone, turn on "Give this to everyone" as well.`;
      consequence = `Nobody's ${noun} changes. Everyone is held at whatever they have now.`;
      break;

    case 'empty-default':
      warning =
        `There is nothing to give. "Give this to everyone" is on, but your company has not set ${noun}, ` +
        `so nothing will be copied onto anyone.` +
        (flags.locked ? ` The lock still applies: people keep what they have and cannot change it.` : '');
      consequence = flags.locked
        ? `Nothing is copied, and everyone is held at whatever they have now.`
        : `Nothing is copied. Everyone keeps what they have and may change it.`;
      break;
  }

  /* `unknown` means THE PROBE IS MISSING, not that the value is missing. Every
     warning above hinges on knowing whether a value is there, so all of them are
     withdrawn and the limit is stated rather than hidden. A screen that says
     "you locked this and set nothing" to an admin who set something is worse
     than a screen that says nothing. */
  if (valueState === 'unknown') {
    warning = null;
    consequence = flags.locked
      ? `Nobody can change ${noun} on their own phone. Whether your company also sets a value for it is not something this page can read.`
      : flags.apply
        ? `Your company's ${noun} is copied onto everyone, and they may change it afterwards.`
        : `Your company has no opinion on ${noun}.`;
  }

  return {
    field,
    apply: flags.apply,
    locked: flags.locked,
    valueState,
    kind,
    /* A lock asserts nothing. This is the one line the whole module is for. */
    assertsValue: flags.apply && valueState === 'set',
    preventsChange: flags.locked,
    warning,
    consequence,
    isLegacy: flags.isLegacy,
  };
};

/**
 * The field a stored node path belongs to, or null.
 *
 * The Phone rules screen draws its cards by NODE PATH (`operational_hours`,
 * `operational_hours.regional`) because that is what the form writes, while
 * everything in this module is keyed by FIELD (`business_hours`, `regional`).
 * The mapping is derived from `ruleNodePath` rather than written out a second
 * time — this is the naming false negative that has bitten this project
 * repeatedly, and a hand-kept second list is how it bites again.
 *
 * The trailing `.override` is tolerated so a caller holding a POLICY_FIELDS
 * path resolves too.
 */
export const fieldForNodePath = (path: string): PolicyField | null => {
  const wanted = `${path ?? ''}`.replace(/\.override$/, '');
  return RULE_FIELDS.find((field) => ruleNodePath(field) === wanted) ?? null;
};

/** Every governed field at once, for the screen that draws them all. */
export const readAllPolicyInstructions = (
  settings: unknown,
): Record<PolicyField, PolicyInstruction> => {
  const out = {} as Record<PolicyField, PolicyInstruction>;
  RULE_FIELDS.forEach((field) => {
    out[field] = readPolicyInstruction(settings, field);
  });
  return out;
};

/* ---- The required-value question, asked directly ------------------------ */

export interface RequiredValueCheck {
  /** Whether the admin's stated intent is actually in force. */
  satisfied: boolean;
  /** What is missing, in the order it must be fixed. */
  missing: ('value' | 'switch-on' | 'apply' | 'lock')[];
  /** One sentence naming what to do, or confirming it is done. */
  advice: string;
}

/**
 * "I want <field> ON for everyone, with no exceptions." Is that what the record
 * says?
 *
 * Three separate things have to be true and an admin has no way to see that
 * from the screen: the company has to HOLD the value, it has to be APPLIED, and
 * it has to be LOCKED. This answers the question the Phone rules page invites
 * and cannot currently answer.
 *
 * `noExceptions` false asks only for the first two: a default everybody starts
 * with and may then change.
 */
export const checkRequiredValue = (
  settings: unknown,
  field: PolicyField,
  {
    noExceptions = true,
    mustBeOn = false,
  }: { noExceptions?: boolean; mustBeOn?: boolean } = {},
): RequiredValueCheck => {
  const instruction = readPolicyInstruction(settings, field);
  const noun = FIELD_NOUN[field] ?? String(field);
  const missing: ('value' | 'switch-on' | 'apply' | 'lock')[] = [];

  if (instruction.valueState === 'unknown') {
    return {
      satisfied: false,
      missing: [],
      advice: `This page cannot tell whether ${noun} carries a value, so it cannot say whether your rule is in force.`,
    };
  }

  if (mustBeOn) {
    if (!isOnOffField(field)) {
      return {
        satisfied: false,
        missing: [],
        advice: `${noun} is not an on-or-off setting, so "must be on" does not apply to it.`,
      };
    }
    /* "Recording must be ON" is a REQUIRED VALUE, and a required value that is
       off is not satisfied by any amount of applying or locking. This is the
       third instruction, asked in its own right. A company that has decided
       nothing has not decided ON, so `unknown` counts as missing here — unlike
       in the warnings above, where an unreadable field withdraws the claim.
       The difference is that this question was ASKED: the admin said "I want
       this on", so "I cannot tell that it is" is the honest answer. */
    if (readValueOn(settings, field) !== 'on') missing.push('switch-on');
  } else if (instruction.valueState !== 'set') {
    missing.push('value');
  }

  if (!instruction.apply) missing.push('apply');
  if (noExceptions && !instruction.locked) missing.push('lock');

  if (missing.length === 0) {
    return {
      satisfied: true,
      missing,
      advice: noExceptions
        ? `Everyone gets your company's ${noun} and nobody can change it.`
        : `Everyone starts with your company's ${noun} and may change it.`,
    };
  }

  const steps: string[] = [];
  if (missing.includes('value')) steps.push(`set ${noun} above`);
  if (missing.includes('switch-on')) steps.push(`switch ${noun} on above`);
  if (missing.includes('apply')) steps.push('turn on "Give this to everyone"');
  if (missing.includes('lock')) steps.push('turn on "Lock it"');

  const list =
    steps.length === 1
      ? steps[0]
      : `${steps.slice(0, -1).join(', ')} and ${steps[steps.length - 1]}`;

  return {
    satisfied: false,
    missing,
    advice: `This is not in force yet. To make it so, ${list}.`,
  };
};

/* ---- The whole screen, summarised --------------------------------------- */

export interface InstructionSummary {
  /** Fields whose lock will change nobody's setting, because nothing is applied. */
  lockWithoutValue: PolicyField[];
  /** Fields set to be copied where there is nothing to copy. */
  applyWithoutValue: PolicyField[];
  /** Fields genuinely enforced: value, applied, locked. */
  enforced: PolicyField[];
  /** The one line to show above the Save button, or null when nothing is odd. */
  headline: string | null;
}

const listNouns = (fields: PolicyField[]): string => {
  const nouns = fields.map((field) => FIELD_NOUN[field] ?? String(field));
  if (nouns.length === 1) return nouns[0];
  return `${nouns.slice(0, -1).join(', ')} and ${nouns[nouns.length - 1]}`;
};

/**
 * What the admin is about to save, read back to them.
 *
 * Only the surprising states are named. A page that reports every field every
 * time is a page nobody reads, and the whole value of this is that the one
 * sentence that appears is the one worth stopping for.
 */
export const summariseInstructions = (settings: unknown): InstructionSummary => {
  const all = readAllPolicyInstructions(settings);
  const fields = RULE_FIELDS.filter((field) => all[field].valueState !== 'unknown');

  const lockWithoutValue = fields.filter((field) => all[field].kind === 'lock-only');
  const applyWithoutValue = fields.filter((field) => all[field].kind === 'empty-default');
  const enforced = fields.filter((field) => all[field].kind === 'required-value');

  let headline: string | null = null;
  if (lockWithoutValue.length > 0) {
    headline =
      `You have locked ${listNouns(lockWithoutValue)} without giving anyone a value. ` +
      `That freezes everybody where they are — it does not switch anything on.`;
  } else if (applyWithoutValue.length > 0) {
    headline =
      `You have chosen to give everyone ${listNouns(applyWithoutValue)}, but nothing is set, ` +
      `so nothing will be copied.`;
  }

  return { lockWithoutValue, applyWithoutValue, enforced, headline };
};
