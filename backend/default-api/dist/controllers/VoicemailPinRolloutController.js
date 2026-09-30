"use strict";
/* Voicemail PIN rollout: the admin screen at Company > Voicemail PIN rollout.
 *
 * The screen shipped without this. It reads every person's stored PIN, scores it
 * against the company's minimum length, and groups the result by office. The
 * rollout policy itself (required / enforce_after) is an ordinary company
 * settings section in tenant-api, so it versions and keeps history like the rest.
 *
 * Reached as POST /api/site/policy/voicemail-pin/{adoption,remind,save,history}.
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
const BaseController_1 = __importDefault(require("./BaseController"));
const responseHelper_1 = require("../helpers/responseHelper");
const globalResponse_1 = __importDefault(require("../responses/globalResponse"));
const User_2 = __importDefault(require("../models/User"));
const Site_1 = __importDefault(require("../models/Site"));
const CompanyPolicyService_2 = __importDefault(require("../services/CompanyPolicyService"));
const companySection_1 = require("../lib/companySection");
const voicemailPinRules_1 = require("../lib/voicemailPinRules");
const TenantApiService_1 = require("../services/TenantApiService");
const emailHelper_1 = require("../helpers/emailHelper");
const SECTION = "voicemail_pin_rollout";
const BASE = "user/company-settings";
const REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const parseSettings = (value) => {
    if (typeof value === "string") {
        try {
            return JSON.parse(value);
        }
        catch (error) {
            return null;
        }
    }
    return value && typeof value === "object" ? value : null;
};
const pinOf = (settings) => {
    const node = settings === null || settings === void 0 ? void 0 : settings.voicemail_pin;
    const raw = node && typeof node === "object" ? node.value : undefined;
    return raw === undefined || raw === null ? "" : String(raw).trim();
};
const remindersOf = (settings) => {
    const node = settings === null || settings === void 0 ? void 0 : settings.voicemail_pin;
    const r = node && typeof node === "object" ? node.reminders : null;
    return {
        count: Number((r === null || r === void 0 ? void 0 : r.count) || 0) || 0,
        last_at: typeof (r === null || r === void 0 ? void 0 : r.last_at) === "string" ? r.last_at : null,
    };
};
/* Defaults so the screen renders before anyone has ever saved the policy. */
const emptyPolicy = () => ({
    required: false,
    enforce_after: null,
    active: false,
    version: 0,
    updated_at: null,
    updated_by: null,
    updated_by_name: null,
});
const policyFrom = (row) => {
    if (!row || typeof row !== "object")
        return emptyPolicy();
    const enforce_after = typeof row.enforce_after === "string" ? row.enforce_after : null;
    const required = Boolean(row.required);
    /* "Active" means the deadline has arrived, not merely that one was set. */
    const active = required && (!enforce_after || Date.parse(enforce_after) <= Date.now());
    return {
        required,
        enforce_after,
        active,
        version: Number(row.version || 0) || 0,
        updated_at: typeof row.updated_at === "string" ? row.updated_at : null,
        updated_by: typeof row.updated_by === "string" ? row.updated_by : null,
        updated_by_name: typeof row.updated_by_name === "string" ? row.updated_by_name : null,
    };
};
class VoicemailPinRolloutController extends BaseController_1.default {
    constructor() {
        super();
        /* Routers hand these to Express unbound; bind once, as SiteController does. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor")
                continue;
            const fn = this[name];
            if (typeof fn === "function")
                this[name] = fn.bind(this);
        }
    }
    minimumPinLength(auth) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const policy = yield CompanyPolicyService_2.default.readPolicy(auth);
            const min = policy.source === "none" ? null : (0, companySection_1.minPinLengthFrom)((_a = policy.settings) === null || _a === void 0 ? void 0 : _a.company_policies);
            return Number(min) > 0 ? Number(min) : voicemailPinRules_1.PIN_LENGTH_FLOOR;
        });
    }
    collect(auth) {
        return __awaiter(this, void 0, void 0, function* () {
            const minimum = yield this.minimumPinLength(auth);
            const stored = yield (0, companySection_1.readCompanySection)(auth.db_name, auth.company_uuid, SECTION, auth.uuid);
            const policy = policyFrom(stored);
            const [people, sites] = yield Promise.all([
                User_2.default.findAll({
                    where: { company_uuid: auth.company_uuid },
                    attributes: ["uuid", "first_name", "last_name", "email", "extension", "site_uuid", "settings"],
                }),
                Site_1.default.findAll({
                    where: { company_uuid: auth.company_uuid },
                    attributes: ["uuid", "name"],
                }),
            ]);
            const siteName = new Map();
            sites.forEach((s) => siteName.set(String(s.uuid), String(s.name || "")));
            const now = Date.now();
            const users = people.map((p) => {
                const settings = parseSettings(p.settings) || {};
                const pin = pinOf(settings);
                const status = !pin ? "missing" : pin.length < minimum ? "weak" : "configured";
                const reminders = remindersOf(settings);
                const cooledDown = !reminders.last_at || now - Date.parse(reminders.last_at) >= REMINDER_COOLDOWN_MS;
                const site_uuid = p.site_uuid ? String(p.site_uuid) : null;
                return {
                    user_uuid: String(p.uuid),
                    name: `${p.first_name || ""} ${p.last_name || ""}`.trim(),
                    email: String(p.email || ""),
                    extension: p.extension === null || p.extension === undefined ? "" : String(p.extension),
                    site_uuid,
                    site_name: (site_uuid && siteName.get(site_uuid)) || "No office",
                    status,
                    reminder_count: reminders.count,
                    last_reminded_at: reminders.last_at,
                    /* Nobody who already has a good PIN is chased, and nobody twice in a day. */
                    reminder_eligible: status !== "configured" && Boolean(p.email) && cooledDown,
                };
            });
            const tally = (rows) => ({
                total: rows.length,
                configured: rows.filter((u) => u.status === "configured").length,
                missing: rows.filter((u) => u.status === "missing").length,
                weak: rows.filter((u) => u.status === "weak").length,
            });
            const bySite = new Map();
            users.forEach((u) => {
                const key = u.site_uuid || "";
                if (!bySite.has(key))
                    bySite.set(key, []);
                bySite.get(key).push(u);
            });
            const base = tally(users);
            return {
                policy,
                summary: Object.assign(Object.assign({}, base), { reminder_eligible: users.filter((u) => u.reminder_eligible).length, 
                    /* Whole percent, and 0 rather than NaN for a company with nobody in it. */
                    adoption_percent: base.total ? Math.round((base.configured / base.total) * 100) : 0, minimum_pin_length: minimum }),
                sites: Array.from(bySite.entries())
                    .map(([key, rows]) => (Object.assign({ site_uuid: key || null, site_name: (key && siteName.get(key)) || "No office" }, tally(rows))))
                    .sort((a, b) => a.site_name.localeCompare(b.site_name)),
                users: users.sort((a, b) => a.name.localeCompare(b.name)),
            };
        });
    }
    adoption(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const auth = req.auth;
            return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, yield this.collect(auth), 200);
        });
    }
    remind(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const auth = req.auth;
            const requested = Array.isArray((_a = req.body) === null || _a === void 0 ? void 0 : _a.user_uuids)
                ? req.body.user_uuids.map((v) => String(v)).filter(Boolean)
                : [];
            const confirm = Boolean((_b = req.body) === null || _b === void 0 ? void 0 : _b.confirm);
            const report = yield this.collect(auth);
            const wanted = new Set(requested);
            const eligible = report.users.filter((u) => wanted.has(u.user_uuid) && u.reminder_eligible);
            const result = {
                preview: !confirm,
                requested: requested.length,
                eligible: eligible.length,
                skipped: requested.length - eligible.length,
                users: eligible.map((u) => ({ user_uuid: u.user_uuid, name: u.name, email: u.email })),
            };
            if (!confirm)
                return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, result, 200);
            const failed = [];
            let sent = 0;
            for (const person of eligible) {
                try {
                    yield (0, emailHelper_1.sendEmail)({
                        email: person.email,
                        subject: "Please set your voicemail PIN",
                        body: `Hello ${person.name || "there"},\n\n` +
                            `Your voicemail PIN is not set, or is shorter than the ${report.summary.minimum_pin_length} digits your company requires.\n` +
                            `Please open Settings > My account and choose a new PIN.\n`,
                    });
                    yield this.stampReminder(auth, person.user_uuid);
                    sent += 1;
                }
                catch (error) {
                    failed.push({ user_uuid: person.user_uuid, message: (error === null || error === void 0 ? void 0 : error.message) || "Send failed" });
                }
            }
            return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, Object.assign(Object.assign({}, result), { sent, failed }), 200);
        });
    }
    /* The counter lives beside the PIN, so no migration is needed for it. */
    stampReminder(auth, user_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const row = yield User_2.default.findOne({
                where: { uuid: user_uuid, company_uuid: auth.company_uuid },
                attributes: ["uuid", "settings"],
            });
            if (!row)
                return;
            const settings = parseSettings(row.settings) || {};
            const node = settings.voicemail_pin && typeof settings.voicemail_pin === "object" ? settings.voicemail_pin : {};
            const previous = remindersOf(settings);
            settings.voicemail_pin = Object.assign(Object.assign({}, node), { reminders: { count: previous.count + 1, last_at: new Date().toISOString() } });
            const asString = typeof row.settings === "string";
            yield User_2.default.update({ settings: asString ? JSON.stringify(settings) : settings }, { where: { uuid: user_uuid, company_uuid: auth.company_uuid } });
        });
    }
    save(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const auth = req.auth;
            const body = req.body || {};
            const enforce_after = typeof body.enforce_after === "string" && body.enforce_after.trim() ? body.enforce_after.trim() : null;
            if (enforce_after && Number.isNaN(Date.parse(enforce_after))) {
                return res.status(422).json({ success: false, message: "enforce_after is not a date." });
            }
            const settings = {
                required: Boolean(body.required),
                enforce_after,
                updated_at: new Date().toISOString(),
                updated_by: (auth === null || auth === void 0 ? void 0 : auth.uuid) || null,
                updated_by_name: `${(auth === null || auth === void 0 ? void 0 : auth.first_name) || ""} ${(auth === null || auth === void 0 ? void 0 : auth.last_name) || ""}`.trim() || null,
            };
            try {
                const response = yield TenantApiService_1.TenantApiService.callTenantApi(auth.db_name, `${BASE}/save`, "POST", { section: SECTION, settings, version: Number(body.version || 0) || 0 }, auth);
                const saved = ((_a = response === null || response === void 0 ? void 0 : response.data) === null || _a === void 0 ? void 0 : _a.data) || (response === null || response === void 0 ? void 0 : response.data) || {};
                const version = Number((saved === null || saved === void 0 ? void 0 : saved.version) || ((_b = saved === null || saved === void 0 ? void 0 : saved.row) === null || _b === void 0 ? void 0 : _b.version) || 0) || 0;
                return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, { policy: policyFrom(Object.assign(Object.assign({}, settings), { version })) }, 200);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    return res.status(error.statusCode).json({ message: error.message, service: error === null || error === void 0 ? void 0 : error.service });
                }
                return res.status(500).json({ message: "The voicemail PIN policy could not be saved." });
            }
        });
    }
    history(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const auth = req.auth;
            const limit = Number(((_a = req.body) === null || _a === void 0 ? void 0 : _a.limit) || 50) || 50;
            try {
                const response = yield TenantApiService_1.TenantApiService.callTenantApi(auth.db_name, `${BASE}/history`, "POST", { section: SECTION, limit }, auth);
                const payload = ((_b = response === null || response === void 0 ? void 0 : response.data) === null || _b === void 0 ? void 0 : _b.data) || (response === null || response === void 0 ? void 0 : response.data) || {};
                const rows = Array.isArray(payload === null || payload === void 0 ? void 0 : payload.rows) ? payload.rows : Array.isArray(payload) ? payload : [];
                return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS, { rows }, 200);
            }
            catch (error) {
                if (error instanceof TenantApiService_1.TenantApiError) {
                    return res.status(error.statusCode).json({ message: error.message, service: error === null || error === void 0 ? void 0 : error.service });
                }
                return res.status(500).json({ message: "The voicemail PIN history could not be read." });
            }
        });
    }
}
exports.default = VoicemailPinRolloutController;
