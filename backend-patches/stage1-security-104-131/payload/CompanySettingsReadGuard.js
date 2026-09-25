"use strict";
/* MCM_COMPANY_SETTINGS_READ_GUARD_V1
 *
 * Who may READ which company-settings section, and what everybody else is
 * shown instead.
 *
 * THE PROBLEM THIS SOLVES
 *
 * On 181 the four company-settings reads carry `AuthMiddleware` and nothing
 * else. tenant-api's own controller header documents that as deliberate
 * ("everyone signed in"). It is not safe, because one of the sections is
 * `company_security`, and that section holds:
 *
 *   provisioning.scim.token_hash   the SCIM bearer token's sha256 - an
 *                                  offline-crackable credential
 *   allowed_domains                which e-mail domains may sign in
 *   idle_timeout                   {enabled, seconds}
 *   the IP allowlist and its break-glass windows
 *
 * `list` returns every section unfiltered, so any signed-in agent of the
 * company already receives all of that, and `history` returns every past
 * version of it with who changed it and when.
 *
 * WHY THE ROUTES ARE NOT SIMPLY GATED
 *
 * `list` cannot be made administrators-only. It is the load-bearing read of
 * the whole web app: `fetchCompanyDefaults` calls it and roughly sixty call
 * sites call that, including `useIdleTimeout()` in src/layout/auth-layout.tsx,
 * which wraps EVERY signed-in page, and the company logo mark in the header.
 * Putting an admin guard on `list` would sign nobody out but would break the
 * header, the idle timeout, recording access, transfer permissions, messaging
 * permissions and the dialpad for every non-administrator on the platform.
 *
 * So the rule is split by shape, not by route name:
 *
 *   returns EVERYTHING  (list, policy)  -> redact, never refuse
 *   names ONE section   (get, history)  -> refuse when the section is sensitive
 *   writes ONE section  (save)          -> refuse when the section is sensitive
 *
 * `save` is included deliberately. Without it, a caller who was redacted on
 * read and then saved the screen back would overwrite the SCIM token hash and
 * the IP allowlist with the reduced copy they were given. Read and write are
 * gated by the same rule so that cannot happen.
 *
 * WHAT A NON-ADMINISTRATOR STILL SEES
 *
 * An allowlist, not a denylist: `company_security` is reduced to the keys in
 * NON_ADMIN_SECTION_FIELDS and everything else is dropped. A new sensitive key
 * added to that section later is therefore hidden by default rather than
 * exposed by default. `idle_timeout` stays because the idle-timeout hook on
 * every page needs it and it is not a secret - and because the timeout is
 * enforced server-side in AuthMiddleware regardless of what the browser reads.
 *
 * The reduced envelope is flagged `redacted: true` so a screen can tell the
 * difference between "this section is empty" and "you were not shown all of
 * it".
 *
 * FAILURE MODE
 *
 * If the caller's role cannot be resolved, `isAdminCaller` answers false:
 * reads are redacted and the three section routes refuse. Fail closed. That is
 * the opposite of a 500, so a role-service wobble degrades what people can see
 * rather than signing the platform out.
 *
 * The decision is the resolved system role (ADMIN, MANAGER, SUB-ADMIN), taken
 * through exactly the same RoleResolverService + decideAdminAction path that
 * middlewares/RoleGuard.js uses. AGENT and SUPERVISOR are not administrators.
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
exports.RequireAdminForSensitiveSection = exports.redactPolicySettings = exports.redactSectionsMap = exports.redactSectionSettings = exports.isSensitiveSection = exports.isAdminCaller = exports.NON_ADMIN_SECTION_FIELDS = exports.SENSITIVE_SECTIONS = void 0;
const RoleResolverService_1 = __importDefault(require("../services/RoleResolverService"));
const roleGuard_1 = require("../helpers/roleGuard");

/** Sections an ordinary member of the company may not read in full, name by
    name, get by name, or overwrite. */
exports.SENSITIVE_SECTIONS = ["company_security"];

/** The ONLY keys a non-administrator is shown from each sensitive section.
    Allowlist: anything not named here is dropped. */
exports.NON_ADMIN_SECTION_FIELDS = {
    company_security: ["idle_timeout"],
};

/** Metadata dropped from a redacted envelope: who last changed the company's
    security policy is itself not an ordinary member's business. `version` and
    `updated_at` stay, because assembleFromSections on the website needs them. */
const REDACTED_ENVELOPE_FIELDS = ["updated_by", "updated_by_name"];

