/* The voicemail PIN, modelled as THREE separate instructions.
 * -----------------------------------------------------------------------------
 *
 * A company can say three different things about a person's voicemail PIN, and
 * they are not the same sentence:
 *
 *   DEFAULT        "new people start with voicemail-to-text on"
 *   LOCK           "the person may not change this themselves"
 *   REQUIRED VALUE "a PIN must be at least six digits"
 *
 * Each is independent. A lock asserts no value: "hands off, whatever you have is
 * frozen" is a real and useful rule. A required value asserts no lock: a six-digit
 * minimum still lets a person pick their own six digits. A default asserts neither:
 * it is what a new person is handed and may then change. All four combinations of
 * lock and default already exist in `src/lib/company-rule-flags.ts` as `apply` and
 * `locked`; this module adds the third axis and puts all three on one tier ladder.
 *
 *
 * WHERE THE THREE ACTUALLY LIVE TODAY (read from this repository, 20 Sep 2026)
 *
 *   default + lock   `settings.voicemail_pin` -> apply / locked / override
 *                    Company tier: the "Company Default" user_template row.
 *                    Office  tier: `site_policy_sections`, section `voicemail_pin`
 *                                  (written by admin-settings/company/office-policy).
 *
 *   required value   `settings.company_policies.voicemail.min_pin_length`
 *                    Company tier ONLY. `company_policies` is not one of the six
 *                    OFFICE_POLICY_SECTIONS, so an office cannot state a minimum
 *                    at all, and a person never can.
 *
 * So the three instructions are split across two nodes with two different and
 * both-incomplete tier models. This module expresses all three over ONE ladder so
 * the screens, the API and the switch can be made to agree. It is pure: no React,
 * no network, no clock of its own. Every function that needs "now" is handed it.
 *
 *
 * WHAT IS ENFORCED, AND WHAT IS NOT (measured, with same-shape controls)
 *
 *   The switch reads the ROLLOUT row. `dialplan_service.py` calls
 *   `voicemail_pin_rollout(company_uuid)` on the `*97` path and sets
 *   `vm_pin_required` / `vm_pin_hash` / `vm_pin_missing` / `vm_pin_policy_version`,
 *   and `verify-voicemail-pin.lua` challenges on them. So a rollout is NOT an
 *   inert control: there is a real reader on the real call path.
 *
 *   The switch reads the minimum from the COMPANY tier only.
 *   `company_voicemail_pin_min_length()` goes straight to
 *   `company_section(db_name, "company_policies")`. It never calls
 *   `effective_policy_node`.
 *
 *   The office tier of `voicemail_pin` is saved and never read. In the live
 *   `dialplan_service.py` snapshot under backend-patches, `effective_policy_node`
 *   and `site_policy_section` are called with "display_number", "operational_hours"
 *   and "recording" — and never with "voicemail_pin", "transcription" or
 *   "ai_call_monitoring", though all six are declared in OFFICE_POLICY_SECTIONS.
 *   That is a zero with a control OF THE SAME SHAPE: the same grep over the same
 *   file finds the three that are wired.
 *
 *   The LOCK on the PIN VALUE is deliberately not enforced server-side.
 *   `CompanyPolicyLock`'s `withStoredPrivatePin` substitutes the stored PIN into
 *   the incoming body before comparing, so a changed PIN can never be a lock
 *   violation. Its comment says why: "A company or office may govern voicemail
 *   behaviour, but never the person's private PIN." That is a defensible product
 *   decision, but it means a screen that greys out the PIN box on `locked` is
 *   asserting something no server refuses. `pinValueLockIsAdvisory` below exists
 *   so a screen can say so honestly rather than imply a guarantee.
 *
 *
 * PRECEDENCE IS DECIDED PER INSTRUCTION. There is no one global rule.
 *
 *   LOCK      company -> office, company outranks. This is not invented here: it
 *             is exactly `resolve_policy_node()` in dialplan_service.py and
 *             SettingsHierarchyService, ported so the browser cannot disagree with
 *             the switch. `resolvePinRule` below is that algorithm.
 *
 *   DEFAULT   nearest scope that says `apply` wins, with a company lock outranking
 *             the office. Same function, same reason.
 *
 *   REQUIRED  STRICTEST WINS. An office may RAISE the company's minimum and may
 *   VALUE     never lower it. This is a Unified-specific decision, not copied from
 *             anywhere: a security floor a sub-scope can lower is not a floor. It
 *             is also the only rule that keeps the three instructions independent
 *             — under nearest-wins, an office could undo a company's required value
 *             without holding any lock, which would make the required value a
 *             backdoor lock-breaker.
 *
 * The reference platform is the programme's benchmark and the reference help centre returns HTTP 403 to
 * direct fetches, so nothing in this file is labelled verified reference behaviour.
 * The three headings above are labelled in docs/LANE-T-PIN-AND-PHONE-RULES-2026-09-20.md.
 */

