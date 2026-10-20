"use strict";
/* Proxies for the scheduled report endpoints in tenant-api.
 *
 * Same shape as TenantCompanySettingsController: the caller's auth record supplies
 * the tenant database name and the identity headers, and the tenant service's reply
 * is handed straight back. Reached by the browser as
 * `/api/tenant/report/schedules/{list|get|create|update|toggle|delete|run-now}`.
 *
 * TWO THINGS THIS ADDS ON THE WAY THROUGH, AND WHY THEY ARE HERE
 *
 *   The report type is checked against REPORT_ENDPOINTS. That map is the cron's,
 *   and the cron is what has to be able to run the schedule - so a type this
 *   service cannot send is refused at the point somebody saves it, rather than
 *   silently failing at seven o'clock a week later.
 *
 *   `next_run_at` is computed here, by the same computeNextRun the cron uses.
 *   tenant-api stores it and never works it out, so there is exactly one piece of
 *   scheduling arithmetic in the platform.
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
const BaseController_1 = __importDefault(require("../BaseController"));
const TenantApiService_1 = require("../../services/TenantApiService");
const WorkdayPermissionGuard_1 = require("../../middlewares/WorkdayPermissionGuard");
const ScheduledReportService_1 = require("../../services/ScheduledReportService");
/*MCM_GATEWAY_ANALYTICS_V4*/ const ScheduleExtras_1 = require("../../services/analytics/ScheduleExtras");
const BASE = "report/schedules";
/* THE AGENT-DAY REPORTS ("agent-day", "agent-breaks") carry other people's
   days. Scheduling one to be mailed is `reports.agents.schedule` (the owner
   by default; a custom role's tree box can grant it) - the same decision the
   duty routes make, run here because the answer depends on the report type,
   which is in the body on create/update and on the stored row for run-now,
   toggle and delete. Types this person may not schedule are left out of the
   list the screen offers, so the refusal is a missing option, not an error
   after filling in a form. */
const agentScheduleGuard = (0, WorkdayPermissionGuard_1.RequireWorkdayPermission)("reports.agents.schedule");
const mayScheduleAgentReports = (req) => new Promise((resolve) => {
    const res = {
        status(code) {
            return { json: (body) => resolve({ ok: false, status: code, body }) };
        },
    };
    Promise.resolve(agentScheduleGuard(req, res, () => resolve({ ok: true }))).catch((error) => resolve({ ok: false, status: 403, body: { success: false, message: (error === null || error === void 0 ? void 0 : error.message) || "Not allowed" } }));
});
/* The stored row's report type, for the routes that only carry a uuid. An
   unreadable row answers "" and the pass-through below reports the same
   failure properly. */
const storedReportType = (req, uuid) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d;
    const { db_name } = req.auth;
    try {
        const current = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `${BASE}/get`, "POST", { uuid }, req === null || req === void 0 ? void 0 : req.auth);
        return String((_d = (_c = (_b = (_a = current === null || current === void 0 ? void 0 : current.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) === null || _c === void 0 ? void 0 : _c.report_type) !== null && _d !== void 0 ? _d : "");
    }
    catch (_e) {
        return "";
    }
});
/* Refuses, with the guard's own answer, when the type is an agent report and
   the caller lacks the right; otherwise null. */
const refuseAgentSchedule = (req, reportType) => __awaiter(void 0, void 0, void 0, function* () {
    if (!(0, ScheduledReportService_1.isAgentReportType)(reportType))
        return null;
    const answer = yield mayScheduleAgentReports(req);
    return answer.ok ? null : answer;
});
/* The report types a schedule may use, with a label for the screen. Derived from
   the cron's own map so the two cannot disagree. */
