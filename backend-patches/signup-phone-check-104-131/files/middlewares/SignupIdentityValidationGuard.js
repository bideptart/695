"use strict";
/* signup-phone-check-104-131
 *
 * The phone check on sign-up, in a fixed order, with no external dependency on the path.
 * It guards /signup and /signup-on-trial (strict: a phone is required) and the details step
 * of /validator/account (optional: checked only when a phone is sent).
 *
 *   1. present and well formed      - libphonenumber must accept it as a real number.    422
 *   2. a type a person can use      - MOBILE, or FIXED_LINE_OR_MOBILE where the numbering
 *                                     plan cannot tell the two apart (US/CA). Landline,
 *                                     toll-free, premium, shared-cost, VoIP, pager, UAN and
 *                                     voicemail numbers are refused.                        403
 *   3. not one of our own numbers   - a DID on this platform cannot be a customer's mobile. 403
 *   4. carrier line-type lookup     - OPTIONAL (SIGNUP_PHONE_LOOKUP=on). Refuses only when
 *                                     the provider positively says it is not a mobile; if the
 *                                     provider cannot be reached the sign-up carries on and the
 *                                     miss is logged. It never answers 503.
 *
 * Why: this guard used to call security-api's Telnyx lookup for every sign-up and answer
 * 503 "Signup validation is temporarily unavailable" whenever that lookup failed, which on
 * the new host was every time. The owner's call (25 Sep 2026): sign-up must not depend on
 * that lookup. Codes: INVALID_PHONE_NUMBER (1), INVALID_PHONE_TYPE (2, 4), PHONE_IS_OUR_NUMBER
 * (3). Messages all match the website's /valid (mobile|phone)/ wording.
 */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.signupIdentityValidationGuardOptional = exports.signupIdentityValidationGuard = exports.checkSignupPhone = void 0;
const SignupIdentityValidationService_1 = require("../services/SignupIdentityValidationService");
const libphonenumber = require("google-libphonenumber");
const phoneUtil = libphonenumber.PhoneNumberUtil.getInstance();
const T = libphonenumber.PhoneNumberType;
const PERSONAL_TYPES = new Set([T.MOBILE, T.FIXED_LINE_OR_MOBILE]);
const TYPE_NAME = Object.fromEntries(Object.entries(T).map(([k, v]) => [v, k]));

const reject = (response, status, code, message) => response.status(status).send({ success: false, message, error: { code, message } });

/* Pure apart from the owned-DID lookup and the optional provider call, both injectable for tests.
   Returns { ok: true, e164, type } or { ok: false, status, code, message }. */
const checkSignupPhone = (raw, deps = {}) => __awaiter(void 0, void 0, void 0, function* () {
    const service = deps.service || SignupIdentityValidationService_1.SignupIdentityValidationService;
    const env = deps.env || process.env;
    const text = String(raw === undefined || raw === null ? "" : raw).trim();
    // 1. present and well formed
    let parsed = null;
    try {
        parsed = phoneUtil.parse(text.startsWith("+") ? text : "+" + text.replace(/^00/, ""));
    }
    catch (e) {
        parsed = null;
    }
    if (!text || !parsed || !phoneUtil.isValidNumber(parsed)) {
        return { ok: false, status: 422, code: "INVALID_PHONE_NUMBER", message: "Please enter a valid mobile phone number, with its country code." };
    }
    const e164 = phoneUtil.format(parsed, libphonenumber.PhoneNumberFormat.E164);
    // 2. a type a person can receive codes on
    const type = phoneUtil.getNumberType(parsed);
    if (!PERSONAL_TYPES.has(type)) {
        return { ok: false, status: 403, code: "INVALID_PHONE_TYPE", message: "Please use a valid mobile phone number.", type: TYPE_NAME[type] };
    }
    // 3. not one of our own numbers
    if (yield service.isOwnedDidNumber(e164)) {
        return { ok: false, status: 403, code: "PHONE_IS_OUR_NUMBER", message: "Please use a valid mobile phone number - that one is a line on this platform." };
    }
    // 4. optional carrier lookup; never blocks on an outage
    if (String(env.SIGNUP_PHONE_LOOKUP || "").toLowerCase() === "on") {
        try {
            const result = yield service.validateOtpDestination(e164);
            if (result && result.allowed === false) {
                return { ok: false, status: 403, code: "INVALID_PHONE_TYPE", message: "Please use a valid mobile phone number." };
            }
        }
        catch (error) {
            console.warn("SignupIdentityValidationGuard: line-type lookup unavailable, continuing", { phone: e164.slice(0, 5) + "…", message: error && error.message });
        }
    }
    return { ok: true, e164, type: TYPE_NAME[type] };
});
exports.checkSignupPhone = checkSignupPhone;

/* /signup and /signup-on-trial: a phone is required. */
const signupIdentityValidationGuard = (request, response, next) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const verdict = yield (0, exports.checkSignupPhone)(request.body && request.body.phone);
        if (!verdict.ok)
            return reject(response, verdict.status, verdict.code, verdict.message);
        return next();
    }
    catch (error) {
        /* Only the owned-DID read can throw here. A database problem must not wave an
           unchecked number through on the path that creates an account. */
        console.error("SignupIdentityValidationGuard ~ check failed:", error && error.message);
        return reject(response, 503, "SIGNUP_VALIDATION_UNAVAILABLE", "Signup validation is temporarily unavailable.");
    }
});
exports.signupIdentityValidationGuard = signupIdentityValidationGuard;

/* /validator/account: the email-first pop-up has no phone yet; a phone that IS sent gets the same checks. */
const signupIdentityValidationGuardOptional = (request, response, next) => {
    const raw = request.body && request.body.phone;
    if (raw === undefined || raw === null || String(raw).trim() === "") {
        return next();
    }
    return (0, exports.signupIdentityValidationGuard)(request, response, next);
};
exports.signupIdentityValidationGuardOptional = signupIdentityValidationGuardOptional;