/* The supported PIN length window. Both ends are enforced identically by
   default-api's VoicemailPinPolicy (`pin.length >= minLength && pin.length <= 10`),
   by dialplan_service.py (`max(4, min(10, length))`) and by the company screen
   (PIN_MIN / PIN_MAX in company-policies.tsx). Restated here once so the four
   copies have somewhere to converge on. */
export const PIN_LENGTH_FLOOR = 4;
export const PIN_LENGTH_CEILING = 10;

/* The reminder cool-off. Mirrors REMINDER_COOLDOWN_MS in
   VoicemailPinRolloutService.js. The rollout page had its own private copy of
   this constant with a comment admitting it was a mirror; it now imports this one. */
export const REMINDER_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

/* How far ahead mandatory enforcement must be scheduled. Mirrors MIN_SCHEDULE_MS
   in VoicemailPinRolloutService.js. The point is that nobody is locked out of
   their own mailbox by a policy saved a minute ago. */
export const MIN_SCHEDULE_MS = 24 * 60 * 60 * 1000;

/* One request may not remind more than this many people. Mirrors
   MAX_REMINDERS_PER_REQUEST. The server truncates silently, so a screen that
   selects more than this would promise emails that never send. */
export const MAX_REMINDERS_PER_REQUEST = 100;

export type PinStatus = 'missing' | 'weak' | 'configured';
export type PolicyScope = 'company' | 'office' | 'person' | 'none';
export type RolloutState = 'optional' | 'scheduled' | 'active';

export interface PinRuleFlags {
  apply: boolean;
  locked: boolean;
}

/* The answer `resolve_policy_node` gives, in the same three parts and with the
   same names, so a divergence is visible rather than plausible. */
export interface ResolvedRule<T> {
  value: T | null;
  source: PolicyScope;
  lockedBy: Exclude<PolicyScope, 'person' | 'none'> | null;
}

const LEGACY_FLAG_KEY = 'override';

const isPlainObject = (value: unknown): value is Record<string, any> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/* The same tolerance the server has: a settings blob arrives parsed from a JSON
   column on one path and as text on another, and a bare `null` from an empty
   column must not throw. */
