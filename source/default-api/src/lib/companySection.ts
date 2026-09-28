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

import Company from "@/models/Company";
import CompanyPolicyService from "@/services/CompanyPolicyService";

const parse = (value: unknown): any => {
    if (typeof value === "string") {
        try {
            return JSON.parse(value);
        } catch {
            return null;
        }
    }
    return value ?? null;
};

/** The tenant database of a company, or "" when unknown. */
export const dbNameForCompany = async (company_uuid: string): Promise<string> => {
    if (!company_uuid) return "";
    const company: any = await Company.findOne({ where: { uuid: company_uuid }, attributes: ["uuid", "db_name"] });
    return String(company?.db_name || "").trim();
};

/**
 * The parsed section (e.g. `company_security`, `company_messaging`,
 * `desk_phones`, `company_policies`) or null. `actor_uuid` is who the read is
 * done on behalf of; tenant-api insists on an identity on every call.
 */
export const readCompanySection = async (
    db_name: string,
    company_uuid: string,
    section: string,
    actor_uuid?: string | null,
): Promise<any | null> => {
    const db = String(db_name || "").trim();
    if (!db || !section) return null;
    const who = {
        db_name: db,
        company_uuid,
        role: "ADMIN",
        uuid: actor_uuid || "system",
        extension: "",
        first_name: "Company",
        last_name: "settings",
    } as any;
    const policy = await CompanyPolicyService.readPolicy(who);
    if (policy.source === "none") return null;
    const settings = parse(policy.settings);
    const value = settings && typeof settings === "object" ? parse(settings[section]) : null;
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
};

/* ---- The rules the sign-in and messaging paths ask about ----------------- */

export interface MfaRule {
    /** Everyone signing in with a password must pass the emailed code. */
    required: boolean;
    /** Named people the company lets skip it (never admins, the screen refuses those). */
    exempt_user_uuids: string[];
}

export const mfaRuleFrom = (security: any): MfaRule => {
    const mfa = security && typeof security === "object" ? security.mfa : null;
    const list = Array.isArray(mfa?.exempt_user_uuids) ? mfa.exempt_user_uuids : [];
    return {
        required: mfa?.required === true,
        exempt_user_uuids: list.filter((v: unknown) => typeof v === "string" && v.trim() !== ""),
    };
};

/**
 * May this person skip the second factor on a trusted device? False when the
 * company requires MFA and the person is not on its exception list. A rule
 * that cannot be read counts as "required": the cost of asking for a code
 * nobody needed is one email; the cost of skipping one that was required is
 * the whole point of the setting.
 */
export const trustedDeviceSkipAllowed = (security: any, user_uuid: string, readFailed = false): boolean => {
    if (readFailed) return false;
    const rule = mfaRuleFrom(security);
    if (!rule.required) return true;
    return rule.exempt_user_uuids.includes(String(user_uuid || ""));
};

/** Whether the company allows SMS/MMS at all. Unset means yes, as it always did. */
export const smsAllowedFrom = (messaging: any): boolean => {
    const sms = messaging && typeof messaging === "object" ? messaging.sms_mms : null;
    return !(sms && sms.enabled === false);
};

/** The HELP reply text the company wrote down, or "" when there is none. */
export const helpReplyFrom = (messaging: any): string => {
    const help = messaging && typeof messaging === "object" ? messaging.help_message : null;
    const text = typeof help?.text === "string" ? help.text.trim() : "";
    return text.slice(0, 500);
};

/* The CTIA keywords, matched on the whole trimmed message with trailing
   punctuation dropped: "HELP" and "help." count, "help me with my bill" does not. */
const HELP_WORDS = new Set(["help", "info"]);
export const isHelpKeyword = (text: unknown): boolean => {
    const word = String(text ?? "").trim().replace(/[.!,?]+$/, "").toLowerCase();
    return HELP_WORDS.has(word);
};

/** The voicemail PIN length the company insists on, 4..10, or null when unset. */
export const minPinLengthFrom = (policies: any): number | null => {
    const raw = policies && typeof policies === "object" ? policies?.voicemail?.min_pin_length : null;
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    return Math.min(10, Math.max(4, Math.round(n)));
};

/** Whether people may add a desk phone for themselves. Off unless switched on. */
export const selfSetupAllowedFrom = (deskPhones: any): boolean =>
    !!deskPhones && typeof deskPhones === "object" && deskPhones.allow_self_setup === true;

/* ---- Company > Policies > International calling for new people ----------- */

export type InternationalNewUserDefault = "blocked" | "allowed" | null;

/** What a newly added person starts on: "blocked", "allowed", or null when the
 *  company has not chosen (the person then follows the company rule, as today). */
export const internationalNewUserDefaultFrom = (policies: any): InternationalNewUserDefault => {
    const raw =
        policies && typeof policies === "object" ? policies?.international_calling?.new_user_default : null;
    return raw === "blocked" || raw === "allowed" ? raw : null;
};

/**
 * The block written onto `users.settings.international_calling` for a new person,
 * or undefined when the company has no default. It is the shape the switch reads
 * on every outbound call (dialplan get_calling_rules: `allowed` true/false, a
 * country list only under "allowed") and the shape the website's own
 * buildPersonInternationalRule writes, so the person's screen shows it as is.
 */
export const internationalRuleForNewUser = (
    policies: any,
    now: Date = new Date(),
): { allowed: boolean; countries: string[]; updated_at: string } | undefined => {
    const choice = internationalNewUserDefaultFrom(policies);
    if (!choice) return undefined;
    return { allowed: choice === "allowed", countries: [], updated_at: now.toISOString() };
};
