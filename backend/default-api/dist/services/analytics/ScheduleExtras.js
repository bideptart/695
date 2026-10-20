"use strict";
/*MCM_GATEWAY_ANALYTICS_V4 (20 Oct 2026) - scheduled reports: the person filter and the webhook
 * (CONTRACT-backend-gaps.md 3). Used by controllers/Tenant/TenantReportScheduleController.js
 * (saving) and services/scheduledReportCore.js + ScheduledReportService.js (the cron).
 *
 * PERSON FILTER  filters.user_uuids (array of people's uuids, at most 200) is accepted for the
 *   report types that are per person or per call (PERSON_TYPES). Every uuid must be a current
 *   person of the caller's company and inside the caller's reach (AiAccessScope; tenant-api lets
 *   only the account owner save a schedule today, whose reach is the company). An empty list is
 *   dropped. For an aggregate type (call volume, queue performance, call analytics) it is refused.
 *   The cron applies it: agent-day / agent-breaks take user_uuids themselves (campaign-api);
 *   agents gets the people's extensions (its own `extensions` filter); the call lists keep the
 *   rows a chosen person took part in (rowInvolves). user_uuids itself is never sent to a tenant
 *   report (inbound-calls' validator refuses keys it does not know).
 * WEBHOOK  webhook_url passes through to tenant-api (which stores it and checks https). Here:
 *   https only, no user:password@, at most 500 characters, and the host must not be this server or
 *   a private network (localhost, *.local, *.internal, a bare name, private / loopback / link-local
 *   / metadata addresses, or a name that resolves to one). "" or null clears it. A save that does
 *   not mention webhook_url keeps the stored one (the website's form does not show it; without
 *   this, every save from the website wiped a webhook). The cron checks the address again just
 *   before it posts (a name can be re-pointed after it was saved) and skips a refused one.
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
exports.tenantReportBody = exports.peopleOf = exports.rowInvolves = exports.checkScheduleExtras = exports.webhookAllowed = exports.privateAddress = exports.cleanWebhook = exports.cleanPersonFilter = exports.ScheduleInputError = exports.PERSON_TYPES = void 0;
const dns_1 = require("dns");
const net_1 = require("net");
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
const AiAccessScope_1 = require("../ai/AiAccessScope");
/** Report types whose rows are per person or per call. */
exports.PERSON_TYPES = ["call-history", "call-list", "inbound-calls", "local-call-list", "agents", "agent-day", "agent-breaks"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PEOPLE = 200;
class ScheduleInputError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}
exports.ScheduleInputError = ScheduleInputError;
/** filters.user_uuids as stored: a clean, de-duplicated list, or undefined to leave it out. Throws on nonsense. */
const cleanPersonFilter = (reportType, filters) => {
    const raw = filters && typeof filters === "object" ? filters.user_uuids : undefined;
    if (raw === undefined || raw === null)
        return undefined;
    if (!Array.isArray(raw))
        throw new ScheduleInputError("The person filter (filters.user_uuids) must be a list of people.");
    const list = Array.from(new Set(raw.map((v) => String(v !== null && v !== void 0 ? v : "").trim().toLowerCase())));
    if (list.some((v) => !UUID.test(v)))
        throw new ScheduleInputError("The person filter holds something that is not a person's id.");
    if (!list.length)
        return undefined;
    if (list.length > MAX_PEOPLE)
        throw new ScheduleInputError(`The person filter may name at most ${MAX_PEOPLE} people.`);
    if (!exports.PERSON_TYPES.includes(String(reportType || "")))
        throw new ScheduleInputError("This report is not per person, so it cannot be limited to people. Remove the person filter.");
    return list;
};
exports.cleanPersonFilter = cleanPersonFilter;
/* ------------------------------------------------------------------ webhook */
const V4_PRIVATE = [
    ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
    ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
    ["224.0.0.0", 4], ["240.0.0.0", 4],
];
const v4num = (ip) => ip.split(".").reduce((a, o) => a * 256 + Number(o), 0);
/** Is this literal address one a webhook must never reach (this server, a private network, metadata)? */
const privateAddress = (ip) => {
    const s = String(ip || "").trim().replace(/^\[|\]$/g, "").toLowerCase();
    if ((0, net_1.isIPv4)(s)) {
        const n = v4num(s);
        return V4_PRIVATE.some(([base, bits]) => Math.floor(n / Math.pow(2, 32 - bits)) === Math.floor(v4num(base) / Math.pow(2, 32 - bits)));
    }
    if ((0, net_1.isIPv6)(s)) {
        if (s === "::" || s === "::1")
            return true;
        const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
        if (mapped)
            return (0, exports.privateAddress)(mapped[1]);
        return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(s) || /^64:ff9b:/.test(s) || /^2001:db8:/.test(s);
    }
    return false;
};
exports.privateAddress = privateAddress;
/** The stored form of webhook_url: a checked https address, or null. Throws with a message the screen can show. */
const cleanWebhook = (value) => {
    if (value === undefined || value === null)
        return null;
    if (typeof value !== "string")
        throw new ScheduleInputError("The webhook must be an https:// address.");
    const raw = value.trim();
    if (!raw)
        return null;
    let url;
    try {
        url = new URL(raw);
    }
    catch (_e) {
        throw new ScheduleInputError("The webhook must be an https:// address.");
    }
    if (url.protocol !== "https:" || raw.length > 500 || /\s/.test(raw))
        throw new ScheduleInputError("The webhook must be an https:// address (at most 500 characters).");
    if (url.username || url.password)
        throw new ScheduleInputError("The webhook address must not carry a user name or password; put a token in the path or query instead.");
    const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
    if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan") || host.endsWith(".home.arpa")
        || (!(0, net_1.isIP)(host) && !host.includes(".")) || (0, exports.privateAddress)(host))
        throw new ScheduleInputError("The webhook must be a public https:// address, not this server or a private network.");
    return url.toString();
};
exports.cleanWebhook = cleanWebhook;
/** Format, then where the name points now. false for anything refused or unresolvable. */
const webhookAllowed = (value) => __awaiter(void 0, void 0, void 0, function* () {
    let clean;
    try {
        clean = (0, exports.cleanWebhook)(value);
    }
    catch (_e) {
        return false;
    }
    if (!clean)
        return false;
    const host = new URL(clean).hostname.replace(/^\[|\]$/g, "");
    if ((0, net_1.isIP)(host))
        return !(0, exports.privateAddress)(host);
    try {
        const found = yield dns_1.promises.lookup(host, { all: true, verbatim: true });
        return found.length > 0 && found.every((a) => !(0, exports.privateAddress)(a.address));
    }
    catch (_e) {
        return false;
    }
});
exports.webhookAllowed = webhookAllowed;
/* ------------------------------------------------------------- the save */
const storedSchedule = (req, uuid) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    const { TenantApiService } = require("../TenantApiService");
    const current = yield TenantApiService.callTenantApi(req.auth.db_name, "report/schedules/get", "POST", { uuid }, req.auth);
    return ((_b = (_a = current === null || current === void 0 ? void 0 : current.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) || null;
});
/**
 * After prepare(): settles webhook_url and filters.user_uuids on the body that goes to tenant-api.
 * Returns null when the body is good, else { status, message }.
 */