export const asNode = (value: unknown): Record<string, any> => {
  if (isPlainObject(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

/* Reading apply/locked off one node, with the legacy `override` fallback.
 *
 * This repeats the table in src/lib/company-rule-flags.ts rather than importing
 * it, and that is deliberate: this module must stay importable from a plain Node
 * test file and from the switch-side notes without dragging in POLICY_FIELDS, the
 * greetings paths and the React-facing surface. The table is short, it is quoted
 * in full below, and `voicemail-pin-policy-test.cjs` asserts every row of it — so
 * a drift between the two copies fails a test rather than shipping.
 *
 *   stored                                  apply   locked
 *   ------------------------------------    -----   ------
 *   apply / locked present (either value)   as stored, each on its own
 *   override: true                          true    false
 *   override: false (explicitly stored)     false   true
 *   override absent / undefined / null      false   false
 *   no node at all                          false   false
 */
export const readPinFlags = (raw: unknown): PinRuleFlags => {
  /* `asNode` rather than a bare object check: a settings blob arrives parsed
     from a JSON column on one path and as text on another, and reading a text
     blob as "no flags" would silently unlock every rule on that path. The Python
     runs every node through `_as_object` for the same reason. A bare boolean —
     the old shape `transcription` and `ai_call_monitoring` still have in the
     data — becomes `{}` here and falls through to the legacy read, unchanged. */
  const node = asNode(raw);
  if (!isPlainObject(node)) return { apply: false, locked: false };
  const apply = typeof node.apply === 'boolean' ? node.apply : null;
  const locked = typeof node.locked === 'boolean' ? node.locked : null;
  const legacy = node[LEGACY_FLAG_KEY];
  const fallback: PinRuleFlags =
    legacy === true
      ? { apply: true, locked: false }
      : legacy === false
        ? { apply: false, locked: true }
        : { apply: false, locked: false };
  return { apply: apply ?? fallback.apply, locked: locked ?? fallback.locked };
};

/* ------------------------------------------------------------- the LOCK, and
 * the DEFAULT, over one ladder.
 *
 * A direct port of resolve_policy_node() from fs-xml-api/dialplan_service.py.
 * Kept structurally identical — same branch order, same three return values — so
 * the two can be read side by side. The Python is the authority; if this drifts,
 * this is the one that is wrong.
 */
export const resolvePinRule = (
  companyNode: unknown,
  officeNode: unknown,
  personNode: unknown,
): ResolvedRule<Record<string, any>> => {
  const company = readPinFlags(companyNode);
  const office = readPinFlags(officeNode);
  const companyPresent = companyNode != null;
  const officePresent = officeNode != null;
  const personPresent = personNode != null;

  let value: Record<string, any> | null = null;
  let source: PolicyScope = 'none';
  let lockedBy: ResolvedRule<any>['lockedBy'] = null;

  if (company.apply && companyPresent) {
    value = asNode(companyNode);
    source = 'company';
  }

  if (company.locked) {
    lockedBy = 'company';
    if (source === 'none' && personPresent) {
      value = asNode(personNode);
      source = 'person';
    }
  } else {
    if (office.apply && officePresent) {
      value = asNode(officeNode);
      source = 'office';
    }
    if (office.locked) {
      lockedBy = 'office';
      if (source === 'none' && personPresent) {
        value = asNode(personNode);
        source = 'person';
      }
    } else if (personPresent) {
      value = asNode(personNode);
      source = 'person';
    }
  }

  return { value, source, lockedBy };
};

/* Whether this person may change their own voicemail settings. The LOCK, alone —
   it says nothing about what the value should be. */
export const mayChangeOwnVoicemail = (companyNode: unknown, officeNode: unknown): boolean =>
  resolvePinRule(companyNode, officeNode, null).lockedBy === null;

/* The PIN VALUE is a special case of the lock and the screens must not pretend
 * otherwise.
 *
 * `CompanyPolicyLock.withStoredPrivatePin` replaces the incoming PIN with the
 * stored one before any lock comparison, so a changed PIN is structurally
 * incapable of being a violation. A greyed-out PIN box is therefore a courtesy,
 * not a guarantee: the same change through the API is accepted.
 *
 * Returning `true` here means "you may show this as locked, but say it is a
 * company request rather than something the system refuses". A screen that wants
 * a real guarantee needs the server change in the handover section of
 * docs/LANE-T-PIN-AND-PHONE-RULES-2026-09-20.md.
 */
export const pinValueLockIsAdvisory = (): true => true;

export const PIN_VALUE_LOCK_WORDING =
  'Your company asks you not to change your PIN here. Ask an admin if you need it reset.';

/* ------------------------------------------------------------ the REQUIRED VALUE
 *
 * Read one tier's stated minimum, or null when that tier has said nothing.
 *
 * Every reader in the product today collapses "not stated" to 4:
 *   default-api  VoicemailPinPolicy      minPinLengthFrom(...) || 4
 *   default-api  VoicemailPinRolloutSvc  Math.min(Math.max(Number(length) || 4, 4), 10)
 *   fs-xml-api   company_..._min_length  int(...) if raw not in (None, "") else 4
 *   frontend     useCompanyPolicy        Number.isInteger(...) ? stored : 4
 *
 * All four are correct about the effective floor and all four destroy the
 * distinction between "the company chose 4" and "the company chose nothing". You
 * cannot compose tiers without that distinction: an office raising a silent
 * company to 6 is a different situation from an office overriding a deliberate 4,
 * and only the second needs an admin to be told. So this returns null, and the
 * floor is applied once, at the end, by `resolveRequiredPinLength`.
 */
export const readStatedPinLength = (node: unknown): number | null => {
  const raw = asNode(asNode(node).voicemail).min_pin_length;
  if (raw === null || raw === undefined || raw === '') return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return null;
  const rounded = Math.round(parsed);
  /* Clamped rather than rejected, matching every existing reader. A hand-edited
     99 becomes 10 and a hand-edited 1 becomes 4; neither is allowed to become a
     minimum nobody can satisfy or a minimum that means nothing. */
  return Math.max(PIN_LENGTH_FLOOR, Math.min(PIN_LENGTH_CEILING, rounded));
};

export interface RequiredPinLength {
  /* The number to enforce. Never null: absent everything, it is the floor. */
  length: number;
  /* Which tier produced it, or 'none' when nobody stated anything and the floor
     is standing in. A screen should say "the platform minimum" for 'none' and
     "your company requires" / "this office requires" for the others. */
  source: PolicyScope;
  /* True when a tier stated a value that was NOT used, because a stricter tier
     won. The screens show this so an admin who set 4 at the office and sees 6
     enforced is told why rather than left to think the save failed. */
  overridden: boolean;
  companyStated: number | null;
  officeStated: number | null;
}

/* STRICTEST WINS. The decision, and why, is in the header. Unified-specific.
 *
 * Note what this deliberately does NOT do: it does not consult the lock. A
 * required value and a lock are independent instructions, and an office with no
 * lock may still raise the floor. Conflating them is the exact mistake
 * company-rule-flags.ts was written to undo one axis earlier.
 */
export const resolveRequiredPinLength = (
  companyPolicies: unknown,
  officePolicies?: unknown,
): RequiredPinLength => {
  const companyStated = readStatedPinLength(companyPolicies);
  const officeStated = readStatedPinLength(officePolicies);

  if (companyStated === null && officeStated === null) {
    return {
      length: PIN_LENGTH_FLOOR,
      source: 'none',
      overridden: false,
      companyStated,
      officeStated,
    };
  }
  if (companyStated === null) {
    return { length: officeStated!, source: 'office', overridden: false, companyStated, officeStated };
  }
  if (officeStated === null) {
    return { length: companyStated, source: 'company', overridden: false, companyStated, officeStated };
  }
  if (officeStated > companyStated) {
    return { length: officeStated, source: 'office', overridden: true, companyStated, officeStated };
  }
  /* Equal counts as the company's: no office instruction was discarded, so
     nothing needs explaining on screen. A LOWER office value is discarded and
     does need explaining, which is what `overridden` carries. */
  return {
    length: companyStated,
    source: 'company',
    overridden: officeStated < companyStated,
    companyStated,
    officeStated,
  };
};

export const describeRequiredPinLength = (required: RequiredPinLength): string => {
  const base =
    required.source === 'none'
      ? `A PIN must be at least ${required.length} digits. That is the platform minimum; your company has not set its own.`
      : required.source === 'office'
        ? `This office requires a PIN of at least ${required.length} digits.`
        : `Your company requires a PIN of at least ${required.length} digits.`;
  if (!required.overridden) return base;
  const discarded = required.source === 'office' ? required.companyStated : required.officeStated;
  const discardedScope = required.source === 'office' ? 'company' : 'office';
  return `${base} The ${discardedScope} setting of ${discarded} is not used, because the stricter rule applies.`;
};

/* ------------------------------------------------------------------ the DEFAULT
 *
 * What a NEW person's voicemail node starts as. Never an existing person: the
 * whole point of `apply` is that it is read when a person is created, and
 * `company_policies.voicemail.transcription_default` is already documented as
 * "does NOT change anyone who already exists".
 *
 * The hard rule here is the one assertion worth writing a function for: a default
 * may never contain a PIN. A shared starting PIN is not a rollout, it is one PIN
 * that opens every mailbox in the company. The office draft builder in
 * office-policy.tsx already strips `value` and `users`; this repeats the strip at
 * the point the default is produced, so a default arriving from anywhere else —
 * a hand-edited record, an old template, a future screen — cannot carry one.
 */
export const FORBIDDEN_DEFAULT_KEYS = ['value', 'users'] as const;

export interface VoicemailDefault {
  apply: boolean;
  source: PolicyScope;
  node: Record<string, any>;
  /* Keys that were stripped because a default must not carry them. Non-empty is
     worth surfacing: it means a record somewhere holds a company-wide PIN. */
  stripped: string[];
}

export const resolveVoicemailDefault = (
  companyNode: unknown,
  officeNode: unknown,
): VoicemailDefault => {
  const resolved = resolvePinRule(companyNode, officeNode, null);
  const raw = resolved.value ? { ...resolved.value } : {};
  const stripped: string[] = [];
  FORBIDDEN_DEFAULT_KEYS.forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(raw, key)) {
      stripped.push(key);
      delete raw[key];
    }
  });
  /* The rule flags describe what the company does to a person; they are not part
     of that person's own settings. Same reasoning as RULE_FLAG_KEYS in
     src/pages/settings/general/preferences-payload.ts. */
  delete raw.apply;
  delete raw.locked;
  delete raw[LEGACY_FLAG_KEY];
  return {
    apply: resolved.source !== 'none',
    source: resolved.source,
    node: raw,
    stripped,
  };
};