const REPORT_LABELS = {
    "call-history": "Call history",
    "call-list": "Call list",
    "call-volume": "Call volume",
    "call-queue": "Queue performance",
    "inbound-calls": "Inbound calls",
    agents: "Agent performance",
    "call-analytics": "Call analytics",
    "local-call-list": "Local call list",
    "agent-day": "Agent day (time in each state, breaks, occupancy)",
    "agent-breaks": "Agent breaks (each break, over allowance)",
};
const passThrough = (req, res, endpoint, body) => __awaiter(void 0, void 0, void 0, function* () {
    const { db_name } = req.auth;
    try {
        const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `${BASE}/${endpoint}`, "POST", body, req === null || req === void 0 ? void 0 : req.auth);
        return res.status(200).json(tenantApiResponse.data);
    }
    catch (error) {
        if (error instanceof TenantApiService_1.TenantApiError) {
            return res.status(error.statusCode).json({
                message: error.message,
                service: error === null || error === void 0 ? void 0 : error.service,
            });
        }
        return res.status(500).json({ message: "Something went wrong" });
    }
});
/* Everything a save needs settled before tenant-api sees it. Throws a plain
   message the screen can show as-is. */
const prepare = (req) => {
    var _a, _b, _c, _d;
    const body = req.body || {};
    const reportType = String((body === null || body === void 0 ? void 0 : body.report_type) || "").trim();
    if (!ScheduledReportService_1.REPORT_ENDPOINTS[reportType]) {
        throw new Error(`"${reportType || "(none)"}" is not a report that can be scheduled`);
    }
    const auth = req.auth;
    const draft = {
        name: String((body === null || body === void 0 ? void 0 : body.name) || "").trim(),
        report_type: reportType,
        filters: (_a = body === null || body === void 0 ? void 0 : body.filters) !== null && _a !== void 0 ? _a : {},
        frequency: String((body === null || body === void 0 ? void 0 : body.frequency) || "daily").trim().toLowerCase(),
        send_hour: Number((_b = body === null || body === void 0 ? void 0 : body.send_hour) !== null && _b !== void 0 ? _b : 7),
        send_day: (_c = body === null || body === void 0 ? void 0 : body.send_day) !== null && _c !== void 0 ? _c : null,
        timezone: String((body === null || body === void 0 ? void 0 : body.timezone) || "UTC").trim() || "UTC",
        recipients: (_d = body === null || body === void 0 ? void 0 : body.recipients) !== null && _d !== void 0 ? _d : [],
        format: "csv",
        enabled: (body === null || body === void 0 ? void 0 : body.enabled) === undefined ? true : Boolean(body.enabled),
    };
    return Object.assign(Object.assign(Object.assign({}, draft), ((body === null || body === void 0 ? void 0 : body.uuid) ? { uuid: String(body.uuid) } : {})), { 
        /* A schedule that is off has nothing to compute; it gets a next run when
           somebody switches it on. */
        next_run_at: draft.enabled ? (0, ScheduledReportService_1.computeNextRun)(draft) : null, created_by_name: [auth === null || auth === void 0 ? void 0 : auth.first_name, auth === null || auth === void 0 ? void 0 : auth.last_name].filter(Boolean).join(" ").trim() });
};
class TenantReportScheduleController extends BaseController_1.default {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor")
                continue;
            const fn = this[name];
            if (typeof fn === "function")
                this[name] = fn.bind(this);
        }
    }
    /* The screen asks what it may schedule rather than carrying its own list,
       so adding a report type is one line in ScheduledReportService. */
    types(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const agentReports = (yield mayScheduleAgentReports(req)).ok;
            return res.status(200).json({
                success: true,
                data: {
                    result: Object.keys(ScheduledReportService_1.REPORT_ENDPOINTS)
                        .filter((key) => agentReports || !(0, ScheduledReportService_1.isAgentReportType)(key))
                        .map((key) => ({
                        value: key,
                        label: REPORT_LABELS[key] || key,
                    })),
                },
            });
        });
    }
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            return passThrough(req, res, "list", {});
        });
    }
    get(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            return passThrough(req, res, "get", { uuid: (_a = req.body) === null || _a === void 0 ? void 0 : _a.uuid });
        });
    }
    create(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            let body;
            try {
                body = prepare(req);
            }
            catch (error) {
                return res.status(400).json({ message: (error === null || error === void 0 ? void 0 : error.message) || "That schedule is not valid" });
            }
            const refused = yield refuseAgentSchedule(req, body.report_type);
            if (refused)
                return res.status(refused.status).json(refused.body);
            /*MCM_GATEWAY_ANALYTICS_V4 person filter + webhook (services/analytics/ScheduleExtras.js) */
            const extraRefusal = yield (0, ScheduleExtras_1.checkScheduleExtras)(req, body);
            if (extraRefusal)
                return res.status(extraRefusal.status).json({ message: extraRefusal.message });
            return passThrough(req, res, "create", body);
        });
    }
    update(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            let body;
            try {
                body = prepare(req);
            }
            catch (error) {
                return res.status(400).json({ message: (error === null || error === void 0 ? void 0 : error.message) || "That schedule is not valid" });
            }
            if (!body.uuid)
                return res.status(400).json({ message: "Which schedule?" });
            /* Both the type it is being changed to and the type it was. */
            const refused = (yield refuseAgentSchedule(req, body.report_type)) ||
                (yield refuseAgentSchedule(req, yield storedReportType(req, body.uuid)));
            if (refused)
                return res.status(refused.status).json(refused.body);
            /*MCM_GATEWAY_ANALYTICS_V4 person filter + webhook; a save that does not mention webhook_url keeps it */
            const extraRefusal = yield (0, ScheduleExtras_1.checkScheduleExtras)(req, body);
            if (extraRefusal)
                return res.status(extraRefusal.status).json({ message: extraRefusal.message });
            return passThrough(req, res, "update", body);
        });
    }
    /* Switching a schedule back on needs a fresh next run, which means knowing
       what it is set to - so this reads the row before it writes. */
    toggle(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const { db_name } = req.auth;
            const uuid = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.uuid) || "").trim();
            if (!uuid)
                return res.status(400).json({ message: "Which schedule?" });
            const enabled = Boolean((_b = req.body) === null || _b === void 0 ? void 0 : _b.enabled);
            const refused = yield refuseAgentSchedule(req, yield storedReportType(req, uuid));
            if (refused)
                return res.status(refused.status).json(refused.body);
            let nextRunAt = null;
            if (enabled) {
                try {
                    const current = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `${BASE}/get`, "POST", { uuid }, req === null || req === void 0 ? void 0 : req.auth);
                    const row = (_d = (_c = current === null || current === void 0 ? void 0 : current.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.result;
                    if (row)
                        nextRunAt = (0, ScheduledReportService_1.computeNextRun)(row);
                }
                catch (error) {
                    /* If the row cannot be read the toggle below will report the same
                       failure properly; nothing is gained by guessing a time here. */
                    nextRunAt = null;
                }
            }
            return passThrough(req, res, "toggle", { uuid, enabled, next_run_at: nextRunAt });
        });
    }
    remove(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const uuid = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.uuid) || "").trim();
            if (!uuid)
                return res.status(400).json({ message: "Which schedule?" });
            const refused = yield refuseAgentSchedule(req, yield storedReportType(req, uuid));
            if (refused)
                return res.status(refused.status).json(refused.body);
            return passThrough(req, res, "delete", { uuid });
        });
    }
    /* "Send it to me now" marks the row due for the next cron pass; for an
       agent report that is the same right as scheduling it. */
    runNow(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const uuid = String(((_a = req.body) === null || _a === void 0 ? void 0 : _a.uuid) || "").trim();
            if (!uuid)
                return res.status(400).json({ message: "Which schedule?" });
            const refused = yield refuseAgentSchedule(req, yield storedReportType(req, uuid));
            if (refused)
                return res.status(refused.status).json(refused.body);
            return passThrough(req, res, "run-now", { uuid });
        });
    }
}
exports.default = TenantReportScheduleController;
