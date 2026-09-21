/* The voicemail cascade: company -> office -> person, through the C5 resolver.
 *
 * -----------------------------------------------------------------------------
 * WHAT THIS IS, AND WHAT IT DELIBERATELY IS NOT
 *
 * It is NOT a resolver. `resolveSetting` in `settings-resolver.ts` is the one
 * resolver, and it calls `resolveEffectivePolicy`, which is the transcription of
 * the two implementations running on 181. This file adds the only thing those
 * cannot do for voicemail: say where each level actually STORES the value.
 *
 * That matters because voicemail is stored in four different shapes:
 *
 *   PIN minimum   company   company_policies.voicemail.min_pin_length   (LIVE)
 *                 office    site_policy_sections['voicemail_pin'].pin_policy
 *   to-text       company   the "Company Default" template's
 *                           settings.voicemail_pin.voicemail_to_text    (LIVE)
 *                 office    site_policy_sections['voicemail_pin'].voicemail_to_text
 *                 person    users.settings.voicemail_pin.voicemail_to_text (LIVE)
 *   to-email      company   settings.voicemail_notify                   (LIVE)
 *                 office    site_policy_sections['voicemail_pin'].voicemail_notify
 *                 person    users.settings.voicemail_notify
 *   retention     see voicemail-retention.ts
 *
 * The ones marked LIVE are read today by something that is running: the company
 * PIN minimum by `VoicemailPinPolicy.js:57` and by `dialplan_service.py:1912`,
 * and to-text by `dist/controllers/VoicemailProcess/index.js:79` (all read on
 * 181, 21 September 2026). Inventing a tidier key for those would have left the
 * old value enforced and the new screen inert, which is the exact failure §9.2
 * of the specification is about. So the normalisers below read where the value
 * REALLY is, and hand the resolver one common shape.
 *
 * -----------------------------------------------------------------------------
 * PRECEDENCE, AND ONE PLACE THIS DIVERGES FROM LANE T
 *
 * Nearest level wins, with a parent lock outranking a child — the rule the
 * switch already runs. For the PIN MINIMUM that is a deliberate divergence from
 * `resolvePinRule` in `voicemail-pin-policy.ts`, which implements STRICTEST
 * WINS (an office may raise the company's floor and never lower it).
 *
 * C10's acceptance test 1 is explicit and is what this file implements:
 * "A company PIN minimum of 6, an office exception of 4, and a person in that
 * office is held to 4." Under strictest-wins that person would be held to 6 and
 * the test could not pass. Both rules are defensible and only one can run.
 *
 * `resolvePinRule` is NOT changed — it governs the lane T rollout screens and
 * nothing here reads it.
 *
 * AUDIT D-1. There is now exactly ONE minimum-length rule on this platform.
 * `resolveRequiredPinLength`, `describeRequiredPinLength` and
 * `pinMinimumDivergence()` implemented and explained the strictest-wins rule
 * the spec rejects, and none of the three had a single consumer outside its own
 * test file. Leaving both was how the next reader would pick the wrong one.
 * `describePinRequirement()` below is what the screens call.
 *
 * -----------------------------------------------------------------------------
 * THE POLICY IS ALWAYS LOCKED. §6.1: "policy always locked - admin sets the
 * rule, person sets the PIN". The PIN itself is never locked and never lives
 * here; `CompanyPolicyLock.js:55` on 181 substitutes a person's stored PIN back
 * into any body that tries to change it under a lock, which is why
 * `voicemail-pin-policy.ts` calls that lock advisory.
 *
 * PURE. No React, no network, no clock of its own. See
 * tests/voicemail-cascade-test.cjs.
 */

import { resolveSetting, sourceTag, type ResolvedSetting, type LockAuthor } from '@/lib/settings-resolver';
import { readRuleFlags } from '@/lib/company-rule-flags';
import { PIN_LENGTH_FLOOR, PIN_LENGTH_CEILING } from '@/lib/voicemail-pin-policy';

/* ---- Keys -------------------------------------------------------------- */