/* ------------------------------------------------- classifying one person's PIN
 *
 * Byte-for-byte the server's rule. VoicemailPinRolloutService.summarize builds
 * `new RegExp('^[0-9]{' + minLength + ',10}$')`; dialplan_service.py's
 * voicemail_pin_digest tests `re.fullmatch(r"[0-9]{4,10}", pin)` and then calls
 * anything shorter than the minimum "configured-weak". The two agree on the three
 * outcomes, so the screens can compute them without a round trip.
 */
export const classifyPin = (pin: unknown, minimumLength: number): PinStatus => {
  const value = String(pin ?? '').trim();
  if (!value) return 'missing';
  const min = Math.max(PIN_LENGTH_FLOOR, Math.min(PIN_LENGTH_CEILING, Math.round(minimumLength)));
  return new RegExp(`^[0-9]{${min},${PIN_LENGTH_CEILING}}$`).test(value) ? 'configured' : 'weak';
};

export const readPersonPin = (personSettings: unknown): string =>
  String(asNode(asNode(personSettings).voicemail_pin).value ?? '').trim();

/* ------------------------------------------------------------------ the ROLLOUT
 *
 * "Rollout" on this platform means exactly four things, and the page should say
 * so rather than leave an admin to infer it:
 *
 *   1. a REQUIRED VALUE  the minimum PIN length, above
 *   2. a per-person COMPLETION STATE   configured / weak / missing, above
 *   3. a DEADLINE        `enforce_after`, at least 24 hours ahead
 *   4. a FORCED RESET    -- which does NOT exist. Nothing in this platform can
 *                        expire or clear a PIN. `voicemail_pin_rollout_policies`
 *                        has required / enforce_after / version and no reset
 *                        column; the reminder path sends an email and writes
 *                        voicemail_pin_reminders, and never touches a settings
 *                        blob. So a rollout persuades; it never resets. The
 *                        screen must not imply otherwise.
 *
 * And the enforcement is real: see the header. `rolloutState` is what the switch
 * will do, not what the screen hopes.
 */
