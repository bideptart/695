"use strict";
/*MCM_GATEWAY_ANALYTICS_V1 (17 Oct 2026)
 *
 * The gateway half of the Analytics wiring. New file, added by
 * server/analytics-kits/apply-gateway-analytics.sh; nothing else in the
 * gateway calls it except the route lines that kit adds.
 *
 *   POST /api/tenant/report/call-queue/series
 *       Service level per hour or day, per queue and summed. tenant-api does
 *       the counting (helpers/queueSeries.js) and needs to be told which queues
 *       and each queue's own targets; the browser sends neither when it wants
 *       "every queue". So, here:
 *         - the queues the caller may see: an administrator (ADMIN, MANAGER,
 *           SUB-ADMIN) every queue of the company - the same list
 *           /report/call-queue/list shows them; anybody else only the queues
 *           they are a member or the manager of. A role that cannot be
 *           resolved gets the member list (fail closed);
 *         - queue_uuids from the browser are kept only where they are in that
 *           list; none sent means all of it;
 *         - service_levels / service_level_percents / short_abandons from each
 *           queue's own settings (settings.after_call.service_level), the same
 *           way callQueueList builds the first and last of them;
 *         - each queue in the answer gets its queue_name.
 *       A caller with no queue to see gets an empty series, not tenant-api's 422.
 *
 *   POST /api/tenant/report/calls/{summary,repeat-callers,dids,quality,cost,users}
 *       Forwarded to tenant-api as every other /report/* route is: the
 *       caller's identity in the X-User-* headers (tenant-api scopes the
 *       answer by them - helpers/reportScope.js), the body as sent plus the
 *       caller's call-log permission (as the call list sends it), the answer
 *       as given. X-User-role carries the RESOLVED system role, not the
 *       free-text users.role (see reportAuth).
 *
 *   POST /api/tenant/report/calls/list     (MCM_GATEWAY_ANALYTICS_V2, 19 Oct 2026)
 *       The paged call list (tenant-api report/calls/list, MCM_TENANT_REPORTS_V2),
 *       forwarded exactly like the reports above: same identity headers, the
 *       browser's `permission` dropped and the server's put in, answer as given.
 *
 *   resolvedRoleForTenant (MCM_GATEWAY_ANALYTICS_V2, 19 Oct 2026)
 *       Route middleware for the gateway's older call-log / report / history
 *       routes (routers/tenantRoute.js, routers/TenantRouter/tenantReportSchedules.js).
 *       They forwarded req.auth as is, so X-User-role was the free-text
 *       users.role - for a custom role, the custom role's NAME: one named
 *       "ADMIN" read as the owner (company reach), and one named anything else
 *       read as own calls. It puts the RESOLVED system role on req.auth.role,
 *       exactly as reportAuth does for calls/* (unresolved -> AGENT). Placed
 *       after AuthMiddleware (and any permission guard), right before the
 *       handler; those handlers read no role themselves. Guest / AI-bot tokens
 *       (signed claims, no user row) are left as they are.
 *
 *   MCM_GATEWAY_ANALYTICS_V4 (20 Oct 2026, CONTRACT-backend-gaps.md 1-6)
 *       POST /api/tenant/report/calls/rings          forwarded like calls/* (tenant-api v4)
 *       POST /api/tenant/coaching/notes/{list,create,update,delete}
 *                                                    forwarded to tenant-api coaching/notes/* with the
 *                                                    resolved system role (tenant-api decides who may)
 *       POST /api/tenant/report/sms/by-person        answered here (services/analytics/SmsByPerson.js)
 *       POST /api/campaign/call-script/answers-report
 *                                                    campaign-api call-script/answers, with the RESOLVED
 *                                                    system role in X-User-role (campaign-api reads its
 *                                                    reach from that header; the older /call-script/answers
 *                                                    route sends the free-text users.role)
 *       Scheduled reports: filters.user_uuids and webhook_url (services/analytics/ScheduleExtras.js).
 *
 *   GET /api/analytics/capabilities
 *       Which optional reports this server has, as { key: boolean }. The
 *       gateway's own (queue-series, once the database can convert time
 *       zones - see tzReady) are true; the rest are whatever tenant-api,
 *       campaign-api and captain-api say about themselves, each asked with a
 *       short timeout. A service that does not answer, answers 404, or answers
 *       nonsense simply contributes nothing - this call never fails because of
 *       one of them. Cached 60 s per company.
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
exports.tzState = exports.tzReady = exports.capabilityCache = exports.mergeCapabilities = exports.readCapabilityReply = exports.buildSeriesRequest = exports.queueTargetMaps = exports.readServiceLevel = exports.CAPABILITY_KEYS = exports.GATEWAY_CAPABILITIES = exports.CALL_REPORTS = void 0;
const axios_1 = __importDefault(require("axios"));
const Company_1 = __importDefault(require("../../models/Company"));
const QueueModel_1 = __importDefault(require("../../models/QueueModel"));
const TenantApiService_1 = require("../../services/TenantApiService");
const RoleResolverService_1 = __importDefault(require("../../services/RoleResolverService"));
const roleGuard_1 = require("../../helpers/roleGuard");
const QueueMembershipService_1 = require("../../services/QueueMembershipService");
const database_1 = require("../../config/database");
const User_1 = __importDefault(require("../../models/User"));
const Role_1 = __importDefault(require("../../models/Role"));
const CustomRole_1 = __importDefault(require("../../models/CustomRole"));
const sequelize_1 = require("sequelize");
const SmsByPerson_1 = require("../../services/analytics/SmsByPerson"); /*MCM_GATEWAY_ANALYTICS_V4*/
const CampaignApiService_1 = require("../../services/CampaignApiService"); /*MCM_GATEWAY_ANALYTICS_V4*/
/** The new tenant-api call reports: gateway path segment -> tenant-api endpoint. */
exports.CALL_REPORTS = {
    "summary": "report/calls/summary",
    "repeat-callers": "report/calls/repeat-callers",
    "dids": "report/calls/dids",
    "quality": "report/calls/quality",
    "cost": "report/calls/cost",
    "users": "report/calls/users",
    "list": "report/calls/list", /*MCM_GATEWAY_ANALYTICS_V2*/
    "rings": "report/calls/rings", /*MCM_GATEWAY_ANALYTICS_V4*/
};
/*MCM_GATEWAY_ANALYTICS_V4 coaching notes: gateway path segment -> tenant-api endpoint. */
exports.COACHING_NOTES = { list: "coaching/notes/list", create: "coaching/notes/create", update: "coaching/notes/update", delete: "coaching/notes/delete" };
/** What the gateway itself provides. queue-series also needs the database time zone tables (tzReady). */
exports.GATEWAY_CAPABILITIES = { "queue-series": true,
    /*MCM_GATEWAY_ANALYTICS_V4 answered by the gateway itself */
    "sms-by-person": true, "report-schedules-person": true, "report-schedules-webhook": true };
