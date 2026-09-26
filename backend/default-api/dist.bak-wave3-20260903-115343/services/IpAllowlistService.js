"use strict";
/* Reads the company's IP allowlist and records what happened when it was
 * checked at sign-in.
 *
 * WHERE THE SETTINGS ACTUALLY LIVE. Company > Security saves this into the
 * same reserved `user_template` row every other company-wide setting on that
 * screen lives in - the row named "Company Default" - under
 * `settings.company_security.ip_allowlist`. That row is tenant-scoped and this
 * service (default-api) does not have a direct connection to tenant
 * databases; every other admin screen that reads that row does it through
 * `TenantApiService.callTenantApi(dbName, "user/template/listing", ...)`, and
 * this follows the identical path rather than inventing a second one - see
 * `TenantUserTemplateController.list` for the existing precedent.
 *
 * WHY THIS RUNS DURING LOGIN, WHERE THE USER IS NOT YET AUTHENTICATED.
 * `AuthController.login` already knows `findCompany.db_name` at exactly the
 * point this needs it - right after the password has been checked and the
 * company record loaded, before any token is issued. See
 * `AuthController.login.patch.md` for precisely where the one call goes.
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
exports.checkIpAllowlist = exports.getAllowlistSettings = void 0;
const ip_allowlist_1 = require("../lib/ip-allowlist");
const TenantApiService_1 = require("../services/TenantApiService");
const CompanySecurityAuditLog_1 = __importDefault(require("../models/CompanySecurityAuditLog"));
const COMPANY_DEFAULT_TEMPLATE_NAME = "Company Default";
/* Kept out of the request path entirely once this is hit: a company's
 * allowlist does not change every second, and re-fetching it from tenant-api
 * on every login attempt (including every failed password guess) is exactly
 * the kind of load a brute-force attempt would multiply. Mirrors the pattern
 * `CALLING_RULES_CACHE_SECONDS` already uses in the switch's own dialplan
 * service for the same reason. */
const SETTINGS_CACHE_MS = 30000;
const settingsCache = new Map();
const parseMaybeJson = (value) => {
    if (!value)
        return {};
    if (typeof value !== "string")
        return value;
    try {
        return JSON.parse(value);
    }
    catch (_a) {
        return {};
    }
};
/* Any failure here - the tenant API being slow, the row not existing yet, a
 * shape nobody recognises - resolves to `{ enabled: false }`, which
 * `evaluateIpAllowlist` reads as "not enforced". A company that has never
 * touched this feature, or whose settings could not be read just now, is
 * treated exactly as it always has been: nobody is turned away by a check that
 * could not run. The alternative - failing closed when the CHECK itself
 * breaks - turns an infrastructure hiccup into an outage for every customer of
 * every company on this platform at once, which is a far worse failure mode
 * than the one this feature exists to close. */
const getAllowlistSettings = (dbName, companyUuid, 
/* tenant-api's TenantAuthMiddleware rejects, with 400 "Tenant and User
 * headers are required", any request missing ANY of x-db-name,
 * x-user-uuid, x-user-company_uuid or x-user-role. `callTenantApi` builds
 * those from this object (`uuid`, `company_uuid`, `role`). The first
 * version passed only the company, so every call was rejected before it
 * reached the database, and the catch below turned that into "no allowlist
 * configured" - indistinguishable from a company that never set one up.
 * The result was that the feature read as deployed and enabled while
 * enforcing nothing at all, for anybody. Both callers have these to hand:
 * `findUser` in AuthController.login selects uuid+role, and
 * AuthMiddleware's `user` carries both. */
userUuid, userRole) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d;
    const cached = settingsCache.get(dbName);
    if (cached && Date.now() - cached.at < SETTINGS_CACHE_MS) {
        return cached.settings;
    }
    let settings = {
        allow: { enabled: false, entries: [] },
        block: { enabled: false, entries: [] },
        audit_log: [],
    };
    try {
        const response = yield TenantApiService_1.TenantApiService.callTenantApi(dbName, "user/template/listing", "POST", { page: 1, limit: 200, filters: [], search: COMPANY_DEFAULT_TEMPLATE_NAME }, {
            uuid: userUuid !== null && userUuid !== void 0 ? userUuid : undefined,
            company_uuid: companyUuid,
            role: userRole !== null && userRole !== void 0 ? userRole : undefined,
        });
        const rows = ((_c = (_b = (_a = response === null || response === void 0 ? void 0 : response.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) === null || _c === void 0 ? void 0 : _c.rows) || [];
        const exact = rows.find((row) => (row === null || row === void 0 ? void 0 : row.name) === COMPANY_DEFAULT_TEMPLATE_NAME);
        const rowSettings = parseMaybeJson(exact === null || exact === void 0 ? void 0 : exact.settings);
        settings = (0, ip_allowlist_1.migrateLegacyAllowlist)((_d = rowSettings === null || rowSettings === void 0 ? void 0 : rowSettings.company_security) === null || _d === void 0 ? void 0 : _d.ip_allowlist);
    }
    catch (_e) {
        // Deliberately swallowed - see the comment above the function.
    }
    settingsCache.set(dbName, { settings, at: Date.now() });
    return settings;
});
exports.getAllowlistSettings = getAllowlistSettings;
const eventFor = (outcome) => {
    switch (outcome) {
        case "allowed":
            return "ip_allowlist_allowed";
        case "denied":
            return "ip_allowlist_denied";
        case "break_glass":
            return "ip_allowlist_break_glass";
        case "misconfigured_empty":
            return "ip_allowlist_misconfigured";
        default:
            return "";
    }
};
/* The one call `AuthController.login` makes. Evaluates the decision, records
 * it (for every outcome except "not enforced" - a company that has never
 * turned this on does not need a row written for every ordinary login), and
 * returns whether the request may proceed.
 *
 * The audit write is fire-and-forget on purpose: a login that succeeded, or
 * was correctly refused, must not fail or slow down because the LOG of that
 * decision could not be written. If the write fails the decision itself still
 * stands - it was already made before the write was attempted. */
const checkIpAllowlist = (params) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    const { dbName, companyUuid, clientIp, userUuid = null, userRole = null, emailAttempted = null, } = params;
    const settings = yield (0, exports.getAllowlistSettings)(dbName, companyUuid, userUuid, userRole);
    const decision = (0, ip_allowlist_1.evaluateIpAllowlist)(settings, clientIp, new Date());
    const event = eventFor(decision.outcome);
    if (event) {
        CompanySecurityAuditLog_1.default.create({
            company_uuid: companyUuid,
            event,
            client_ip: clientIp,
            user_uuid: userUuid,
            email_attempted: emailAttempted,
            /* Which entry decided this, for either outcome now that block
             * mode exists: in allow mode a "denied" has nothing to name, but
             * in block mode it is exactly the rule that fired - useful to a
             * security review, so it is recorded when present rather than only
             * on "allowed". */
            matched_cidr: decision.outcome === "allowed" || decision.outcome === "denied"
                ? ((_b = (_a = decision.matched) === null || _a === void 0 ? void 0 : _a.cidr) !== null && _b !== void 0 ? _b : null)
                : null,
        }).catch(() => {
            // See the comment above: a logging failure must never surface as a
            // login failure.
        });
    }
    const allowed = decision.outcome === "not_enforced" ||
        decision.outcome === "break_glass" ||
        decision.outcome === "allowed" ||
        decision.outcome === "misconfigured_empty";
    return { allowed, decision };
});
exports.checkIpAllowlist = checkIpAllowlist;