export interface RolloutPolicy {
  required: boolean;
  enforce_after: string | null;
  version: number;
}

export const rolloutState = (policy: RolloutPolicy | null | undefined, now: Date): RolloutState => {
  if (!policy?.required) return 'optional';
  const at = policy.enforce_after ? new Date(policy.enforce_after) : null;
  if (!at || Number.isNaN(at.getTime())) return 'optional';
  return at.getTime() <= now.getTime() ? 'active' : 'scheduled';
};

export interface RolloutGateInput {
  /* Turning enforcement ON, or off. Off is always allowed: a company must be able
     to stop enforcing in a hurry without first fixing everyone's PIN. */
  required: boolean;
  enforceAt: string | null;
  now: Date;
  /* From the adoption report. */
  summary: { missing: number; weak: number } | null;
  /* Optimistic concurrency, the same check the server makes under FOR UPDATE. */
  heldVersion: number;
  serverVersion: number;
}

export interface RolloutGate {
  allowed: boolean;
  /* One of the server's own refusal reasons, so the screen can pre-empt the
     round trip and word it identically. */
  reason:
    | null
    | 'stale-version'
    | 'no-date'
    | 'too-soon'
    | 'people-without-a-pin'
    | 'report-not-loaded';
  message: string;
}

const GATE_MESSAGES: Record<Exclude<RolloutGate['reason'], null>, string> = {
  'stale-version':
    'This rollout was changed somewhere else while this page was open. Reload before saving.',
  'no-date': 'Choose when mandatory PIN access should start.',
  'too-soon':
    'Mandatory access must start at least 24 hours from now, so everyone has time to set a PIN.',
  'people-without-a-pin':
    'Everyone with an extension needs a PIN of the right length before mandatory access can be scheduled.',
  'report-not-loaded': 'The adoption report is not loaded, so nothing can be scheduled yet.',
};

export const rolloutGate = (input: RolloutGateInput): RolloutGate => {
  const refuse = (reason: Exclude<RolloutGate['reason'], null>): RolloutGate => ({
    allowed: false,
    reason,
    message: GATE_MESSAGES[reason],
  });

  /* Checked first and for BOTH directions. A stale page turning enforcement off
     is still a stale page; the server rejects it under FOR UPDATE either way, and
     a screen that let the click through would report a success that never
     happened. */
  if (!Number.isInteger(input.heldVersion) || input.heldVersion !== input.serverVersion) {
    return refuse('stale-version');
  }

  /* Switching enforcement off needs no date, no report and nobody's PIN. */
  if (!input.required) return { allowed: true, reason: null, message: '' };

  if (!input.summary) return refuse('report-not-loaded');
  if (Number(input.summary.missing || 0) + Number(input.summary.weak || 0) > 0) {
    return refuse('people-without-a-pin');
  }
  if (!input.enforceAt) return refuse('no-date');
  const at = new Date(input.enforceAt);
  if (Number.isNaN(at.getTime())) return refuse('no-date');
  if (at.getTime() < input.now.getTime() + MIN_SCHEDULE_MS) return refuse('too-soon');

  return { allowed: true, reason: null, message: '' };
};

/* ----------------------------------------------------------------- REMINDERS */

export interface ReminderCandidate {
  status: PinStatus;
  email: string;
  last_reminded_at: string | null;
}

export interface ReminderVerdict {
  eligible: boolean;
  reason: null | 'already-set' | 'no-email' | 'cooling-off';
  /* When 'cooling-off', the moment the next reminder becomes possible. */
  nextEligibleAt: Date | null;
}