/** Every key the portal asks about (src/pages/analytics/capabilities.ts). All
    start false, so the answer always has the full set. */
exports.CAPABILITY_KEYS = [
    "queue-series", "calls-summary", "calls-dids", "calls-repeat", "calls-quality", "calls-cost", "calls-users",
    "calls-list", /*MCM_GATEWAY_ANALYTICS_V2*/
    "meetings-report", "inbox-report",
    "captain-reports", "captain-knowledge", "captain-tools", "captain-guardrails", "captain-copilot",
    "ivr-report", "script-answers-report", "analytics-targets",
    "calls-rings", "coaching-notes", "calls-quality-targets", "sms-by-person", "report-schedules-person", "report-schedules-webhook", /*MCM_GATEWAY_ANALYTICS_V4*/
];
const CAPABILITY_TIMEOUT_MS = (() => {
    const n = Number(process.env.ANALYTICS_CAPABILITY_TIMEOUT_MS || 1500);
    return Number.isFinite(n) && n > 0 ? Math.min(n, 5000) : 1500;
})();
const CAPABILITY_CACHE_MS = 60 * 1000;
const MAX_QUEUES = 500;
/* ------------------------------------------------------------------ pure */
const clampInt = (value, min, max) => {
    const n = Number(value);
    if (!Number.isFinite(n))
        return null;
    return Math.max(min, Math.min(max, Math.round(n)));
};
/** settings.after_call.service_level of one queue row; {} when unreadable. */
const readServiceLevel = (row) => {
    var _a;
    let settings = (row === null || row === void 0 ? void 0 : row.settings) || {};
    if (typeof settings === "string") {
        try {
            settings = JSON.parse(settings || "{}");
        }
        catch (e) {
            settings = {};
        }
    }
    const level = (_a = settings === null || settings === void 0 ? void 0 : settings.after_call) === null || _a === void 0 ? void 0 : _a.service_level;
    return level && typeof level === "object" ? level : {};
};
exports.readServiceLevel = readServiceLevel;
/**
 * The three maps tenant-api's queueSeries reads, from the queue rows. Same
 * rules as TenantController.callQueueList: the floor applies whether or not a
 * target is on; seconds (and, here, percent) only when the target is on.
 * A queue absent from a map keeps the platform default for that figure.
 */