const checkScheduleExtras = (req, body) => __awaiter(void 0, void 0, void 0, function* () {
    const sent = req.body || {};
    try {
        /* webhook */
        if (Object.prototype.hasOwnProperty.call(sent, "webhook_url")) {
            body.webhook_url = (0, exports.cleanWebhook)(sent.webhook_url);
            if (body.webhook_url && !(yield (0, exports.webhookAllowed)(body.webhook_url)))
                throw new ScheduleInputError("The webhook address does not resolve to a public address.");
        }
        else if (body.uuid) {
            const row = yield storedSchedule(req, body.uuid).catch(() => null);
            body.webhook_url = row && row.webhook_url ? row.webhook_url : null;
        }
        else {
            body.webhook_url = null;
        }
        /* person filter */
        const filters = body.filters && typeof body.filters === "object" && !Array.isArray(body.filters) ? Object.assign({}, body.filters) : {};
        const people = (0, exports.cleanPersonFilter)(body.report_type, filters);
        if (people === undefined) {
            delete filters.user_uuids;
        }
        else {
            const auth = req.auth || {};
            const found = yield database_1.sequelize.query("SELECT uuid FROM users WHERE company_uuid = :c AND uuid IN (:u) AND deleted_at IS NULL", { replacements: { c: auth.company_uuid, u: people }, type: sequelize_1.QueryTypes.SELECT });
            const known = new Set(found.map((r) => String(r.uuid).toLowerCase()));
            if (people.some((u) => !known.has(u)))
                throw new ScheduleInputError("Somebody in the person filter is not a current person of this company.");
            const scope = yield (0, AiAccessScope_1.resolveAiScope)(auth);
            if (scope.level !== "company") {
                const reach = new Set((scope.user_uuids || []).map((u) => String(u).toLowerCase()));
                if (people.some((u) => !reach.has(u)))
                    throw new ScheduleInputError("The person filter names somebody outside the people you can report on.", 403);
            }
            filters.user_uuids = people;
        }
        body.filters = filters;
        return null;
    }
    catch (error) {
        if (error instanceof ScheduleInputError)
            return { status: error.status, message: error.message };
        throw error;
    }
});
exports.checkScheduleExtras = checkScheduleExtras;
/* ------------------------------------------------------------- the cron */
/**
 * The body a scheduled tenant report is asked with (MCM_GATEWAY_ANALYTICS_V4). Before v4 the cron sent
 * the stored filters + from_date / to_date to every tenant report, as a caller with no X-User-uuid:
 * tenant-api answered 400 "Tenant and User headers are required" to every one of them (no tenant
 * schedule had ever run), and none of the reports reads from_date / to_date. Now each report gets
 * the period the way it reads one - filter_date { from, to } (the days the e-mail names) and the
 * schedule's timezone - and the strictly checked ones (inbound-calls, agents, call-volume,
 * call-queue) only the keys their validators accept. user_uuids is never sent (runOne applies it).
 */