/* The server's own three conditions, in the server's own order:
     status !== 'configured'  &&  validEmail(email)  &&  cooldown complete
   VoicemailPinRolloutService.summarize. The rollout page had a private
   reimplementation of this that guessed at the order and could disagree with the
   `reminder_eligible` flag it was rendering beside. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const reminderVerdict = (
  user: ReminderCandidate,
  now: Date,
  cooldownMs: number = REMINDER_COOLDOWN_MS,
): ReminderVerdict => {
  if (user.status === 'configured') {
    return { eligible: false, reason: 'already-set', nextEligibleAt: null };
  }
  if (!EMAIL_SHAPE.test(String(user.email || '').trim())) {
    return { eligible: false, reason: 'no-email', nextEligibleAt: null };
  }
  const last = user.last_reminded_at ? new Date(user.last_reminded_at) : null;
  if (!last || Number.isNaN(last.getTime())) {
    return { eligible: true, reason: null, nextEligibleAt: null };
  }
  const next = new Date(last.getTime() + cooldownMs);
  if (now.getTime() >= next.getTime()) {
    return { eligible: true, reason: null, nextEligibleAt: null };
  }
  return { eligible: false, reason: 'cooling-off', nextEligibleAt: next };
};

export const describeReminderVerdict = (verdict: ReminderVerdict): string => {
  switch (verdict.reason) {
    case 'already-set':
      return 'PIN is set, so no reminder is needed';
    case 'no-email':
      return 'No email on file';
    case 'cooling-off':
      return `Reminded already · can remind again ${verdict.nextEligibleAt!.toLocaleDateString(
        undefined,
        { day: 'numeric', month: 'short' },
      )}`;
    default:
      return '';
  }
};

/* The server truncates a selection to MAX_REMINDERS_PER_REQUEST without saying
   so, so a screen that sent 140 would report 140 and send 100. */
export const reminderBatch = (
  userUuids: string[],
): { send: string[]; deferred: string[] } => {
  const unique = Array.from(
    new Set(userUuids.map((value) => String(value || '').trim()).filter(Boolean)),
  );
  return {
    send: unique.slice(0, MAX_REMINDERS_PER_REQUEST),
    deferred: unique.slice(MAX_REMINDERS_PER_REQUEST),
  };
};

/* ============================ WRITING TO A PERSON'S RECORD ====================
 *
 * `/api/user/update` REPLACES the whole `settings` column with what it is sent.
 * Any key the sender leaves out is deleted. This codebase has already erased
 * people's voicemail greetings that way once.
 *
 * THE KEY CENSUS, measured on 181 across all 4,166 records that hold a settings
 * blob (supplied by the programme lead, 20 Sep 2026; not measured by this lane,
 * and 181 was read-only for this work):
 *
 *     role                  4165      ai_call_monitoring      50
 *     group                 4165      transcription           45
 *     recording             4165      international_calling   11
 *     voicemail_pin         4165      away                     1
 *     display_number        4165      ringtone                 1
 *     operational_hours     4165      vm_setting               1
 *                                     profile_fields           1
 *                                     scim_external_id         1
 *
 * FOURTEEN keys, not the six that are on nearly every record. An earlier brief
 * for this lane named six, and building to that number would have been a bug.
 *
 * THE RARE KEYS ARE THE DANGEROUS ONES. A key on 4,165 records is missed the
 * moment it goes. A key on ONE record goes silently and nobody finds out.
 * `international_calling` is the sharpest of them: it is the only per-person key
 * the switch actually reads, so erasing it changes who may phone abroad, on a
 * real call path, for eleven real people.
 *
 * Therefore: NO ALLOWLIST. Not the six, not the fourteen, not a list at all. The
 * only safe rule is to start from the stored record and lay the changed keys over
 * it, so a key nobody here has heard of — added next month, or by another
 * service — survives untouched. That is the rule
 * src/pages/settings/general/preferences-payload.ts already follows and this is
 * the same rule for the PIN paths.
 */

/* The census above, kept as data so a test can assert against the real shape
   rather than an invented one. It is NOT used as an allowlist and must never
   become one; it exists so the tests can prove that keys outside it survive too. */
export const OBSERVED_PERSON_SETTINGS_KEYS = [
  'role',
  'group',
  'recording',
  'voicemail_pin',
  'display_number',
  'operational_hours',
  'ai_call_monitoring',
  'transcription',
  'international_calling',
  'away',
  'ringtone',
  'vm_setting',
  'profile_fields',
  'scim_external_id',
] as const;

/* The one per-person key the switch reads. Named separately because losing it
   has a call-path consequence, and a test that only checks "some keys survived"
   would not necessarily check this one. */
export const SWITCH_READ_PERSON_KEY = 'international_calling';

export interface VoicemailWriteResult {
  settings: Record<string, any>;
  /* Keys carried through untouched. A screen does not need this; a test and an
     audit entry do. */
  preserved: string[];
  /* Keys this write actually changed. */
  written: string[];
  /* Keys that changed in the stored record between the copy the form was built
     from and the copy read back immediately before sending. Non-empty means
     somebody else saved while this page was open. See `staleKeys` below. */
  rebased: string[];
}