const queueTargetMaps = (rows) => {
    const service_levels = {};
    const service_level_percents = {};
    const short_abandons = {};
    (rows || []).forEach((row) => {
        const key = String((row === null || row === void 0 ? void 0 : row._id) || (row === null || row === void 0 ? void 0 : row.uuid) || "");
        if (!key)
            return;
        const level = (0, exports.readServiceLevel)(row);
        const floorRaw = Number(level.short_abandon_seconds);
        if (level.short_abandon_seconds !== undefined && level.short_abandon_seconds !== null && level.short_abandon_seconds !== "" && Number.isFinite(floorRaw) && floorRaw >= 0) {
            short_abandons[key] = clampInt(floorRaw, 0, 60);
        }
        if (level.enabled) {
            const seconds = Number(level.seconds);
            if (Number.isFinite(seconds) && seconds > 0)
                service_levels[key] = clampInt(seconds, 1, 600);
            const percent = Number(level.percent);
            if (Number.isFinite(percent) && percent > 0)
                service_level_percents[key] = clampInt(percent, 1, 100);
        }
    });
    return { service_levels, service_level_percents, short_abandons };
};
exports.queueTargetMaps = queueTargetMaps;
/**
 * The body for tenant-api, from the browser's body and the queues the caller
 * may see. Returns { body, names, queueUuids }; queueUuids empty means there is
 * nothing to ask for.
 */
