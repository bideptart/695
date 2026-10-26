"use strict";
/* Scheduled reports: the part that can be proven.
 *
 * ScheduledReportService.ts is the cron entry: it opens tenant databases,
 * calls the other services and posts the mail. Everything it DECIDES lives
 * here with no database, no HTTP and no express in sight, behind one `deps`
 * object: which endpoint a report type means and on which service, what the
 * request carries (the period, the company's identity, the flat rows the
 * agent-day reports need for a CSV), what the mail says, how a failure is
 * recorded, and that one company's trouble never stops the next company's
 * report. tests/scheduledReport.test.ts runs all of it with the mailer and
 * the services stood in for, so nothing is sent.
 *
 * Two decisions worth knowing before changing anything here:
 *
 *   The report itself is fetched from tenant-api (or campaign-api for the
 *   agent-day reports), not rebuilt with fresh SQL. The screens already call
 *   those endpoints, so a scheduled report and the same report on screen
 *   cannot drift apart.
 *
 *   The email carries a LINK, not an attachment. Nothing in the mail path
 *   supports attachments - emailHelper posts to notification-api, whose
 *   SendGrid and SMTP branches both take only to/subject/html - and a month of
 *   call logs is not something to push through a mail server anyway. */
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
exports.runDue = exports.runOne = exports.describeMail = exports.csvFileName = exports.recipientsOf = exports.rowsFromTenantResponse = exports.buildReportRequest = exports.parseJson = exports.companyIdentity = exports.isAgentReportType = exports.CAMPAIGN_PREFIX = exports.REPORT_ENDPOINTS = void 0;
const reportSchedule_1 = require("../helpers/reportSchedule");
/*MCM_GATEWAY_ANALYTICS_V4*/ const ScheduleExtras_1 = require("./analytics/ScheduleExtras");
/* report_type -> the endpoint that produces it. "campaign:" means campaign-api
   (it holds the duty history); anything else is tenant-api. A string map
   rather than an enum so adding a report is one line here, not a migration. */
exports.REPORT_ENDPOINTS = {
    "agent-day": "campaign:queue/agent-day/summary",
    "agent-breaks": "campaign:queue/agent-day/breaks",
    "call-history": "report/call-history",
    "call-list": "report/call-list",
    "call-volume": "report/call-volume",
    "call-queue": "report/call-queue",
    "inbound-calls": "report/inbound-calls",
    agents: "report/agents",
    "call-analytics": "report/call-analytics",
    "local-call-list": "report/local-call-list",
};
exports.CAMPAIGN_PREFIX = "campaign:";
/* The agent-day reports: scheduling one needs reports.agents.schedule. */
const isAgentReportType = (reportType) => { var _a; return String((_a = exports.REPORT_ENDPOINTS[String(reportType !== null && reportType !== void 0 ? reportType : "")]) !== null && _a !== void 0 ? _a : "").startsWith(exports.CAMPAIGN_PREFIX); };
exports.isAgentReportType = isAgentReportType;
/* The cron has no signed-in person. It reports for the whole company, so it
   presents itself as that company with an admin's reach - and ONLY that
   company: the identity is built from the company row the schedule was read
   from, never from anything inside the schedule. */