/* Build the `settings` for a full-record write that changes voicemail keys.
 *
 * Three inputs rather than two, and the third is the point:
 *
 *   baseSettings   the record as it was when the form was built
 *   currentSettings the record re-read immediately before sending
 *   changes        only the keys this save is deliberately setting
 *
 * THE STALE SAVE. Every screen in this product builds its payload from a copy of
 * the record that may be minutes old, and sends it. Nothing is deleted, so no
 * erasure guard fires — the protections this programme has would not catch it —
 * but whatever somebody else changed in between is overwritten with the old
 * value. A PIN rollout touches many records at once and is exactly where that
 * would bite.
 *
 * So the write is rebased onto `currentSettings`, not onto `baseSettings`, and
 * every key that moved underneath is reported in `rebased`. A caller that has no
 * fresh read may pass the same object twice, and gets today's behaviour with
 * `rebased` empty — which is honest rather than falsely reassuring.
 *
 * `rebaseOwnedKeys` on build/lane-s-build-and-isolation-20260920 is the general
 * form of this and is tested there. This is the voicemail-shaped one, kept here
 * so this lane's paths are covered without depending on an unmerged branch; if
 * Lane S's lands first, this should be re-expressed in terms of it.
 */
export const buildVoicemailSettingsWrite = (
  baseSettings: unknown,
  currentSettings: unknown,
  changes: Record<string, any>,
): VoicemailWriteResult => {
  const base = asNode(baseSettings);
  const current = asNode(currentSettings);
  const changed = Object.keys(changes || {});

  /* Start from the record as it is NOW. Every key in it survives unless this
     save is deliberately setting that key. No allowlist, no filtering, no
     knowledge of what the keys mean. */
  const settings: Record<string, any> = { ...current };
  changed.forEach((key) => {
    settings[key] = changes[key];
  });

  const preserved = Object.keys(current).filter((key) => !changed.includes(key));

  /* Keys that moved under the form. A key this save is itself setting is not
     reported: the save is the intended winner for its own keys. */
  const rebased = Object.keys({ ...base, ...current }).filter(
    (key) =>
      !changed.includes(key) &&
      JSON.stringify(base[key] ?? null) !== JSON.stringify(current[key] ?? null),
  );

  return { settings, preserved, written: changed, rebased };
};

/* Keys that changed under a form, as a plain question a screen can ask before it
   commits. Separate from the builder so a screen can warn and let the person
   decide rather than being forced to either silently rebase or silently clobber. */
export const staleKeys = (baseSettings: unknown, currentSettings: unknown): string[] => {
  const base = asNode(baseSettings);
  const current = asNode(currentSettings);
  return Object.keys({ ...base, ...current }).filter(
    (key) => JSON.stringify(base[key] ?? null) !== JSON.stringify(current[key] ?? null),
  );
};

/* Setting or changing one person's PIN, as a full-record write.
 *
 * Two rules beyond the preservation above:
 *   - An EMPTY new PIN means "not being changed", and the stored one is kept.
 *     The general Preferences form deliberately holds an empty placeholder
 *     rather than hydrating the secret into form state, so an empty box is the
 *     normal case on every save that is not a PIN change.
 *   - Everything else already inside `voicemail_pin` — voicemail_to_text, the
 *     shared-recipient `users` list — is carried through, because this function
 *     is changing one field of that node, not replacing the node.
 */
export const buildPinChangeWrite = (
  baseSettings: unknown,
  currentSettings: unknown,
  newPin: string,
): VoicemailWriteResult => {
  const current = asNode(currentSettings);
  const storedNode = asNode(current.voicemail_pin);
  const entered = String(newPin ?? '').trim();
  return buildVoicemailSettingsWrite(baseSettings, currentSettings, {
    voicemail_pin: {
      ...storedNode,
      value: entered || String(storedNode.value ?? ''),
    },
  });
};

/* ------------------------------------------------------- TENANT AND OFFICE SCOPE
 *
 * The switch scopes the office tier in SQL and says why:
 *
 *     JOIN sites s ON s.uuid = p.site_uuid
 *                 AND s.company_uuid = p.company_uuid
 *     WHERE p.company_uuid = %s AND p.site_uuid = %s
 *     -- "Tenant ownership is checked in both the policy row and sites row so a
 *     --  bad site UUID cannot cross tenants."
 *
 * Nothing on the browser side repeats that check, because the browser receives
 * only its own company's rows. That is true and it is not a reason to skip the
 * check: an adoption report is assembled from three joins, and a single wrong
 * uuid in any of them would put another tenant's person on this page. A tier
 * chosen without checking who owns it is one bug away from a cross-tenant leak,
 * so the choosing happens here, once, and refuses rather than guesses.
 */
export interface ScopedNode {
  company_uuid: string;
  site_uuid?: string | null;
  settings: unknown;
}

