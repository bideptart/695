"use strict";
/* One company-wide setting section, read from the company's own database.
 *
 * Company settings are written by the website as one row per section in
 * `<tenant db>.company_settings` (older tenants keep them as top-level keys of
 * the "Company Default" template row). tenant-api folds either store into one
 * record on `user/company-settings/policy`, and CompanyPolicyService already
 * reads and caches that record for the user create/update paths. This helper is
 * the same read, addressed by section, for the code paths that need one rule and
 * do not carry a signed-in admin: sign-in (MFA), the SMS gateway (texting on/off,
 * HELP reply), desk phone self setup, provisioning.
 *
 * Every caller gets `null` for "not set" AND for "could not be read"; each one
 * decides its own safe direction from that (MFA fails closed, texting fails
 * open). The failure is logged by CompanyPolicyService so it is not invisible.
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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.internationalRuleForNewUser = exports.internationalNewUserDefaultFrom = exports.selfSetupAllowedFrom = exports.minPinLengthFrom = exports.isHelpKeyword = exports.helpReplyFrom = exports.smsAllowedFrom = exports.trustedDeviceSkipAllowed = exports.mfaRuleFrom = exports.readCompanySection = exports.dbNameForCompany = void 0;
const Company_1 = __importDefault(require("../models/Company"));
const CompanyPolicyService_1 = __importDefault(require("../services/CompanyPolicyService"));
const parse = (value) => {
    if (typeof value === "string") {
        try {
            return JSON.parse(value);
        }
        catch (_a) {
            return null;
        }
    }
    return value !== null && value !== void 0 ? value : null;
};
/** The tenant database of a company, or "" when unknown. */
const dbNameForCompany = (company_uuid) => __awaiter(void 0, void 0, void 0, function* () {
    if (!company_uuid)
        return "";
    const company = yield Company_1.default.findOne({ where: { uuid: company_uuid }, attributes: ["uuid", "db_name"] });
    return String((company === null || company === void 0 ? void 0 : company.db_name) || "").trim();
});
exports.dbNameForCompany = dbNameForCompany;
/**
 * The parsed section (e.g. `company_security`, `company_messaging`,
 * `desk_phones`, `company_policies`) or null. `actor_uuid` is who the read is
 * done on behalf of; tenant-api insists on an identity on every call.
 */
const readCompanySection = (db_name, company_uuid, section, actor_uuid) => __awaiter(void 0, void 0, void 0, function* () {
    const db = String(db_name || "").trim();
    if (!db || !section)
        return null;
    const who = {
        db_name: db,
        company_uuid,
        role: "ADMIN",
        uuid: actor_uuid || "system",
        extension: "",
        first_name: "Company",
        last_name: "settings",
    };
    const policy = yield CompanyPolicyService_1.default.readPolicy(who);
    if (policy.source === "none")
        return null;
    const settings = parse(policy.settings);
    const value = settings && typeof settings === "object" ? parse(settings[section]) : null;
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
});
exports.readCompanySection = readCompanySection;
const mfaRuleFrom = (security) => {
    const mfa = security && typeof security === "object" ? security.mfa : null;
    const list = Array.isArray(mfa === null || mfa === void 0 ? void 0 : mfa.exempt_user_uuids) ? mfa.exempt_user_uuids : [];
    return {
        required: (mfa === null || mfa === void 0 ? void 0 : mfa.required) === true,
        exempt_user_uuids: list.filter((v) => typeof v === "string" && v.trim() !== ""),
    };
};
exports.mfaRuleFrom = mfaRuleFrom;
/**
 * May this person skip the second factor on a trusted device? False when the
 * company requires MFA and the person is not on its exception list. A rule
 * that cannot be read counts as "required": the cost of asking for a code
 * nobody needed is one email; the cost of skipping one that was required is
 * the whole point of the setting.
 */
const trustedDeviceSkipAllowed = (security, user_uuid, readFailed = false) => {
    if (readFailed)
        return false;
    const rule = (0, exports.mfaRuleFrom)(security);
    if (!rule.required)
        return true;
    return rule.exempt_user_uuids.includes(String(user_uuid || ""));
};
exports.trustedDeviceSkipAllowed = trustedDeviceSkipAllowed;
/** Whether the company allows SMS/MMS at all. Unset means yes, as it always did. */
const smsAllowedFrom = (messaging) => {
    const sms = messaging && typeof messaging === "object" ? messaging.sms_mms : null;
    return !(sms && sms.enabled === false);
};
exports.smsAllowedFrom = smsAllowedFrom;
/** The HELP reply text the company wrote down, or "" when there is none. */
const helpReplyFrom = (messaging) => {
    const help = messaging && typeof messaging === "object" ? messaging.help_message : null;
    const text = typeof (help === null || help === void 0 ? void 0 : help.text) === "string" ? help.text.trim() : "";
    return text.slice(0, 500);
};
exports.helpReplyFrom = helpReplyFrom;
/* The CTIA keywords, matched on the whole trimmed message with trailing
   punctuation dropped: "HELP" and "help." count, "help me with my bill" does not. */
const HELP_WORDS = new Set(["help", "info"]);
const isHelpKeyword = (text) => {
    const word = String(text !== null && text !== void 0 ? text : "").trim().replace(/[.!,?]+$/, "").toLowerCase();
    return HELP_WORDS.has(word);
};
exports.isHelpKeyword = isHelpKeyword;
/** The voicemail PIN length the company insists on, 4..10, or null when unset. */
const minPinLengthFrom = (policies) => {
    var _a;
    const raw = policies && typeof policies === "object" ? (_a = policies === null || policies === void 0 ? void 0 : policies.voicemail) === null || _a === void 0 ? void 0 : _a.min_pin_length : null;
    const n = Number(raw);
    if (!Number.isFinite(n))
        return null;
    return Math.min(10, Math.max(4, Math.round(n)));
};
exports.minPinLengthFrom = minPinLengthFrom;
/** Whether people may add a desk phone for themselves. Off unless switched on. */
const selfSetupAllowedFrom = (deskPhones) => !!deskPhones && typeof deskPhones === "object" && deskPhones.allow_self_setup === true;
exports.selfSetupAllowedFrom = selfSetupAllowedFrom;
/** What a newly added person starts on: "blocked", "allowed", or null when the
 *  company has not chosen (the person then follows the company rule, as today). */
const internationalNewUserDefaultFrom = (policies) => {
    var _a;
    const raw = policies && typeof policies === "object" ? (_a = policies === null || policies === void 0 ? void 0 : policies.international_calling) === null || _a === void 0 ? void 0 : _a.new_user_default : null;
    return raw === "blocked" || raw === "allowed" ? raw : null;
};
exports.internationalNewUserDefaultFrom = internationalNewUserDefaultFrom;
/**
 * The block written onto `users.settings.international_calling` for a new person,
 * or undefined when the company has no default. It is the shape the switch reads
 * on every outbound call (dialplan get_calling_rules: `allowed` true/false, a
 * country list only under "allowed") and the shape the website's own
 * buildPersonInternationalRule writes, so the person's screen shows it as is.
 */
const internationalRuleForNewUser = (policies, now = new Date()) => {
    const choice = (0, exports.internationalNewUserDefaultFrom)(policies);
    if (!choice)
        return undefined;
    return { allowed: choice === "allowed", countries: [], updated_at: now.toISOString() };
};
exports.internationalRuleForNewUser = internationalRuleForNewUser;