const buildSeriesRequest = (browserBody, allowedRows) => {
    const body = Object.assign({}, browserBody || {});
    const allowed = new Map();
    (allowedRows || []).forEach((row) => {
        const key = String((row === null || row === void 0 ? void 0 : row._id) || (row === null || row === void 0 ? void 0 : row.uuid) || "");
        if (key)
            allowed.set(key, row);
    });
    const asked = Array.isArray(body.queue_uuids)
        ? Array.from(new Set(body.queue_uuids.map((v) => String(v !== null && v !== void 0 ? v : "").trim()).filter(Boolean)))
        : [];
    /* Asked for named queues: only those the caller may see. Asked for none:
       everything they may see. A name they may not see is dropped, never
       passed through. */
    const keys = asked.length ? asked.filter((k) => allowed.has(k)) : Array.from(allowed.keys());
    const rows = keys.map((k) => allowed.get(k));
    const maps = (0, exports.queueTargetMaps)(rows);
    const names = {};
    rows.forEach((row) => {
        const key = String((row === null || row === void 0 ? void 0 : row._id) || (row === null || row === void 0 ? void 0 : row.uuid) || "");
        names[key] = String((row === null || row === void 0 ? void 0 : row.name) || "").trim() || null;
    });
    /* The maps come from the queue's own settings, never from the browser. */
    delete body.service_levels;
    delete body.service_level_percents;
    delete body.short_abandons;
    return {
        body: Object.assign(Object.assign(Object.assign({}, body), { queue_uuids: keys }), maps),
        names,
        queueUuids: keys,
    };
};
exports.buildSeriesRequest = buildSeriesRequest;
/** One upstream capability reply -> { key: true } for the keys it claims. */
const readCapabilityReply = (body) => {
    var _a, _b, _c, _d;
    const out = {};
    const candidates = [
        (_b = (_a = body === null || body === void 0 ? void 0 : body.data) === null || _a === void 0 ? void 0 : _a.result) !== null && _b !== void 0 ? _b : null,
        (_c = body === null || body === void 0 ? void 0 : body.result) !== null && _c !== void 0 ? _c : null,
        (_d = body === null || body === void 0 ? void 0 : body.data) !== null && _d !== void 0 ? _d : null,
        body !== null && body !== void 0 ? body : null,
    ];
    const source = candidates.find((c) => c && typeof c === "object" && !Array.isArray(c) && Object.values(c).some((v) => typeof v === "boolean"));
    if (!source)
        return out;
    Object.entries(source).forEach(([key, value]) => {
        if (value === true && /^[a-z0-9][a-z0-9-]{0,63}$/.test(key))
            out[key] = true;
    });
    return out;
};
exports.readCapabilityReply = readCapabilityReply;
/** Every known key false, then any upstream or the gateway may switch one on. */
const mergeCapabilities = (...sources) => {
    const result = {};
    exports.CAPABILITY_KEYS.forEach((k) => { result[k] = false; });
    sources.forEach((src) => {
        Object.entries(src || {}).forEach(([k, v]) => {
            if (v === true)
                result[k] = true;
        });
    });
    return result;
};
exports.mergeCapabilities = mergeCapabilities;
/* --------------------------------------------------------------- helpers */
exports.capabilityCache = new Map();
const tenantDbName = (auth) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const company = yield Company_1.default.findOne({ where: { uuid: auth === null || auth === void 0 ? void 0 : auth.company_uuid }, attributes: ["db_name"] });
    return String((_a = company === null || company === void 0 ? void 0 : company.db_name) !== null && _a !== void 0 ? _a : "");
});
const sendTenantError = (response, error) => {
    if (error instanceof TenantApiService_1.TenantApiError) {
        return response.status(error.statusCode || 500).json({
            message: error.message,
            service: error === null || error === void 0 ? void 0 : error.service,
        });
    }
    return response.status(500).json({ message: "Something went wrong" });
};
/**
 * The identity the call reports are scoped by. tenant-api reads the reach from
 * X-User-role, and the session's `role` is the free-text users.role column - for
 * a custom role that is the custom role's NAME, which can read "ADMIN". The
 * resolved system role is sent instead (RoleResolverService, the same reading
 * every gateway permission check uses); one that cannot be resolved is sent as
 * AGENT, i.e. own calls only. Fails closed.
 */
