"use strict";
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
exports.onlyReports = exports.reportFileGuard = exports.makeReportFileGuard = exports.recordLastFile = exports.describeReadyMail = exports.storeReportCsv = exports.reportLinkFor = exports.siteAddress = exports.ReportLink = exports.FILE_ID = exports.LAST_FILE_COLUMN = exports.LIBRARY_PATH = exports.REPORT_MEDIA_TYPE = exports.MARKER = void 0;
/* MCM_REPORT_MAIL_V1 (26 Oct 2026) - scheduled report e-mails that carry no call data.
 *
 * The owner's design (approved 26 Oct 2026): the e-mail says the report is ready and links to
 * Analytics, where the person signs in and downloads it. Nothing from the report goes in the
 * e-mail, because the rule is "no user data exposed in any way".
 *
 * WHY THIS EXISTS. No scheduled report had ever been e-mailed (cases AN-SCH-3, AN-MK-20):
 * ScheduledReportService.storeCsv asked media-api for POST /preassigned/url, which does not exist
 * (media-api's routes are all under /api/v1; it answered 404), media-api refused the type
 * "reports", and the "read" link it then asked for (POST /url) does not exist either. Every
 * schedule recorded "Failed - Request failed with status code 404".
 *
 * WHAT HAPPENS NOW
 *   1. storeReportCsv: POST http://localhost:$MEDIA_PORT/api/v1/upload/url
 *      { uuid: <company>, type: "reports", file_name } (media-api gives the file a random v4 name,
 *      <company>/reports/<uuid>.csv), then the CSV is PUT to that one-hour upload URL. The upload
 *      URL is never logged, stored or sent anywhere.
 *   2. The e-mail (describeReadyMail) and the webhook carry only the sign-in link
 *      $WEBSITE_URL/analytics/library/scheduled?file=<uuid> - no rows, no row count, no file URL.
 *      With no WEBSITE_URL in default-api's .env there is no link: the mail says where to find it.
 *   3. recordLastFile notes the file's id on the schedule row (report_schedules.last_file_id).
 *   4. The file is read back ONLY through GET /api/media/<company>/reports/<uuid>.csv
 *      (routers/mediaRoute.js): signed in (AuthMiddleware), the reports.action.call permission
 *      (RequirePermission, the same box the schedules list needs), then reportFileGuard below:
 *      the company in the path must be the caller's own, the name must be a report file id, and the
 *      caller must see the WHOLE company's calls (AiAccessScope level "company") - the report was
 *      made with the company's full reach, so a person who sees only their own or their team's
 *      calls is refused. The CSV is streamed with Content-Disposition (default-api's request log
 *      then omits the body); no storage URL ever reaches the browser.
 *
 * Plain functions with their I/O passed in, so tests run them with nothing sent.
 */
const axios_1 = __importDefault(require("axios"));
exports.MARKER = "MCM_REPORT_MAIL_V1";
exports.REPORT_MEDIA_TYPE = "reports";
exports.LIBRARY_PATH = "/analytics/library/scheduled";
exports.LAST_FILE_COLUMN = "last_file_id";
/* media-api names a "reports" upload uuidv4() + ".csv" */
exports.FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/* a company uuid as it appears in a storage path: nothing that could climb out of it */
const COMPANY_ID = /^[0-9A-Za-z][0-9A-Za-z-]{7,63}$/;
const defaultHttp = {
    post: (url, body, config) => axios_1.default.post(url, body, config),
    put: (url, body, config) => axios_1.default.put(url, body, config),
    get: (url, config) => axios_1.default.get(url, config),
};
/* What storeCsv hands back to runOne: printed or put in JSON it is the sign-in link (or nothing),
   and it carries the file id for the schedule row. */
