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
 * hiccups - is worse than a lock that is briefly unenforced. A failure is kept for
 * five seconds, logged once a minute per company with the caller named, counted in
 * companyPolicyReadHealth() and written to logs/company-policy-health.json for the
 * status page, so it is not invisible and cannot flood.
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
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.invalidateCompanyPolicy = exports.resetCompanyPolicyReadHealth = exports.companyPolicyReadHealth = exports.seedInternationalCalling = void 0;
const TenantApiService_1 = require("../services/TenantApiService");
const companyRuleFlags_1 = require("../helpers/companyRuleFlags");
const companySection_1 = require("../lib/companySection");
const SitePolicyService_1 = __importDefault(require("../services/SitePolicyService"));
const newUserSeeds_1 = require("../helpers/newUserSeeds");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const NONE = { source: "none", settings: null, greetings: null };
const parseJson = (value) => {
    if (typeof value === "string") {
        try {
            return JSON.parse(value);
        }
        catch (_b) {
            return null;
        }
    }
    return value !== null && value !== void 0 ? value : null;
};
/**
 * Company > Policies > "International calling: default for new users".
 *
 * Applied after the rule flags, and only when the caller sent nothing for this
 * person's `international_calling` - an admin who chose for the person on the
 * add form is not overruled by the company default. The website used to claim it
 * did this in the browser; it never did, and the server is where every add path
 * meets, so it is done here. A company with no choice seeds nothing, which
 * leaves the person following the company rule exactly as before.
 */
const seedInternationalCalling = (result, companySettings, explicit) => {
    const sent = explicit && typeof explicit === "object" ? explicit.international_calling : undefined;
    if (sent !== undefined)
        return result;
    const settings = parseJson(companySettings);
    const policies = settings && typeof settings === "object" ? parseJson(settings.company_policies) : null;
    const block = (0, companySection_1.internationalRuleForNewUser)(policies);
    if (!block)
        return result;
    return Object.assign(Object.assign({}, result), { settings: Object.assign(Object.assign({}, (result.settings || {})), { international_calling: block }) });
};
exports.seedInternationalCalling = seedInternationalCalling;
const TTL_MS = 30 * 1000;
/* A failed read is remembered too, briefly. Without this one hot caller (the
   auth middleware runs on every request) turned every failure into a fresh
   tenant-api round trip and a fresh log line: 90,000 calls and lines a day on
   11-15 Sep 2026, three quarters of everything tenant-api was asked. */
const FAIL_TTL_MS = 5 * 1000;
/* One log line per company per minute; the count of what was suppressed rides
   on the next line, so nothing is lost and nothing floods. */
const LOG_EVERY_MS = 60 * 1000;
const HEALTH_WINDOW_MS = 5 * 60 * 1000;
const HEALTH_FILE_EVERY_MS = 60 * 1000;
/* Read by status.mycountrymobile.com (/opt/status-monitor/server.js) so a
   silent fail-open cannot hide again: the status page goes DEGRADED while
   reads are failing. Beside the request/error logs, same directory as
   TenantApiService's logDir. */
const HEALTH_FILE = process.env.COMPANY_POLICY_HEALTH_FILE || path_1.default.join(__dirname, "../../logs/company-policy-health.json");
/* tenant-api's TenantAuthMiddleware answers 400 "Tenant and User headers are
   required" when any of these is missing from the auth object. Checked here
   before the call, with the caller named, because the 400 itself says nothing
   about who forgot what. */