const isSensitiveSection = (section) => exports.SENSITIVE_SECTIONS.indexOf(String(section || "").trim()) !== -1;
exports.isSensitiveSection = isSensitiveSection;

/** True only for a caller whose resolved system role is an administrator.
    Never throws: an unresolvable caller is not an administrator. */
const isAdminCaller = (auth) => __awaiter(void 0, void 0, void 0, function* () {
    if (!(auth === null || auth === void 0 ? void 0 : auth.uuid) || !(auth === null || auth === void 0 ? void 0 : auth.company_uuid))
        return false;
    try {
        const caller = yield RoleResolverService_1.default.resolveCaller(auth);
        const decision = (0, roleGuard_1.decideAdminAction)({ caller });
        return !!(decision && decision.ok);
    }
    catch (error) {
        console.error("CompanySettingsReadGuard: could not resolve the caller's role, treating as non-admin:", (error === null || error === void 0 ? void 0 : error.message) || error);
        return false;
    }
});
exports.isAdminCaller = isAdminCaller;

/* The stored value is declared JSON but has been written as a JSON string in
   places, so both shapes turn up (same note as tenant-api's
   helpers/companySettingsSections.js). */
const asObject = (value) => {
    if (!value)
        return null;
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);
            return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
        }
        catch (error) {
            return null;
        }
    }
    return typeof value === "object" && !Array.isArray(value) ? value : null;
};

/** One sensitive section's settings, reduced to its allowlist. Returns the
    value unchanged when the section is not sensitive. */
const redactSectionSettings = (section, settings) => {
    const allowed = exports.NON_ADMIN_SECTION_FIELDS[String(section || "").trim()];
    if (!allowed)
        return settings;
    const object = asObject(settings);
    if (!object)
        return {};
    const kept = {};
    allowed.forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(object, key))
            kept[key] = object[key];
    });
    return kept;
};
exports.redactSectionSettings = redactSectionSettings;

/** The `sections` map of a `list` reply, redacted for a non-administrator.
    Returns the map unchanged when `isAdmin` is true. Never throws: a reply in
    an unexpected shape is handed back as it came, because breaking every
    screen on the platform is worse than the leak this closes. */
const redactSectionsMap = (sections, isAdmin) => {
    if (isAdmin)
        return sections;
    if (!sections || typeof sections !== "object" || Array.isArray(sections))
        return sections;
    const out = {};
    Object.keys(sections).forEach((name) => {
        const envelope = sections[name];
        if (!(0, exports.isSensitiveSection)(name) || !envelope || typeof envelope !== "object") {
            out[name] = envelope;
            return;
        }
        const reduced = Object.assign({}, envelope, {
            settings: (0, exports.redactSectionSettings)(name, envelope.settings),
            redacted: true,
        });
        REDACTED_ENVELOPE_FIELDS.forEach((field) => { delete reduced[field]; });
        out[name] = reduced;
    });
    return out;
};
exports.redactSectionsMap = redactSectionsMap;

/** The folded `settings` object of a `policy` reply, redacted the same way.
    Folded settings are keyed by section name, so the same rule applies. */
const redactPolicySettings = (settings, isAdmin) => {
    if (isAdmin)
        return settings;
    const object = asObject(settings);
    if (!object)
        return settings;
    const out = Object.assign({}, object);
    exports.SENSITIVE_SECTIONS.forEach((name) => {
        if (Object.prototype.hasOwnProperty.call(out, name)) {
            out[name] = (0, exports.redactSectionSettings)(name, out[name]);
        }
    });
    return out;
};
exports.redactPolicySettings = redactPolicySettings;

/** Express guard for the routes that name ONE section in the body - `get`,
    `history` and `save`. A non-sensitive section passes straight through, so
    an agent still reads break reasons, the duty policy and the campaign
    timers, which their own screens need. */
const RequireAdminForSensitiveSection = () => (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const section = String((((_a = req.body) === null || _a === void 0 ? void 0 : _a.section) || "")).trim();
    if (!(0, exports.isSensitiveSection)(section))
        return next();
    const admin = yield (0, exports.isAdminCaller)(req.auth);
    if (admin)
        return next();
    return res.status(403).json({
        success: false,
        message: "Only an administrator can see or change the company's security settings.",
        section,
    });
});
exports.RequireAdminForSensitiveSection = RequireAdminForSensitiveSection;
exports.default = exports.RequireAdminForSensitiveSection;