export const VOICEMAIL_PIN_POLICY_KEY = 'voicemail_pin_policy';
export const VOICEMAIL_TO_EMAIL_KEY = 'voicemail_to_email';
export const VOICEMAIL_TO_TEXT_KEY = 'voicemail_to_text';
export const VOICEMAIL_RETENTION_KEY = 'voicemail_retention';

/** The office policy row all four voicemail cascade settings live in. */
export const VOICEMAIL_OFFICE_SECTION = 'voicemail_pin';

export type VoicemailLevel = 'company' | 'office' | 'person';

/* ---- The PIN policy ----------------------------------------------------- */

/** Nothing means "no expiry" and "no lockout"; both are opt-in. */
export interface PinPolicy {
  /** Fewest digits a PIN may have. Clamped to the platform window. */
  minLength: number;
  /** Refuse 1111, 000000 — one digit repeated. */
  noRepeats: boolean;
  /** Refuse 1234 and 4321 — consecutive runs in either direction. */
  noSequences: boolean;
  /** Days before a PIN must be changed, or null for never. */
  expiryDays: number | null;
  /** Wrong entries before the mailbox locks, or null for no lockout. */
  lockoutAttempts: number | null;
}

export const DEFAULT_PIN_POLICY: PinPolicy = {
  minLength: PIN_LENGTH_FLOOR,
  noRepeats: false,
  noSequences: false,
  expiryDays: null,
  lockoutAttempts: null,
};

export const EXPIRY_DAYS_MIN = 1;
export const EXPIRY_DAYS_MAX = 3650;
export const LOCKOUT_ATTEMPTS_MIN = 3;
export const LOCKOUT_ATTEMPTS_MAX = 10;

const asObject = (value: unknown): Record<string, any> => {
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};
};

const clampedInt = (value: unknown, low: number, high: number): number | null => {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const floored = Math.floor(n);
  if (floored < low) return low;
  if (floored > high) return high;
  return floored;
};

/** One stored PIN-policy node, in whatever shape a level wrote it. */
export const readPinPolicy = (raw: unknown): PinPolicy | null => {
  const node = asObject(raw);
  const keys = ['min_length', 'no_repeats', 'no_sequences', 'expiry_days', 'lockout_attempts'];
  if (!keys.some((key) => Object.prototype.hasOwnProperty.call(node, key))) return null;

  return {
    minLength: clampedInt(node.min_length, PIN_LENGTH_FLOOR, PIN_LENGTH_CEILING) ?? PIN_LENGTH_FLOOR,
    noRepeats: node.no_repeats === true,
    noSequences: node.no_sequences === true,
    expiryDays:
      node.expiry_days === null || node.expiry_days === undefined
        ? null
        : clampedInt(node.expiry_days, EXPIRY_DAYS_MIN, EXPIRY_DAYS_MAX),
    lockoutAttempts:
      node.lockout_attempts === null || node.lockout_attempts === undefined
        ? null
        : clampedInt(node.lockout_attempts, LOCKOUT_ATTEMPTS_MIN, LOCKOUT_ATTEMPTS_MAX),
  };
};

/** The stored shape, for a save. The inverse of `readPinPolicy`. */
export const writePinPolicy = (policy: PinPolicy): Record<string, any> => ({
  min_length: clampedInt(policy.minLength, PIN_LENGTH_FLOOR, PIN_LENGTH_CEILING) ?? PIN_LENGTH_FLOOR,
  no_repeats: policy.noRepeats === true,
  no_sequences: policy.noSequences === true,
  expiry_days:
    policy.expiryDays === null ? null : clampedInt(policy.expiryDays, EXPIRY_DAYS_MIN, EXPIRY_DAYS_MAX),
  lockout_attempts:
    policy.lockoutAttempts === null
      ? null
      : clampedInt(policy.lockoutAttempts, LOCKOUT_ATTEMPTS_MIN, LOCKOUT_ATTEMPTS_MAX),
});

/* ---- Checking a PIN against a policy ------------------------------------ */

export type PinRefusal =
  | 'not_digits'
  | 'too_short'
  | 'too_long'
  | 'repeats'
  | 'sequence';