class ReportLink {
    constructor(fileId, href) {
        this.fileId = fileId;
        this.href = href;
    }
    toString() {
        return this.href;
    }
    toJSON() {
        return this.href || null;
    }
}
exports.ReportLink = ReportLink;
const siteAddress = (env = process.env) => {
    const raw = String(env.WEBSITE_URL || "").trim().replace(/\/+$/, "");
    return /^https?:\/\/[^\s/?#]+$/i.test(raw) ? raw : "";
};
exports.siteAddress = siteAddress;
const reportLinkFor = (fileId, env = process.env) => {
    const base = (0, exports.siteAddress)(env);
    return base && exports.FILE_ID.test(fileId) ? `${base}${exports.LIBRARY_PATH}?file=${encodeURIComponent(fileId.toLowerCase())}` : "";
};
exports.reportLinkFor = reportLinkFor;
const mediaApi = (env) => `http://localhost:${env.MEDIA_PORT}/api/v1`;
/* An error that says what went wrong without any URL in it (axios puts none in .message). */
const refusal = (what, error) => {
    var _a, _b, _c, _d, _e, _f;
    const status = (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status;
    const said = ((_d = (_c = (_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c.error) === null || _d === void 0 ? void 0 : _d.message) || ((_f = (_e = error === null || error === void 0 ? void 0 : error.response) === null || _e === void 0 ? void 0 : _e.data) === null || _f === void 0 ? void 0 : _f.message);
    return new Error(`${what}${status ? ` (${status}${typeof said === "string" && said.length < 120 ? ` ${said}` : ""})` : `: ${String((error === null || error === void 0 ? void 0 : error.message) || error).slice(0, 160)}`}`);
};
const storeReportCsv = (companyUuid_1, fileName_1, csv_1, ...args_1) => __awaiter(void 0, [companyUuid_1, fileName_1, csv_1, ...args_1], void 0, function* (companyUuid, fileName, csv, http = defaultHttp, env = process.env) {
    var _a, _b;
    const company = String(companyUuid || "").trim();
    if (!COMPANY_ID.test(company))
        throw new Error("the company has no usable id");
    let result;
    try {
        const res = yield http.post(`${mediaApi(env)}/upload/url`, { uuid: company, type: exports.REPORT_MEDIA_TYPE, file_name: String(fileName || "report.csv") }, { timeout: 30000 });
        result = (_b = (_a = res === null || res === void 0 ? void 0 : res.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result;
    }
    catch (error) {
        throw refusal("media-api refused the report upload", error);
    }
    const putUrl = String((result === null || result === void 0 ? void 0 : result.url) || "");
    const stored = String((result === null || result === void 0 ? void 0 : result.file_name) || "");
    const fileId = stored.replace(/\.csv$/i, "");
    if (!putUrl)
        throw new Error("media-api returned no upload URL");
    if (!/\.csv$/i.test(stored) || !exports.FILE_ID.test(fileId))
        throw new Error("media-api did not give the report a private name");
    try {
        yield http.put(putUrl, csv, { headers: { "Content-Type": "text/csv" }, timeout: 120000, maxBodyLength: Infinity, maxContentLength: Infinity });
    }
    catch (error) {
        throw refusal("the file store refused the report", error);
    }
    return new ReportLink(fileId.toLowerCase(), (0, exports.reportLinkFor)(fileId, env));
});
exports.storeReportCsv = storeReportCsv;
const escapeHtml = (value) => String(value !== null && value !== void 0 ? value : "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/* The whole e-mail: the schedule's own name, the dates it covers, the sign-in link. Nothing else. */
const describeReadyMail = (schedule, period, link) => {
    const name = String((schedule === null || schedule === void 0 ? void 0 : schedule.name) || "Scheduled report").replace(/[\r\n]+/g, " ").trim();
    const from = String((period === null || period === void 0 ? void 0 : period.from) || "").slice(0, 10);
    const to = String((period === null || period === void 0 ? void 0 : period.to) || "").slice(0, 10);
    const href = String(link instanceof ReportLink ? link.href : typeof link === "string" ? link : "");
    const safeHref = /^https?:\/\//i.test(href) && href.includes(`${exports.LIBRARY_PATH}?file=`) ? href : "";
    const subject = `${name} — ${from} to ${to}`;
    const body = `<p>Your scheduled report <strong>${escapeHtml(name)}</strong> is ready.</p>` +
        `<p>It covers ${escapeHtml(from)} to ${escapeHtml(to)}.</p>` +
        (safeHref
            ? `<p><a href="${escapeHtml(safeHref)}">Open it in Analytics</a> and sign in to download it.</p>`
            : `<p>Sign in to the portal and open Analytics, Library, Scheduled &amp; exports to download it.</p>`) +
        `<p>The file is kept privately. Only people in your company who can see all of its calls can open it.` +
        ` For your privacy this e-mail carries no call details.</p>`;
    return { subject, body };
};
exports.describeReadyMail = describeReadyMail;
/* Notes the file on the schedule row. A table made before this kit (or by tenant-api for a new
   company) gets the column first, once per process per database. Never fails the run: the mail
   has gone by now. */
const columnReady = new Set();
const recordLastFile = (tenant_1, schedule_1, link_1, ...args_1) => __awaiter(void 0, [tenant_1, schedule_1, link_1, ...args_1], void 0, function* (tenant, schedule, link, dbKey = "", log = console) {
    var _a;
    const fileId = link instanceof ReportLink ? link.fileId : "";
    if (!fileId || !exports.FILE_ID.test(fileId) || !tenant || (schedule === null || schedule === void 0 ? void 0 : schedule.id) === undefined || (schedule === null || schedule === void 0 ? void 0 : schedule.id) === null)
        return false;
    try {
        if (!dbKey || !columnReady.has(dbKey)) {
            const [rows] = yield tenant.query("SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'report_schedules' AND column_name = 'last_file_id'");
            if (!Number((_a = rows === null || rows === void 0 ? void 0 : rows[0]) === null || _a === void 0 ? void 0 : _a.n))
                yield tenant.query("ALTER TABLE `report_schedules` ADD COLUMN `last_file_id` VARCHAR(64) NULL");
            if (dbKey)
                columnReady.add(dbKey);
        }
        yield tenant.query("UPDATE `report_schedules` SET `last_file_id` = ? WHERE `id` = ?", { replacements: [fileId, schedule.id] });
        return true;
    }
    catch (error) {
        log.warn(`[scheduled-report] ${exports.MARKER} the file id could not be noted on schedule ${(schedule === null || schedule === void 0 ? void 0 : schedule.uuid) || (schedule === null || schedule === void 0 ? void 0 : schedule.id)}: ${String((error === null || error === void 0 ? void 0 : error.message) || error).slice(0, 200)}`);
        return false;
    }
});
exports.recordLastFile = recordLastFile;
/* ---------------------------------------------------------------- reading the file back */
const refuse = (res, status, message) => res.status(status).json({ success: false, error: { message, service: "MEDIA" } });
/* GET /api/media/:uuid/reports/:file_name, after AuthMiddleware and RequirePermission("reports.action.call"). */
const makeReportFileGuard = (deps = {}) => (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j;
    const env = deps.env || process.env;
    const http = deps.http || defaultHttp;
    const auth = (req === null || req === void 0 ? void 0 : req.auth) || {};
    const pathCompany = String((_b = (_a = req === null || req === void 0 ? void 0 : req.params) === null || _a === void 0 ? void 0 : _a.uuid) !== null && _b !== void 0 ? _b : "").trim();
    const fileName = String((_d = (_c = req === null || req === void 0 ? void 0 : req.params) === null || _c === void 0 ? void 0 : _c.file_name) !== null && _d !== void 0 ? _d : "").trim();
    const callerCompany = String((_e = auth === null || auth === void 0 ? void 0 : auth.company_uuid) !== null && _e !== void 0 ? _e : "").trim();
    if (["guest", "aiBot"].includes(String((auth === null || auth === void 0 ? void 0 : auth.type) || "")) || !String((auth === null || auth === void 0 ? void 0 : auth.uuid) || "").trim())
        return refuse(res, 403, "Sign in with your own account to open this report.");
    if (!callerCompany || callerCompany !== pathCompany || !COMPANY_ID.test(pathCompany))
        return refuse(res, 403, "That file does not belong to your company.");
    const m = /^(.+)\.csv$/i.exec(fileName);
    if (!m || !exports.FILE_ID.test(m[1]))
        return refuse(res, 404, "There is no such report file.");
    let level = "";
    try {
        const scopeOf = deps.scopeOf || ((a) => require("../ai/AiAccessScope").resolveAiScope(a));
        level = String(((_f = (yield scopeOf(auth))) === null || _f === void 0 ? void 0 : _f.level) || "");
    }
    catch (_k) {
        level = "";
    }
    if (level !== "company")
        return refuse(res, 403, "This report covers the whole company. Only people who can see all of the company's calls can open it.");
    let signed = "";
    try {
        const r = yield http.get(`${mediaApi(env)}/${encodeURIComponent(pathCompany)}/${exports.REPORT_MEDIA_TYPE}/${encodeURIComponent(fileName)}`, { timeout: 30000 });
        signed = String(((_j = (_h = (_g = r === null || r === void 0 ? void 0 : r.data) === null || _g === void 0 ? void 0 : _g.data) === null || _h === void 0 ? void 0 : _h.result) === null || _j === void 0 ? void 0 : _j.url) || "");
    }
    catch (_l) {
        signed = "";
    }
    if (!signed)
        return refuse(res, 502, "The report could not be fetched. Try again in a minute.");
    let file;
    try {
        file = yield http.get(signed, { responseType: "arraybuffer", timeout: 60000, maxContentLength: Infinity, validateStatus: () => true });
    }
    catch (_m) {
        return refuse(res, 502, "The report could not be fetched. Try again in a minute.");
    }
    if ((file === null || file === void 0 ? void 0 : file.status) === 404 || (file === null || file === void 0 ? void 0 : file.status) === 403)
        return refuse(res, 404, "This report file is no longer available.");
    if (!file || file.status < 200 || file.status >= 300)
        return refuse(res, 502, "The report could not be fetched. Try again in a minute.");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="scheduled-report-${m[1].slice(0, 8).toLowerCase()}.csv"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).send(Buffer.from(file.data));
});
exports.makeReportFileGuard = makeReportFileGuard;
exports.reportFileGuard = (0, exports.makeReportFileGuard)();
/* Lets only a company's "reports" folder into the report route; every other type, and the built-in
   /default/ folder, goes on to the routes after it. */
const onlyReports = (req, _res, next) => { var _a, _b, _c, _d; return String((_b = (_a = req === null || req === void 0 ? void 0 : req.params) === null || _a === void 0 ? void 0 : _a.type) !== null && _b !== void 0 ? _b : "").trim() === exports.REPORT_MEDIA_TYPE && String((_d = (_c = req === null || req === void 0 ? void 0 : req.params) === null || _c === void 0 ? void 0 : _c.uuid) !== null && _d !== void 0 ? _d : "").trim() !== "default" ? next() : next("route"); };
exports.onlyReports = onlyReports;
