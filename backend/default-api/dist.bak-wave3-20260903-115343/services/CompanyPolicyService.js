"use strict";
/* The company's rules, as seen from the user create and update paths.
 *
 * The `users` table lives in the main database, so seeding a new person and refusing
 * a locked change both happen here in default-api. The rules themselves live in the
 * company's own database (`company_settings`, falling back to the old "Company
 * Default" template row), which tenant-api owns. Rather than have two services read
 * the same tenant table - the `tenantDb()` helper here opens a fresh connection pool
 * on every call, which would leak on a per-request path - this asks tenant-api for
 * the folded record through the existing proxy channel and keeps it for half a
 * minute.
 *
 * FAILS OPEN, ON PURPOSE
 *
 * If tenant-api cannot answer, this returns "no rules": nothing is seeded and
 * nothing is refused. That is exactly what the platform did before this existed, and
 * the alternative - every settings save on every phone failing whenever tenant-api
 * hiccups - is worse than a lock that is briefly unenforced. The failure is logged so
 * it is not invisible.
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
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.invalidateCompanyPolicy = void 0;
const TenantApiService_1 = require("../services/TenantApiService");
const companyRuleFlags_1 = require("../helpers/companyRuleFlags");
const NONE = { source: "none", settings: null, greetings: null };
const TTL_MS = 30 * 1000;
const cache = {};
const invalidateCompanyPolicy = (dbName) => {
    if (dbName) {
        delete cache[dbName];
        return;
    }
    Object.keys(cache).forEach((key) => delete cache[key]);
};
exports.invalidateCompanyPolicy = invalidateCompanyPolicy;
class CompanyPolicyService {
}
_a = CompanyPolicyService;
CompanyPolicyService.readPolicy = (auth) => __awaiter(void 0, void 0, void 0, function* () {
    var _b, _c, _d, _e;
    const dbName = String((auth === null || auth === void 0 ? void 0 : auth.db_name) || "").trim();
    if (!dbName)
        return NONE;
    const cached = cache[dbName];
    const now = Date.now();
    if (cached && cached.expiresAt > now)
        return cached.value;
    try {
        const response = yield TenantApiService_1.TenantApiService.callTenantApi(dbName, "user/company-settings/policy", "POST", {}, auth);
        const result = (_c = (_b = response === null || response === void 0 ? void 0 : response.data) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.result;
        const value = result && result.source && result.source !== "none"
            ? { source: result.source, settings: (_d = result.settings) !== null && _d !== void 0 ? _d : null, greetings: (_e = result.greetings) !== null && _e !== void 0 ? _e : null }
            : NONE;
        cache[dbName] = { value, expiresAt: now + TTL_MS };
        return value;
    }
    catch (error) {
        console.error(`companyPolicy: could not read the company rules for ${dbName}; treating as no rules.`, (error === null || error === void 0 ? void 0 : error.message) || error);
        return NONE;
    }
});
/**
 * A new person's settings: the generated defaults, with every company value whose
 * rule says `apply` written over them, and anything the caller sent for the
 * person explicitly written over that.
 */
CompanyPolicyService.seedNewUserSettings = (auth, defaults, explicit) => __awaiter(void 0, void 0, void 0, function* () {
    const policy = yield _a.readPolicy(auth);
    if (policy.source === "none")
        return { settings: defaults, applied: [] };
    return (0, companyRuleFlags_1.applyCompanyRules)(policy.settings, defaults, explicit);
});
/**
 * Which locked rules an update would change. Empty means it may proceed.
 */
CompanyPolicyService.lockedViolations = (auth, storedSettings, incomingSettings) => __awaiter(void 0, void 0, void 0, function* () {
    const policy = yield _a.readPolicy(auth);
    if (policy.source === "none")
        return [];
    return (0, companyRuleFlags_1.lockedFieldViolations)(policy.settings, storedSettings, incomingSettings);
});
exports.default = CompanyPolicyService;