const reportAuth = (auth) => __awaiter(void 0, void 0, void 0, function* () {
    let systemRole = null;
    try {
        systemRole = (yield RoleResolverService_1.default.resolveCaller(auth)).systemRole;
    }
    catch (e) {
        systemRole = null;
    }
    return Object.assign(Object.assign({}, auth), { role: systemRole || "AGENT" });
});
/*MCM_GATEWAY_ANALYTICS_V2 see the header (resolvedRoleForTenant). */
const resolvedRoleForTenant = (req, _res, next) => {
    const auth = req.auth;
    if (!auth || typeof auth !== "object" || ["guest", "aiBot"].includes(auth.type))
        return next();
    reportAuth(auth).then((resolved) => { req.auth = resolved; next(); }, () => { req.auth = Object.assign(Object.assign({}, auth), { role: "AGENT" }); next(); });
};
exports.resolvedRoleForTenant = resolvedRoleForTenant;
/** The call-log permission, read exactly as TenantController.callList reads it. */
const callLogPermission = (auth) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const row = yield User_1.default.findOne({
            where: { uuid: auth === null || auth === void 0 ? void 0 : auth.uuid },
            attributes: ["role_uuid"],
            include: [
                { model: Role_1.default, as: "role_data", required: false, attributes: ["permission"] },
                { model: CustomRole_1.default, as: "custom_role_data", required: false, attributes: ["permission"] },
            ],
            raw: true,
        });
        if (!row)
            return undefined;
        return (_a = row["custom_role_data.permission"]) !== null && _a !== void 0 ? _a : row["role_data.permission"];
    }
    catch (e) {
        return undefined;
    }
});
/** The queues (type QUEUE) the caller may see. */
const allowedQueuesFor = (auth) => __awaiter(void 0, void 0, void 0, function* () {
    let systemRole = null;
    try {
        systemRole = (yield RoleResolverService_1.default.resolveCaller(auth)).systemRole;
    }
    catch (e) {
        systemRole = null;
    }
    const where = { company_uuid: auth === null || auth === void 0 ? void 0 : auth.company_uuid, type: "QUEUE" };
    if (!(0, roleGuard_1.isAdminRole)(systemRole)) {
        const me = String((auth === null || auth === void 0 ? void 0 : auth.uuid) || "");
        if (!me)
            return { rows: [], systemRole };
        where.$or = [{ "members.user_uuid": me }, { "manager.user_uuid": me }];
    }
    const rows = yield QueueModel_1.default.find(where)
        .select("_id name extension settings")
        .sort({ name: 1 })
        .limit(MAX_QUEUES)
        .lean();
    return { rows: rows || [], systemRole };
});
const emptySeries = (body) => {
    var _a, _b;
    return ({
        success: true,
        data: {
            message: "Success.",
            result: {
                granularity: String((body === null || body === void 0 ? void 0 : body.granularity) || "hour").toLowerCase(),
                timezone: String((body === null || body === void 0 ? void 0 : body.timezone) || ""),
                from: String(((_a = body === null || body === void 0 ? void 0 : body.filter_date) === null || _a === void 0 ? void 0 : _a.from) || "").slice(0, 10),
                to: String(((_b = body === null || body === void 0 ? void 0 : body.filter_date) === null || _b === void 0 ? void 0 : _b.to) || "").slice(0, 10),
                buckets: [],
                queues: [],
                totals: null,
            },
        },
    });
};
const probe = (name, url, headers) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const reply = yield axios_1.default.get(url, { headers, timeout: CAPABILITY_TIMEOUT_MS, validateStatus: () => true, maxContentLength: 64 * 1024 });
        if (reply.status !== 200)
            return { name, state: `http_${reply.status}`, caps: {} };
        return { name, state: "ok", caps: (0, exports.readCapabilityReply)(reply.data) };
    }
    catch (error) {
        return { name, state: (error === null || error === void 0 ? void 0 : error.code) === "ECONNABORTED" ? "timeout" : "unreachable", caps: {} };
    }
});
/*MCM_GATEWAY_ANALYTICS_V4 the script answers report is there when campaign-api serves
  call-script/answers (MCM_SCRIPT_ANSWERS_REPORT_V1): without its headers it answers 401, not 404. */
const probeScriptAnswers = () => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const reply = yield axios_1.default.post(`http://localhost:${process.env.CAMPAIGN_PORT}/api/v1/campaign/call-script/answers`, {}, { timeout: CAPABILITY_TIMEOUT_MS, validateStatus: () => true, maxContentLength: 16 * 1024 });
        const there = reply.status !== 404 && reply.status < 500;
        return { name: "script-answers", state: there ? "ok" : `http_${reply.status}`, caps: there ? { "script-answers-report": true } : {} };
    }
    catch (error) {
        return { name: "script-answers", state: (error === null || error === void 0 ? void 0 : error.code) === "ECONNABORTED" ? "timeout" : "unreachable", caps: {} };
    }
});
exports.probeScriptAnswers = probeScriptAnswers;
/**
 * Can the database turn UTC into a named zone? tenant-api buckets the series
 * with CONVERT_TZ(start_stamp, '+00:00', <IANA zone>), which is NULL on a MySQL
 * server whose time zone tables were never loaded - every call then falls out
 * of every bucket and the series reads as a day of zero calls. Until the tables
 * are there the route answers 503, so the screens keep their call-log fallback
 * instead of showing zeros, and queue-series is reported false. Asked once a
 * minute while missing, every ten minutes once present.
 */