const IDENTITY_FIELDS = ["uuid", "company_uuid", "role"];
const missingIdentity = (auth) => IDENTITY_FIELDS.filter((key) => { var _b; return !String((_b = auth === null || auth === void 0 ? void 0 : auth[key]) !== null && _b !== void 0 ? _b : "").trim(); });
/* The first stack frame outside this file, as "dir/file.js:line". */
const callerOf = () => {
    const stack = String(new Error().stack || "").split("\n").slice(1);
    for (const frame of stack) {
        if (frame.includes("CompanyPolicyService"))
            continue;
        const m = frame.match(/\(?([^()\s]+):(\d+):\d+\)?$/);
        if (!m)
            continue;
        const parts = m[1].split(/[\\/]/);
        return `${parts.slice(-2).join("/")}:${m[2]}`;
    }
    return "unknown";
};
const health = {
    startedAt: Date.now(),
    total: 0,
    recent: [],
    byDb: {},
    lastSuccessAt: 0,
    lastFailure: null,
    lastFileWriteAt: 0,
};
const pruneRecent = (now) => {
    while (health.recent.length && health.recent[0] < now - HEALTH_WINDOW_MS)
        health.recent.shift();
};
/** What the reads have been doing lately; the status page reads the same shape from HEALTH_FILE. */
const companyPolicyReadHealth = (now = Date.now()) => {
    pruneRecent(now);
    return {
        ok: health.recent.length === 0,
        failures_last_5m: health.recent.length,
        failures_total: health.total,
        companies_failing: Object.keys(health.byDb).length,
        last_failure: health.lastFailure
            ? Object.assign(Object.assign({}, health.lastFailure), { at: new Date(health.lastFailure.at).toISOString() }) : null,
        last_success_at: health.lastSuccessAt ? new Date(health.lastSuccessAt).toISOString() : null,
        since: new Date(health.startedAt).toISOString(),
        updated_at: new Date(now).toISOString(),
    };
};
exports.companyPolicyReadHealth = companyPolicyReadHealth;
const writeHealthFile = (now, force = false) => {
    if (!force && now - health.lastFileWriteAt < HEALTH_FILE_EVERY_MS)
        return;
    health.lastFileWriteAt = now;
    fs_1.default.promises
        .writeFile(HEALTH_FILE, JSON.stringify((0, exports.companyPolicyReadHealth)(now), null, 2))
        .catch(() => undefined);
};
const noteFailure = (dbName, reason, now, caller) => {
    health.total += 1;
    health.recent.push(now);
    pruneRecent(now);
    health.lastFailure = { db: dbName, reason, caller, at: now };
    const entry = health.byDb[dbName] || { count: 0, suppressed: 0, lastAt: 0, lastReason: "", lastCaller: "", lastLoggedAt: 0 };
    entry.count += 1;
    entry.lastAt = now;
    entry.lastReason = reason;
    entry.lastCaller = caller;
    health.byDb[dbName] = entry;
    if (now - entry.lastLoggedAt >= LOG_EVERY_MS) {
        const more = entry.suppressed ? `; ${entry.suppressed} more in the last minute not logged` : "";
        console.error(`companyPolicy: could not read the company rules for ${dbName}; treating as no rules. ${reason} (caller ${caller}${more})`);
        entry.lastLoggedAt = now;
        entry.suppressed = 0;
    }
    else {
        entry.suppressed += 1;
    }
    writeHealthFile(now);
};
const noteSuccess = (dbName, now) => {
    health.lastSuccessAt = now;
    const entry = health.byDb[dbName];
    if (entry) {
        console.warn(`companyPolicy: reads for ${dbName} recovered after ${entry.count} failure(s); last: ${entry.lastReason}`);
        delete health.byDb[dbName];
        writeHealthFile(now, true);
        return;
    }
    writeHealthFile(now);
};
/** Tests only: forget every counter and cached row. */
const resetCompanyPolicyReadHealth = () => {
    health.startedAt = Date.now();
    health.total = 0;
    health.recent = [];
    health.byDb = {};
    health.lastSuccessAt = 0;
    health.lastFailure = null;
    health.lastFileWriteAt = 0;
    (0, exports.invalidateCompanyPolicy)();
};
exports.resetCompanyPolicyReadHealth = resetCompanyPolicyReadHealth;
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
    /* Taken before the await: the transpiled async chain keeps no caller
       frame after it. Only on a cache miss, where the round trip that
       follows costs a thousand times more than a stack capture. */
    const caller = callerOf();
    /* A caller that cannot be named to tenant-api is refused here, cheaply
       and with its own name in the log, instead of paying for a 400. Not
       cached: a correct caller a moment later must still get the rules. */
    const missing = missingIdentity(auth);
    if (missing.length) {
        noteFailure(dbName, `the caller passed no ${missing.join(", ")} (tenant-api needs x-user-uuid, x-user-company_uuid and x-user-role)`, now, caller);
        return NONE;
    }
    try {
        const response = yield TenantApiService_1.TenantApiService.callTenantApi(dbName, "user/company-settings/policy", "POST", {}, auth);
        const result = (_c = (_b = response === null || response === void 0 ? void 0 : response.data) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.result;
        const value = result && result.source && result.source !== "none"
            ? { source: result.source, settings: (_d = result.settings) !== null && _d !== void 0 ? _d : null, greetings: (_e = result.greetings) !== null && _e !== void 0 ? _e : null }
            : NONE;
        cache[dbName] = { value, expiresAt: now + TTL_MS };
        noteSuccess(dbName, now);
        return value;
    }
    catch (error) {
        cache[dbName] = { value: NONE, expiresAt: now + FAIL_TTL_MS };
        noteFailure(dbName, String((error === null || error === void 0 ? void 0 : error.message) || error), now, caller);
        return NONE;
    }
});
/**
 * A new person's settings: the generated defaults, with every company value whose
 * rule says `apply` written over them, and anything the caller sent for the
 * person explicitly written over that.
 */
CompanyPolicyService.seedNewUserSettings = (auth, defaults, explicit, siteUuid) => __awaiter(void 0, void 0, void 0, function* () {
    const policy = yield _a.readPolicy(auth);
    let seeded = (0, companyRuleFlags_1.applyCompanyRules)(policy.source === "none" ? null : policy.settings, defaults);
    if (policy.source !== "none") {
        seeded = (0, exports.seedInternationalCalling)(seeded, policy.settings, explicit);
        seeded = (0, newUserSeeds_1.seedTranscriptionDefault)(seeded, policy.settings, explicit);
    }
    const office = yield SitePolicyService_1.default.effective((auth === null || auth === void 0 ? void 0 : auth.company_uuid) || "", siteUuid);
    const withOffice = (0, companyRuleFlags_1.applyCompanyRules)(office.source === "none" ? null : office.settings, seeded.settings, explicit);
    return {
        settings: withOffice.settings,
        applied: Array.from(new Set([...seeded.applied, ...withOffice.applied])),
    };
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