export interface PinVerdict {
  ok: boolean;
  code: PinRefusal | null;
  /** Plain words for the person typing, never the rule's internal name. */
  message: string;
}

const isRepeated = (pin: string): boolean => pin.length > 1 && new Set(pin.split('')).size === 1;

const isSequence = (pin: string): boolean => {
  if (pin.length < 3) return false;
  let up = true;
  let down = true;
  for (let i = 1; i < pin.length; i += 1) {
    const step = pin.charCodeAt(i) - pin.charCodeAt(i - 1);
    if (step !== 1) up = false;
    if (step !== -1) down = false;
  }
  return up || down;
};

/**
 * The one PIN check. The server twin in
 * `backend-patches/c10-voicemail-levels/` has to answer identically — the point
 * of a rule enforced in two places is that both places say the same thing.
 */
export const checkPin = (pin: unknown, policy: PinPolicy = DEFAULT_PIN_POLICY): PinVerdict => {
  const raw = String(pin ?? '').trim();
  const min = clampedInt(policy.minLength, PIN_LENGTH_FLOOR, PIN_LENGTH_CEILING) ?? PIN_LENGTH_FLOOR;

  if (!/^\d+$/.test(raw)) {
    return { ok: false, code: 'not_digits', message: 'A PIN can only contain numbers.' };
  }
  if (raw.length < min) {
    return { ok: false, code: 'too_short', message: `A PIN must be at least ${min} numbers long.` };
  }
  if (raw.length > PIN_LENGTH_CEILING) {
    return {
      ok: false,
      code: 'too_long',
      message: `A PIN can be at most ${PIN_LENGTH_CEILING} numbers long.`,
    };
  }
  if (policy.noRepeats && isRepeated(raw)) {
    return { ok: false, code: 'repeats', message: 'A PIN cannot be the same number over and over.' };
  }
  if (policy.noSequences && isSequence(raw)) {
    return {
      ok: false,
      code: 'sequence',
      message: 'A PIN cannot be numbers in a row, like 1234 or 4321.',
    };
  }
  return { ok: true, code: null, message: '' };
};

/* AUDIT D-1. `pinHasExpired()` and `pinIsLockedOut()` used to live here. Both
   were correct, both were exported, and NOTHING called either — not a screen,
   not the API, not the switch. A pair of functions that decide something
   nothing asks reads as enforcement to the next person who greps for it, so
   they are gone rather than left as evidence of a feature that does not exist.
   `describePinPolicy` below says plainly that the two stored settings are not
   enforced, and that is the only place either is mentioned. */

/* ---- Normalising each level into one shape ------------------------------ */

/* The resolver reads flags and value off ONE node. Each helper below builds that
   node from wherever the level really keeps the value, and carries the flags
   down from the `voicemail_pin` block that already governs all of voicemail. */

const voicemailFlags = (settings: unknown) => readRuleFlags(settings, 'voicemail');

const node = (flags: { apply: boolean; locked: boolean }, value: any) => ({
  apply: flags.apply,
  locked: flags.locked,
  value,
});

/** The company's blob, as the four cascade features. */
export const normaliseCompanyVoicemail = (settings: unknown): Record<string, any> => {
  const root = asObject(settings);
  const block = asObject(root.voicemail_pin);
  const flags = voicemailFlags(root);
  const out: Record<string, any> = {};

  /* The PIN minimum's live home is `company_policies.voicemail.min_pin_length`;
     the richer policy node is C10's and wins when an admin has saved one. */
  const stored = readPinPolicy(block.pin_policy);
  const liveMin = clampedInt(
    asObject(asObject(root.company_policies).voicemail).min_pin_length,
    PIN_LENGTH_FLOOR,
    PIN_LENGTH_CEILING,
  );
  const policy = stored ?? (liveMin === null ? null : { ...DEFAULT_PIN_POLICY, minLength: liveMin });
  /* A PIN RULE IS ALWAYS APPLIED and never carries a LOCK flag. The lock in the
     resolver's sense stops a CHILD LEVEL overriding, and C10's test 1 requires
     exactly that override: company 6, office exception 4, person held to 4. The
     person is stopped from holding a rule by the feature table, which gives this
     feature no person level at all - not by a flag. */
  if (policy) out[VOICEMAIL_PIN_POLICY_KEY] = { apply: true, locked: false, value: policy };

  if (block.voicemail_to_text !== undefined) {
    out[VOICEMAIL_TO_TEXT_KEY] = node(flags, block.voicemail_to_text);
  }
  if (root.voicemail_notify !== undefined) {
    out[VOICEMAIL_TO_EMAIL_KEY] = node(flags, root.voicemail_notify);
  }
  return out;
};

