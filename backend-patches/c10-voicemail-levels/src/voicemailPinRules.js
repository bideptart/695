"use strict";
/* The voicemail PIN rule, resolved company -> office and checked in one place.
 *
 * Installed at dist/lib/voicemailPinRules.js. A new file: nothing existing
 * requires it until `VoicemailPinPolicy.js` is patched to.
 *
 * -----------------------------------------------------------------------------
 * WHAT IS ENFORCED TODAY, AND WHAT IS NOT
 *
 * `dist/middlewares/VoicemailPinPolicy.js:58` on 181 (read 21 Sep 2026) is the
 * entire rule:
 *
 *     /^\d+$/.test(pin) && pin.length >= minLength && pin.length <= 10
 *
 * Digits, and a length window. No repeat check, no sequence check, no expiry,
 * no lockout, and `minLength` comes from the COMPANY only
 * (`minPinLengthFrom(policy.settings?.company_policies)`), so an office cannot
 * state a rule at all. §9.3: "the middle level of the voicemail cascade does
 * not exist in practice."
 *
 * This file is the twin of `src/lib/voicemail-cascade.ts` in the frontend
 * repository. The two must answer identically: a rule enforced in two places
 * where the two places disagree is worse than a rule enforced in one.
 *
 * -----------------------------------------------------------------------------
 * NEAREST LEVEL WINS, NOT STRICTEST
 *
 * C10's acceptance test 1: "A company PIN minimum of 6, an office exception of
 * 4, and a person in that office is held to 4." An office may therefore state a
 * LOWER minimum than its company. That is a decision, not an oversight, and it
 * is written down in the frontend twin's header beside the lane T function that
 * implements the opposite.
 *
 * -----------------------------------------------------------------------------
 * WHERE THE PIN IS ENTERED, AS OPPOSED TO SET
 *
 * `verify-voicemail-pin.lua` on the switch compares an MD5 and nothing else
 * (lines 94-107 on 181). The strength judgement happens in
 * `dialplan_service.py:1926-1955`, which computes `configured` vs
 * `configured-weak` from the COMPANY minimum only
 * (`company_voicemail_pin_min_length`, line 1912). So the office exception has
 * to reach the switch as well, and that is a second patch in this package - it
 * is not closed by this file alone.
 *
 * PURE. No database, no Express, no clock of its own.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.PIN_LENGTH_FLOOR = 4;
exports.PIN_LENGTH_CEILING = 10;

const asObject = (value) => {
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);
            return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
        }
        catch (error) {
            return {};
        }
    }
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
};
exports.asObject = asObject;

const clampedInt = (value, low, high) => {
    const n = Number(value);
    if (!Number.isFinite(n))
        return null;
    const floored = Math.floor(n);
    if (floored < low)
        return low;
    if (floored > high)
        return high;
    return floored;
};

exports.DEFAULT_PIN_POLICY = {
    minLength: exports.PIN_LENGTH_FLOOR,
    noRepeats: false,
    noSequences: false,
    expiryDays: null,
    lockoutAttempts: null,
};

/** One stored PIN-policy node, or null when the level states no rule. */
const readPinPolicy = (raw) => {
    const node = asObject(raw);
    const keys = ["min_length", "no_repeats", "no_sequences", "expiry_days", "lockout_attempts"];
    if (!keys.some((key) => Object.prototype.hasOwnProperty.call(node, key)))
        return null;
    return {
        minLength: clampedInt(node.min_length, exports.PIN_LENGTH_FLOOR, exports.PIN_LENGTH_CEILING)
            || exports.PIN_LENGTH_FLOOR,
        noRepeats: node.no_repeats === true,
        noSequences: node.no_sequences === true,
        expiryDays: node.expiry_days === null || node.expiry_days === undefined
            ? null
            : clampedInt(node.expiry_days, 1, 3650),
        lockoutAttempts: node.lockout_attempts === null || node.lockout_attempts === undefined
            ? null
            : clampedInt(node.lockout_attempts, 3, 10),
    };
};
exports.readPinPolicy = readPinPolicy;

/** The company's rule. C10's node first, then the live `min_pin_length`. */
const companyPinPolicy = (companySettings) => {
    const root = asObject(companySettings);
    const stored = readPinPolicy(asObject(root.voicemail_pin).pin_policy);
    if (stored)
        return stored;
    const live = clampedInt(asObject(asObject(root.company_policies).voicemail).min_pin_length, exports.PIN_LENGTH_FLOOR, exports.PIN_LENGTH_CEILING);
    return live === null ? null : Object.assign({}, exports.DEFAULT_PIN_POLICY, { minLength: live });
};
exports.companyPinPolicy = companyPinPolicy;

/** One office's `voicemail_pin` policy row settings. */
const officePinPolicy = (sectionSettings) => readPinPolicy(asObject(sectionSettings).pin_policy);
exports.officePinPolicy = officePinPolicy;

/**
 * The rule in force for one person: the nearest level that states one.
 *
 * Returns { policy, source }. `source` is "office", "company" or "default", in
 * the same words the browser's resolver uses, so a refusal can say which level
 * to go and argue with.
 */
const resolvePinPolicy = (companySettings, officeSectionSettings) => {
    const office = officePinPolicy(officeSectionSettings);
    if (office)
        return { policy: office, source: "office" };
    const company = companyPinPolicy(companySettings);
    if (company)
        return { policy: company, source: "company" };
    return { policy: exports.DEFAULT_PIN_POLICY, source: "default" };
};
exports.resolvePinPolicy = resolvePinPolicy;

const isRepeated = (pin) => pin.length > 1 && new Set(pin.split("")).size === 1;

const isSequence = (pin) => {
    if (pin.length < 3)
        return false;
    let up = true;
    let down = true;
    for (let i = 1; i < pin.length; i += 1) {
        const step = pin.charCodeAt(i) - pin.charCodeAt(i - 1);
        if (step !== 1)
            up = false;
        if (step !== -1)
            down = false;
    }
    return up || down;
};

/**
 * The one PIN check. The twin of `checkPin` in `src/lib/voicemail-cascade.ts`;
 * the same order of refusals, the same codes, the same sentences.
 */
const checkPin = (pin, policy) => {
    const rule = policy || exports.DEFAULT_PIN_POLICY;
    const raw = String(pin === null || pin === undefined ? "" : pin).trim();
    const min = clampedInt(rule.minLength, exports.PIN_LENGTH_FLOOR, exports.PIN_LENGTH_CEILING)
        || exports.PIN_LENGTH_FLOOR;
    if (!/^\d+$/.test(raw))
        return { ok: false, code: "not_digits", message: "A PIN can only contain numbers." };
    if (raw.length < min)
        return { ok: false, code: "too_short", message: `A PIN must be at least ${min} numbers long.` };
    if (raw.length > exports.PIN_LENGTH_CEILING)
        return { ok: false, code: "too_long", message: `A PIN can be at most ${exports.PIN_LENGTH_CEILING} numbers long.` };
    if (rule.noRepeats && isRepeated(raw))
        return { ok: false, code: "repeats", message: "A PIN cannot be the same number over and over." };
    if (rule.noSequences && isSequence(raw))
        return { ok: false, code: "sequence", message: "A PIN cannot be numbers in a row, like 1234 or 4321." };
    return { ok: true, code: null, message: "" };
};
exports.checkPin = checkPin;