const tzState = { ok: null, at: 0 };
const tzReady = () => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const ttl = tzState.ok ? 10 * 60 * 1000 : 60 * 1000;
    if (tzState.ok !== null && Date.now() - tzState.at < ttl)
        return tzState.ok;
    let ok = false;
    try {
        const rows = yield database_1.sequelize.query("SELECT CONVERT_TZ('2026-01-01 12:00:00', '+00:00', 'Europe/London') AS v", { type: sequelize_1.QueryTypes.SELECT });
        ok = ((_a = rows === null || rows === void 0 ? void 0 : rows[0]) === null || _a === void 0 ? void 0 : _a.v) !== null && (rows === null || rows === void 0 ? void 0 : rows[0]) !== undefined;
    }
    catch (e) {
        ok = false;
    }
    tzState.ok = ok;
    tzState.at = Date.now();
    return ok;
});
exports.tzReady = tzReady;
exports.tzState = tzState;
/* ------------------------------------------------------------- handlers */
class AnalyticsGatewayController {
    constructor() {
        this.callQueueSeries = (req, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const auth = req.auth || {};
            if (!(yield (0, exports.tzReady)())) {
                return response.status(503).json({
                    message: "Queue service level by interval is not available yet: the database has no time zone tables.",
                    service: "TENANT",
                });
            }
            const db_name = yield tenantDbName(auth);
            const { rows } = yield allowedQueuesFor(auth);
            const plan = (0, exports.buildSeriesRequest)(req.body, rows);
            if (!plan.queueUuids.length) {
                return response.status(200).json(emptySeries(req.body));
            }
            try {
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "report/call-queue/series", "POST", plan.body, yield reportAuth(auth) /*MCM_GATEWAY_ANALYTICS_V2*/);
                const data = tenantApiResponse.data;
                const queues = (_b = (_a = data === null || data === void 0 ? void 0 : data.data) === null || _a === void 0 ? void 0 : _a.result) === null || _b === void 0 ? void 0 : _b.queues;
                if (Array.isArray(queues)) {
                    queues.forEach((q) => {
                        var _a;
                        if (q && typeof q === "object")
                            q.queue_name = (_a = plan.names[String(q.queue_uuid || "")]) !== null && _a !== void 0 ? _a : null;
                    });
                }
                return response.status(200).json(data);
            }
            catch (error) {
                return sendTenantError(response, error);
            }
        });
        /** One handler per tenant-api call report; forwarded exactly as sent. */
        this.callReport = (name) => (req, response) => __awaiter(this, void 0, void 0, function* () {
            const endpoint = exports.CALL_REPORTS[name];
            const auth = req.auth || {};
            const db_name = yield tenantDbName(auth);
            const body = Object.assign({}, req.body || {});
            /* The permission is the server's to state, never the browser's. */
            delete body.permission;
            const permission = yield callLogPermission(auth);
            if (permission !== undefined && permission !== null)
                body.permission = permission;
            try {
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, endpoint, "POST", body, yield reportAuth(auth));
                return response.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                return sendTenantError(response, error);
            }
        });
        /*MCM_GATEWAY_ANALYTICS_V4 coaching notes, forwarded with the resolved system role. */
        this.coachingNote = (name) => (req, response) => __awaiter(this, void 0, void 0, function* () {
            const auth = req.auth || {};
            const db_name = yield tenantDbName(auth);
            const body = Object.assign({}, req.body || {});
            delete body.permission;
            try {
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, exports.COACHING_NOTES[name], "POST", body, yield reportAuth(auth));
                return response.status(200).json(tenantApiResponse.data);
            }
            catch (error) {
                return sendTenantError(response, error);
            }
        });
        /*MCM_GATEWAY_ANALYTICS_V4 texts per person (services/analytics/SmsByPerson.js). */
        this.smsByPerson = (req, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const result = yield (0, SmsByPerson_1.smsByPerson)(req.auth || {}, req.body || {});
                return response.status(200).json({ success: true, data: { message: "Success.", result } });
            }
            catch (error) {
                if (error instanceof SmsByPerson_1.SmsInputError)
                    return response.status(422).json({ success: false, error: { message: error.message } });
                console.error("[SMS_BY_PERSON] failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
                return response.status(500).json({ success: false, error: { message: "The text message report could not be built." } });
            }
        });
        /*MCM_GATEWAY_ANALYTICS_V4 the script answers report, with the resolved system role. */
        this.scriptAnswersReport = (req, response) => __awaiter(this, void 0, void 0, function* () {
            const auth = req.auth || {};
            const body = Object.assign({}, req.body || {});
            delete body.userDetail; /* campaign-api's own field, never the browser's */
            try {
                const resolved = yield reportAuth(auth);
                const db_name = String(auth.db_name || "") || (yield tenantDbName(auth));
                const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("call-script/answers", "POST", body, Object.assign(Object.assign({}, resolved), { db_name }));
                return response.status(200).json(apiResponse.data);
            }
            catch (error) {
                const isApiError = error instanceof CampaignApiService_1.CampaignApiError;
                return response.status(isApiError ? error.statusCode || 500 : 500).json({ success: false, error: { message: isApiError ? error.message : "The script answers report could not be read.", service: isApiError ? error.service : undefined } });
            }
        });
        this.capabilities = (req, response) => __awaiter(this, void 0, void 0, function* () {
            const auth = req.auth || {};
            const cacheKey = String(auth.company_uuid || "");
            const cached = exports.capabilityCache.get(cacheKey);
            if (cached && cached.expires > Date.now()) {
                return response.status(200).json(cached.body);
            }
            let body;
            try {
                const db_name = String(auth.db_name || "") || (yield tenantDbName(auth));
                const tenantHeaders = {
                    "X-DB-Name": db_name,
                    "X-User-uuid": auth.uuid,
                    "X-User-company_uuid": auth.company_uuid,
                    "X-User-extension": auth.extension,
                    "X-User-role": auth.role,
                };
                const campaignHeaders = (0, QueueMembershipService_1.campaignHeaders)(Object.assign(Object.assign({}, auth), { db_name }));
                const captainBase = String(process.env.CAPTAIN_695_INTERNAL_URL || "http://127.0.0.1:4502").replace(/\/+$/, "");
                const probes = [
                    probe("tenant", `http://localhost:${process.env.TENANT_PORT}/api/v1/${process.env.ANALYTICS_TENANT_CAPABILITY_PATH || "report/capabilities"}`, tenantHeaders),
                    probe("campaign", `http://localhost:${process.env.CAMPAIGN_PORT}/api/v1/${process.env.ANALYTICS_CAMPAIGN_CAPABILITY_PATH || "campaign/queue/analytics-capabilities"}`, campaignHeaders),
                ];
                probes.push((0, exports.probeScriptAnswers)()); /*MCM_GATEWAY_ANALYTICS_V4*/
                if (auth.token) {
                    probes.push(probe("captain", `${captainBase}/api/captain/reports/capabilities`, { Authorization: `Bearer ${auth.token}` }));
                }
                const answers = yield Promise.all(probes);
                const own = Object.assign(Object.assign({}, exports.GATEWAY_CAPABILITIES), { "queue-series": yield (0, exports.tzReady)() });
                const sources = {};
                answers.forEach((a) => { sources[a.name] = a.state; });
                body = {
                    success: true,
                    data: {
                        message: "Success.",
                        result: (0, exports.mergeCapabilities)(own, ...answers.map((a) => a.caps)),
                        sources,
                    },
                };
            }
            catch (error) {
                /* Never fail: the gateway's own capabilities still stand. */
                body = { success: true, data: { message: "Success.", result: (0, exports.mergeCapabilities)({}), sources: { error: "probe_failed" } } };
            }
            exports.capabilityCache.set(cacheKey, { expires: Date.now() + CAPABILITY_CACHE_MS, body });
            if (exports.capabilityCache.size > 5000) {
                const now = Date.now();
                exports.capabilityCache.forEach((v, k) => { if (v.expires <= now)
                    exports.capabilityCache.delete(k); });
            }
            return response.status(200).json(body);
        });
    }
}
exports.default = AnalyticsGatewayController;