/** One office's `voicemail_pin` policy row settings, as the same four features. */
export const normaliseOfficeVoicemail = (sectionSettings: unknown): Record<string, any> => {
  const block = asObject(sectionSettings);
  const flags = readRuleFlags({ voicemail_pin: block }, 'voicemail');
  const out: Record<string, any> = {};

  const policy = readPinPolicy(block.pin_policy);
  if (policy) out[VOICEMAIL_PIN_POLICY_KEY] = { apply: true, locked: false, value: policy };

  if (block.voicemail_to_text !== undefined) {
    out[VOICEMAIL_TO_TEXT_KEY] = node(flags, block.voicemail_to_text);
  }
  if (block.voicemail_notify !== undefined) {
    out[VOICEMAIL_TO_EMAIL_KEY] = node(flags, block.voicemail_notify);
  }
  return out;
};

/** A person's own settings blob, as the features they are allowed to hold. */
export const normalisePersonVoicemail = (settings: unknown): Record<string, any> => {
  const root = asObject(settings);
  const block = asObject(root.voicemail_pin);
  const out: Record<string, any> = {};

  if (block.voicemail_to_text !== undefined) {
    out[VOICEMAIL_TO_TEXT_KEY] = { value: block.voicemail_to_text };
  }
  if (root.voicemail_notify !== undefined) {
    out[VOICEMAIL_TO_EMAIL_KEY] = { value: root.voicemail_notify };
  }
  return out;
};

/* ---- The three resolutions ---------------------------------------------- */

export interface VoicemailCascadeInput {
  /** The company record's settings blob. */
  company?: unknown;
  /** The office's `voicemail_pin` policy row settings. */
  officeSection?: unknown;
  /** The person's own settings blob. */
  person?: unknown;
  companyLockAuthor?: LockAuthor | null;
  officeLockAuthor?: LockAuthor | null;
  /** False on an admin screen configuring somebody or something else. */
  enabled?: boolean;
}

const resolveVoicemailKey = (key: string, input: VoicemailCascadeInput): ResolvedSetting =>
  resolveSetting({
    key,
    company: normaliseCompanyVoicemail(input.company),
    office: normaliseOfficeVoicemail(input.officeSection),
    person: normalisePersonVoicemail(input.person),
    companyLockAuthor: input.companyLockAuthor ?? null,
    officeLockAuthor: input.officeLockAuthor ?? null,
    enabled: input.enabled ?? true,
  });

/* The resolver's value is the whole node; the feature's value is inside it. */
const unwrap = (resolved: ResolvedSetting): ResolvedSetting => ({
  ...resolved,
  value: resolved.value && typeof resolved.value === 'object' ? resolved.value.value ?? null : null,
});

export interface ResolvedPinPolicy extends Omit<ResolvedSetting, 'value'> {
  value: PinPolicy;
}

/**
 * The PIN rule in force for one person. Nearest level wins — see the header for
 * why this is not strictest-wins. Always locked, always editable by nobody but
 * an administrator at the level that set it.
 */