const companyIdentity = (company) => ({
    company_uuid: company.uuid,
    role: "ADMIN",
    first_name: "Scheduled",
    last_name: "Report",
});
exports.companyIdentity = companyIdentity;
const parseJson = (value, fallback) => {
    var _a;
    if (typeof value !== "string")
        return value !== null && value !== void 0 ? value : fallback;
    try {
        return (_a = JSON.parse(value || "")) !== null && _a !== void 0 ? _a : fallback;
    }
    catch (_b) {
        return fallback;
    }
};
exports.parseJson = parseJson;
/* Everything one run sends, decided up front so a test can read it. */
const buildReportRequest = (schedule, company, now = new Date()) => {
    const endpoint = exports.REPORT_ENDPOINTS[schedule.report_type];
    if (!endpoint)
        throw new Error(`unknown report type "${schedule.report_type}"`);
    const period = (0, reportSchedule_1.periodFor)(schedule.frequency, now);
    const filters = (0, exports.parseJson)(schedule.filters, {}) || {};
    const identity = (0, exports.companyIdentity)(company);
    if (endpoint.startsWith(exports.CAMPAIGN_PREFIX)) {
        return {
            service: "campaign",
            endpoint: endpoint.slice(exports.CAMPAIGN_PREFIX.length),
            /* Agent-day rows are flattened server-side so the CSV reads in
               plain English; the days are cut in the schedule's own zone. */
            body: Object.assign(Object.assign({}, filters), { from_date: period.from, to_date: period.to, timezone: (filters === null || filters === void 0 ? void 0 : filters.timezone) || schedule.timezone || "UTC", flat: true }),
            identity: Object.assign(Object.assign({}, identity), { db_name: company.db_name, userId: "scheduled-report" }),
            period,
        };
    }
    /*MCM_GATEWAY_ANALYTICS_V4 each tenant report asked the way it reads a period (ScheduleExtras.tenantReportBody),
      as a named caller (tenant-api refuses a request with no X-User-uuid); the person filter is applied
      by runOne and never sent. */
    const people = Array.isArray(filters === null || filters === void 0 ? void 0 : filters.user_uuids) ? filters.user_uuids.map(String).filter(Boolean) : [];
    return {
        service: "tenant",
        endpoint,
        body: (0, ScheduleExtras_1.tenantReportBody)(schedule.report_type, filters, period, schedule.timezone),
        identity: Object.assign(Object.assign({}, identity), { uuid: "scheduled-report" }),
        period,
        people,
    };
};
exports.buildReportRequest = buildReportRequest;
const rowsFromTenantResponse = (payload) => {
    var _a, _b, _c, _d;
    /* tenant-api answers { data: { result: { rows } } }; campaign-api { data: { rows } }. */
    const holder = (_d = (_c = (_b = (_a = payload === null || payload === void 0 ? void 0 : payload.data) === null || _a === void 0 ? void 0 : _a.result) !== null && _b !== void 0 ? _b : payload === null || payload === void 0 ? void 0 : payload.result) !== null && _c !== void 0 ? _c : payload === null || payload === void 0 ? void 0 : payload.data) !== null && _d !== void 0 ? _d : payload;
    if (Array.isArray(holder))
        return holder;
    if (Array.isArray(holder === null || holder === void 0 ? void 0 : holder.rows))
        return holder.rows;
    /*MCM_GATEWAY_ANALYTICS_V4 inbound-calls answers { result: { data: { data: [rows] } } } */
    if (Array.isArray(holder === null || holder === void 0 ? void 0 : holder.data === null || holder.data === void 0 ? void 0 : holder.data.data))
        return holder.data.data;
    return [];
};
exports.rowsFromTenantResponse = rowsFromTenantResponse;
const recipientsOf = (schedule) => {
    const list = (0, exports.parseJson)(schedule.recipients, []);
    return Array.isArray(list) ? list.map((r) => String(r !== null && r !== void 0 ? r : "").trim()).filter(Boolean) : [];
};
exports.recipientsOf = recipientsOf;
const csvFileName = (schedule, period, suffix) => `${schedule.report_type}-${period.from.slice(0, 10)}-to-${period.to.slice(0, 10)}-${suffix}.csv`;
exports.csvFileName = csvFileName;
const describeMail = (schedule, period, rowCount, link) => {
    /*MCM_REPORT_MAIL_V1 the mail says the report is ready and links to Analytics (sign-in); it carries no call data */
    return require("./analytics/McmReportMailV1").describeReadyMail(schedule, period, link);
    const subject = `${schedule.name} — ${period.from.slice(0, 10)} to ${period.to.slice(0, 10)}`;
    const body = `<p>Your scheduled report <strong>${schedule.name}</strong> is ready.</p>` +
        `<p>It covers ${period.from.slice(0, 10)} to ${period.to.slice(0, 10)} and contains ` +
        `${rowCount} row${rowCount === 1 ? "" : "s"}.</p>` +
        (link
            ? `<p><a href="${link}">Download the CSV</a></p>`
            : `<p>The file could not be linked. Please open the report in the portal.</p>`) +
        (rowCount ? "" : "<p>There was no activity in this period.</p>");
    return { subject, body };
};
exports.describeMail = describeMail;
const SELECT_DUE = "SELECT * FROM `report_schedules` WHERE `enabled` = 1 AND `next_run_at` IS NOT NULL AND `next_run_at` <= UTC_TIMESTAMP() LIMIT 50";
const RECORD_OK = "UPDATE `report_schedules` SET `last_run_at` = NOW(), `last_status` = 'ok', `last_error` = NULL, `next_run_at` = ? WHERE `id` = ?";
const RECORD_FAILED = "UPDATE `report_schedules` SET `last_run_at` = NOW(), `last_status` = 'failed', `last_error` = ?, `next_run_at` = ? WHERE `id` = ?";
const runOne = (company, schedule, tenant, deps) => __awaiter(void 0, void 0, void 0, function* () {
    const now = deps.now ? deps.now() : new Date();
    const request = (0, exports.buildReportRequest)(schedule, company, now);
    /*MCM_GATEWAY_ANALYTICS_V4 a person filter on a tenant report: agents takes the extensions,
      the call lists keep only the rows those people took part in (campaign reports take user_uuids). */
    let personExts = null;
    const wantsPeople = request.service === "tenant" && request.people && request.people.length;
    if (wantsPeople || (request.service === "tenant" && schedule.report_type === "agents")) {
        if (typeof deps.peopleOf !== "function")
            throw new Error("the person filter needs deps.peopleOf");
        const persons = (yield deps.peopleOf(company.uuid, wantsPeople ? request.people : null)) || [];
        const exts = persons.map((p) => String((p === null || p === void 0 ? void 0 : p.extension) || "").trim()).filter(Boolean);
        if (wantsPeople)
            personExts = exts;
        if (schedule.report_type === "agents")
            request.body.extensions = exts.length ? exts : ["-"]; /* the report refuses an empty list; nobody matches "-" */
    }
    const response = request.service === "campaign"
        ? yield deps.callCampaignApi(request.endpoint, "POST", request.body, request.identity)
        : yield deps.callTenantApi(company.db_name, request.endpoint, "POST", request.body, request.identity);
    let rows = (0, exports.rowsFromTenantResponse)(response === null || response === void 0 ? void 0 : response.data);
    if (personExts && schedule.report_type !== "agents")
        rows = rows.filter((row) => (0, ScheduleExtras_1.rowInvolves)(row, personExts, request.people)); /*MCM_GATEWAY_ANALYTICS_V4*/
    const csv = (0, reportSchedule_1.toCsv)(rows);
    const fileName = (0, exports.csvFileName)(schedule, request.period, deps.fileSuffix ? deps.fileSuffix() : String(Date.now()));
    const link = yield deps.storeCsv(company.uuid, fileName, csv);
    const recipients = (0, exports.recipientsOf)(schedule);
    if (!recipients.length)
        throw new Error("no recipients");
    const mail = (0, exports.describeMail)(schedule, request.period, rows.length, link);
    for (const email of recipients) {
        yield deps.sendEmail(Object.assign({ email }, mail));
    }
    /* MCM_WEBHOOK (10.9): the same result to a webhook when the schedule names one.
       A delivery failure goes in the log, never marks the run failed: the mail went. */
    const webhookUrl = String((schedule === null || schedule === void 0 ? void 0 : schedule.webhook_url) || "").trim();
    /*MCM_GATEWAY_ANALYTICS_V4 checked again just before posting: never this server or a private network */
    const webhookOk = webhookUrl ? (typeof deps.webhookAllowed === "function" ? yield deps.webhookAllowed(webhookUrl) : yield (0, ScheduleExtras_1.webhookAllowed)(webhookUrl)) : false;
    if (webhookUrl && !webhookOk)
        console.warn(`[scheduled-report] webhook for ${schedule.uuid} refused: not a public https address`);
    if (webhookUrl && webhookOk) {
        try {
            const res = yield fetch(webhookUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                signal: AbortSignal.timeout(8000),
                body: JSON.stringify({ event: "scheduled-report", schedule: { uuid: schedule.uuid, name: schedule.name, report_type: schedule.report_type }, period: request.period, rows: rows.length, csv_url: link, company_uuid: company.uuid, sent_at: new Date().toISOString() }),
            });
            if (!res.ok)
                console.warn(`[scheduled-report] webhook ${webhookUrl} answered ${res.status}`);
        }
        catch (e) {
            console.warn(`[scheduled-report] webhook ${webhookUrl} failed:`, (e === null || e === void 0 ? void 0 : e.message) || e);
        }
    }
    yield tenant.query(RECORD_OK, { replacements: [(0, reportSchedule_1.computeNextRun)(schedule, now), schedule.id] });
    /*MCM_REPORT_MAIL_V1 report_schedules.last_file_id = the file of this send */ yield require("./analytics/McmReportMailV1").recordLastFile(tenant, schedule, link, company.db_name);
    return { rows: rows.length, recipients: recipients.length };
});
exports.runOne = runOne;
/* Cron body. One company's failure must never stop the rest, so every
   schedule is isolated and its error recorded on its own row - a person can
   see why their report stopped arriving without reading a server log. */