const tenantReportBody = (reportType, filters, period, timezone) => {
    const f = Object.assign({}, filters && typeof filters === "object" ? filters : {});
    delete f.user_uuids;
    const tz = String(f.timezone || timezone || "UTC");
    const days = { from: String(period.from).slice(0, 10), to: String(period.to).slice(0, 10) };
    const filter = Array.isArray(f.filter) ? f.filter : [];
    switch (String(reportType || "")) {
        case "inbound-calls": return { page: 1, limit: 10000, filter, filter_date: days, timezone: tz };
        case "agents": return { page: 1, limit: 10000, filter, filter_date: days, timezone: tz }; /* + extensions, in runOne */
        case "call-volume": return { timezone: tz };
        case "call-queue": return Object.assign({ page: 1, limit: 10000, filter, filter_date: days, timezone: tz }, f.queue_uuid ? { queue_uuid: String(f.queue_uuid) } : {});
        default: return Object.assign(Object.assign({}, f), { filter, filter_date: f.filter_date && typeof f.filter_date === "object" ? f.filter_date : days, timezone: tz,
            from_date: period.from, to_date: period.to, page: 1, limit: 10000 });
    }
};
exports.tenantReportBody = tenantReportBody;

const PERSON_FIELDS = ["extension", "destination_number", "forward_value", "caller_id_number", "vm_target_extension", "agent_extension"];
const UUID_FIELDS = ["user_uuid", "agent_uuid", "userUuid"];
/** Did one of these people take part in this row (a call list row)? */
const rowInvolves = (row, extensions, uuids) => {
    if (!row || typeof row !== "object")
        return false;
    const exts = new Set((extensions || []).map(String));
    const ids = new Set((uuids || []).map((u) => String(u).toLowerCase()));
    if (PERSON_FIELDS.some((f) => row[f] !== undefined && row[f] !== null && exts.has(String(row[f]).trim())))
        return true;
    if (UUID_FIELDS.some((f) => row[f] && ids.has(String(row[f]).toLowerCase())))
        return true;
    const members = String(row.members || "").split(",").map((m) => m.trim()).filter(Boolean);
    return members.some((m) => exts.has(m));
};
exports.rowInvolves = rowInvolves;
/** The people of a company by uuid (null = every current person with an extension): [{ uuid, extension }] (the cron's dependency). */
const peopleOf = (companyUuid, uuids) => __awaiter(void 0, void 0, void 0, function* () {
    if (uuids === null) /* everybody current (the agents report needs a list of extensions) */
        return database_1.sequelize.query("SELECT uuid, extension FROM users WHERE company_uuid = :c AND deleted_at IS NULL AND extension IS NOT NULL AND extension <> ''", { replacements: { c: companyUuid }, type: sequelize_1.QueryTypes.SELECT });
    if (!uuids || !uuids.length)
        return [];
    return database_1.sequelize.query("SELECT uuid, extension FROM users WHERE company_uuid = :c AND uuid IN (:u)", { replacements: { c: companyUuid, u: uuids }, type: sequelize_1.QueryTypes.SELECT });
});
exports.peopleOf = peopleOf;