export const resolvePinPolicyFor = (input: VoicemailCascadeInput): ResolvedPinPolicy => {
  const resolved = unwrap(resolveVoicemailKey(VOICEMAIL_PIN_POLICY_KEY, input));
  const value = (resolved.value as PinPolicy | null) ?? DEFAULT_PIN_POLICY;
  const at = resolved.source === 'office' ? 'office' : 'company';
  return {
    ...resolved,
    value,
    /* A rule is never something the PERSON may switch off. Said here rather
       than with a stored flag, because a stored lock would also stop the OFFICE
       setting its own exception - see the normaliser. */
    locked: true,
    editable: false,
    lockedAt: at,
    lockedBy:
      (at === 'office' ? input.officeLockAuthor : input.companyLockAuthor) ??
      resolved.lockedBy ?? { name: null, when: null },
  };
};

/** `YES`/`NO`/boolean, the three shapes the platform stores this in. */
export const asYesNo = (value: unknown): boolean | null => {
  if (value === true || value === 'YES' || value === 'yes') return true;
  if (value === false || value === 'NO' || value === 'no') return false;
  return null;
};

/** Whether this person gets a written copy of their voicemail, and who decided. */
export const resolveVoicemailToText = (input: VoicemailCascadeInput): ResolvedSetting =>
  unwrap(resolveVoicemailKey(VOICEMAIL_TO_TEXT_KEY, input));

/** Whether a copy is emailed, and to where. The value is the notify block. */
export const resolveVoicemailToEmail = (input: VoicemailCascadeInput): ResolvedSetting =>
  unwrap(resolveVoicemailKey(VOICEMAIL_TO_EMAIL_KEY, input));

/* ---- Words for the screen ----------------------------------------------- */

/** The source tag for a voicemail control. The same words every other level uses. */
export const voicemailSourceTag = (
  resolved: Pick<ResolvedSetting, 'source'>,
  officeName?: string | null,
): string => sourceTag(resolved, officeName);

export const describePinPolicy = (policy: PinPolicy): string => {
  const parts = [`at least ${policy.minLength} numbers`];
  if (policy.noRepeats) parts.push('not the same number repeated');
  if (policy.noSequences) parts.push('not numbers in a row');
  const rule = parts.join(', ');
  const extra: string[] = [];
  /* AUDIT D-1. Expiry and lockout are STORED and are enforced by nothing — not
     when a PIN is set (`checkPin` tests digits, length, repeats and sequences
     and nothing else) and not when one is entered (there is no attempt counter
     anywhere in `verify-voicemail-pin.lua`, against a control of 7 uses of
     `pepper` in the same file). These sentences used to state them flatly, as
     though the phone system did them. They now say what is true. */
  if (policy.expiryDays) {
    extra.push(
      `A change every ${policy.expiryDays} days is saved here, but nothing asks for it yet — `
      + 'nobody is prompted and no PIN stops working.',
    );
  }
  if (policy.lockoutAttempts) {
    extra.push(
      `A lock after ${policy.lockoutAttempts} wrong tries is saved here, but nothing counts `
      + 'the tries yet, so no mailbox locks.',
    );
  }
  return [`A voicemail PIN must be ${rule}.`, ...extra].join(' ');
};

/** True when this rule states something no part of the platform enforces yet. */
export const pinPolicyHasUnenforcedParts = (policy: PinPolicy): boolean =>
  Boolean(policy.expiryDays) || Boolean(policy.lockoutAttempts);

/**
 * "at least N digits — set by <office|company>". The one sentence a person
 * setting their own PIN sees, from the ONE rule that exists.
 *
 * AUDIT D-1. Two rules used to coexist — nearest-wins here, strictest-wins in
 * `voicemail-pin-policy.ts` — and NEITHER had a consumer outside its own test
 * file. The strictest-wins pair is deleted (the spec's test 1 cannot pass under
 * it) and this is what the screens call instead.
 */
export const describePinRequirement = (
  resolved: Pick<ResolvedPinPolicy, 'value' | 'source'>,
  officeName?: string | null,
): string => {
  const digits = resolved.value.minLength;
  if (resolved.source === 'office') {
    return `At least ${digits} digits — set by ${officeName ? `the ${officeName} office` : 'this office'}.`;
  }
  if (resolved.source === 'company') {
    return `At least ${digits} digits — set by your company.`;
  }
  return `At least ${digits} digits — the standard minimum. Your company has not set its own.`;
};