export interface TierSelection {
  company: unknown;
  office: unknown;
  /* Rows that were offered and refused, with the reason. Never silently dropped:
     a refusal is a finding, and a screen or a test should be able to see it. */
  rejected: Array<{ reason: 'wrong-company' | 'wrong-office'; company_uuid: string; site_uuid?: string | null }>;
}

export const selectTierNodes = (
  scope: { company_uuid: string; site_uuid?: string | null },
  companyRow: ScopedNode | null,
  officeRows: ScopedNode[],
): TierSelection => {
  const rejected: TierSelection['rejected'] = [];
  const wantCompany = String(scope.company_uuid || '').trim();
  const wantSite = scope.site_uuid ? String(scope.site_uuid).trim() : null;

  let company: unknown = null;
  if (companyRow) {
    if (wantCompany && String(companyRow.company_uuid || '').trim() === wantCompany) {
      company = companyRow.settings ?? null;
    } else {
      rejected.push({ reason: 'wrong-company', company_uuid: String(companyRow.company_uuid || '') });
    }
  }

  let office: unknown = null;
  officeRows.forEach((row) => {
    const rowCompany = String(row.company_uuid || '').trim();
    const rowSite = row.site_uuid ? String(row.site_uuid).trim() : null;
    if (!wantCompany || rowCompany !== wantCompany) {
      rejected.push({ reason: 'wrong-company', company_uuid: rowCompany, site_uuid: rowSite });
      return;
    }
    if (!wantSite || rowSite !== wantSite) {
      rejected.push({ reason: 'wrong-office', company_uuid: rowCompany, site_uuid: rowSite });
      return;
    }
    /* First match wins, and a second match for the same office is refused rather
       than overwriting. site_policy_sections has a unique key on
       (company_uuid, site_uuid, section), so two rows here means the caller
       merged something it should not have. */
    if (office === null) office = row.settings ?? null;
    else rejected.push({ reason: 'wrong-office', company_uuid: rowCompany, site_uuid: rowSite });
  });

  return { company, office, rejected };
};

/* --------------------------------------------------------------- PERMISSION
 *
 * "All routes require authentication and an administrator role." — the rollout
 * bundle's own README. The server is authoritative; this exists so the screen
 * refuses first, and so the rule is written somewhere a test can read it.
 *
 * Deliberately narrow. It does NOT accept a permission tree, because this
 * programme has already found a permission tree granting an AGENT rights nobody
 * intended. Role string, exact, uppercased, and nothing else.
 */
export const PIN_ROLLOUT_ADMIN_ROLES = ['ADMIN'] as const;

export const mayAdministerPinRollout = (actor: { role?: unknown } | null | undefined): boolean =>
  PIN_ROLLOUT_ADMIN_ROLES.includes(
    String(actor?.role ?? '').trim().toUpperCase() as (typeof PIN_ROLLOUT_ADMIN_ROLES)[number],
  );

/* Seeing the adoption report is the same right as changing the rollout: the
   report names every person who has not set a PIN, which is a list of the
   easiest mailboxes in the company to reach. It is not a read-only view to be
   handed out more widely than the control. */
export const maySeeAdoptionReport = mayAdministerPinRollout;

/* --------------------------------------------------------------------- AUDIT
 *
 * `voicemail_pin_rollout_history` stores before_state and after_state as JSON and
 * indexes (company_uuid, version) uniquely, so the audit row IS the evidence and
 * a replayed save cannot produce a second row at the same version. This builds
 * the client's view of that row, with one rule: the PIN never appears. An audit
 * trail that records a secret is a second copy of the secret.
 */
export interface PinAuditEntry {
  version: number;
  actor: string;
  at: string;
  changed: string[];
  summary: string;
}

const ROLLOUT_AUDIT_KEYS = ['required', 'enforce_after'] as const;

export const buildPinAuditEntry = (row: {
  version: unknown;
  actor_name?: string | null;
  actor_uuid?: string | null;
  created_at?: string | null;
  before_state?: unknown;
  after_state?: unknown;
}): PinAuditEntry => {
  const before = asNode(row.before_state);
  const after = asNode(row.after_state);
  const changed = ROLLOUT_AUDIT_KEYS.filter(
    (key) => JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null),
  ) as unknown as string[];

  /* Belt and braces against a future column: nothing resembling a PIN is ever
     copied into the entry, whatever the row happens to carry. */
  const leaked = Object.keys(after).filter((key) => /pin|secret|password/i.test(key) && key !== 'required');
  const summary = after.required
    ? `Mandatory PIN access scheduled for ${after.enforce_after || 'an unset time'}`
    : 'Mandatory PIN access turned off';

  return {
    version: Number(row.version || 0),
    actor: String(row.actor_name || row.actor_uuid || 'Unknown').slice(0, 120),
    at: String(row.created_at || ''),
    changed: leaked.length ? [...changed, ...leaked.map(() => 'redacted')] : changed,
    summary,
  };
};