const runDue = (deps) => __awaiter(void 0, void 0, void 0, function* () {
    const log = deps.log || console;
    const now = deps.now ? deps.now() : new Date();
    const outcome = { ran: 0, failed: 0, skipped: 0 };
    const companies = yield deps.listCompanies();
    for (const company of companies) {
        if (!(company === null || company === void 0 ? void 0 : company.db_name)) {
            outcome.skipped += 1;
            continue;
        }
        let tenant = null;
        try {
            tenant = deps.openTenant(company.db_name);
            const [due] = yield tenant.query(SELECT_DUE);
            for (const schedule of due || []) {
                try {
                    yield (0, exports.runOne)(company, schedule, tenant, deps);
                    outcome.ran += 1;
                }
                catch (error) {
                    outcome.failed += 1;
                    const reason = String((error === null || error === void 0 ? void 0 : error.message) || error).slice(0, 500);
                    log.error(`scheduledReport failed [${company.db_name}] ${schedule.uuid}:`, reason);
                    yield tenant.query(RECORD_FAILED, { replacements: [reason, (0, reportSchedule_1.computeNextRun)(schedule, now), schedule.id] });
                }
            }
        }
        catch (error) {
            /* A tenant with no such table yet, or an unreachable database, is
               skipped quietly - it is not this cron's job to report on schema. */
            outcome.skipped += 1;
            if (!/doesn't exist|Unknown database/i.test(String((error === null || error === void 0 ? void 0 : error.message) || ""))) {
                log.error(`scheduledReport tenant error [${company.db_name}]:`, (error === null || error === void 0 ? void 0 : error.message) || error);
            }
        }
        finally {
            try {
                yield (tenant === null || tenant === void 0 ? void 0 : tenant.close());
            }
            catch (_a) {
                /* already gone */
            }
        }
    }
    return outcome;
});
exports.runDue = runDue;
