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
import axios from "axios";

export const MARKER = "MCM_REPORT_MAIL_V1";
export const REPORT_MEDIA_TYPE = "reports";
export const LIBRARY_PATH = "/analytics/library/scheduled";
export const LAST_FILE_COLUMN = "last_file_id";
/* media-api names a "reports" upload uuidv4() + ".csv" */
export const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/* a company uuid as it appears in a storage path: nothing that could climb out of it */
const COMPANY_ID = /^[0-9A-Za-z][0-9A-Za-z-]{7,63}$/;

type Env = Record<string, string | undefined>;
export interface Http {
    post(url: string, body: any, config?: any): Promise<any>;
    put(url: string, body: any, config?: any): Promise<any>;
    get(url: string, config?: any): Promise<any>;
}
const defaultHttp: Http = {
    post: (url, body, config) => axios.post(url, body, config),
    put: (url, body, config) => axios.put(url, body, config),
    get: (url, config) => axios.get(url, config),
};

/* What storeCsv hands back to runOne: printed or put in JSON it is the sign-in link (or nothing),
   and it carries the file id for the schedule row. */
export class ReportLink {
    constructor(public readonly fileId: string, public readonly href: string) {}
    toString(): string {
        return this.href;
    }
    toJSON(): string | null {
        return this.href || null;
    }
}

export const siteAddress = (env: Env = process.env): string => {
    const raw = String(env.WEBSITE_URL || "").trim().replace(/\/+$/, "");
    return /^https?:\/\/[^\s/?#]+$/i.test(raw) ? raw : "";
};

export const reportLinkFor = (fileId: string, env: Env = process.env): string => {
    const base = siteAddress(env);
    return base && FILE_ID.test(fileId) ? `${base}${LIBRARY_PATH}?file=${encodeURIComponent(fileId.toLowerCase())}` : "";
};

const mediaApi = (env: Env) => `http://localhost:${env.MEDIA_PORT}/api/v1`;

/* An error that says what went wrong without any URL in it (axios puts none in .message). */
const refusal = (what: string, error: any): Error => {
    const status = error?.response?.status;
    const said = error?.response?.data?.error?.message || error?.response?.data?.message;
    return new Error(`${what}${status ? ` (${status}${typeof said === "string" && said.length < 120 ? ` ${said}` : ""})` : `: ${String(error?.message || error).slice(0, 160)}`}`);
};

export const storeReportCsv = async (companyUuid: string, fileName: string, csv: string, http: Http = defaultHttp, env: Env = process.env): Promise<ReportLink> => {
    const company = String(companyUuid || "").trim();
    if (!COMPANY_ID.test(company)) throw new Error("the company has no usable id");
    let result: any;
    try {
        const res = await http.post(`${mediaApi(env)}/upload/url`, { uuid: company, type: REPORT_MEDIA_TYPE, file_name: String(fileName || "report.csv") }, { timeout: 30000 });
        result = res?.data?.data?.result;
    } catch (error) {
        throw refusal("media-api refused the report upload", error);
    }
    const putUrl = String(result?.url || "");
    const stored = String(result?.file_name || "");
    const fileId = stored.replace(/\.csv$/i, "");
    if (!putUrl) throw new Error("media-api returned no upload URL");
    if (!/\.csv$/i.test(stored) || !FILE_ID.test(fileId)) throw new Error("media-api did not give the report a private name");
    try {
        await http.put(putUrl, csv, { headers: { "Content-Type": "text/csv" }, timeout: 120000, maxBodyLength: Infinity, maxContentLength: Infinity });
    } catch (error) {
        throw refusal("the file store refused the report", error);
    }
    return new ReportLink(fileId.toLowerCase(), reportLinkFor(fileId, env));
};

const escapeHtml = (value: unknown): string =>
    String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);

/* The whole e-mail: the schedule's own name, the dates it covers, the sign-in link. Nothing else. */
export const describeReadyMail = (schedule: any, period: { from: string; to: string }, link: unknown): { subject: string; body: string } => {
    const name = String(schedule?.name || "Scheduled report").replace(/[\r\n]+/g, " ").trim();
    const from = String(period?.from || "").slice(0, 10);
    const to = String(period?.to || "").slice(0, 10);
    const href = String(link instanceof ReportLink ? link.href : typeof link === "string" ? link : "");
    const safeHref = /^https?:\/\//i.test(href) && href.includes(`${LIBRARY_PATH}?file=`) ? href : "";
    const subject = `${name} — ${from} to ${to}`;
    const body =
        `<p>Your scheduled report <strong>${escapeHtml(name)}</strong> is ready.</p>` +
        `<p>It covers ${escapeHtml(from)} to ${escapeHtml(to)}.</p>` +
        (safeHref
            ? `<p><a href="${escapeHtml(safeHref)}">Open it in Analytics</a> and sign in to download it.</p>`
            : `<p>Sign in to the portal and open Analytics, Library, Scheduled &amp; exports to download it.</p>`) +
        `<p>The file is kept privately. Only people in your company who can see all of its calls can open it.` +
        ` For your privacy this e-mail carries no call details.</p>`;
    return { subject, body };
};

/* Notes the file on the schedule row. A table made before this kit (or by tenant-api for a new
   company) gets the column first, once per process per database. Never fails the run: the mail
   has gone by now. */
const columnReady = new Set<string>();
export const recordLastFile = async (tenant: any, schedule: any, link: unknown, dbKey = "", log: { warn(...a: any[]): void } = console): Promise<boolean> => {
    const fileId = link instanceof ReportLink ? link.fileId : "";
    if (!fileId || !FILE_ID.test(fileId) || !tenant || schedule?.id === undefined || schedule?.id === null) return false;
    try {
        if (!dbKey || !columnReady.has(dbKey)) {
            const [rows]: any = await tenant.query(
                "SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'report_schedules' AND column_name = 'last_file_id'",
            );
            if (!Number(rows?.[0]?.n)) await tenant.query("ALTER TABLE `report_schedules` ADD COLUMN `last_file_id` VARCHAR(64) NULL");
            if (dbKey) columnReady.add(dbKey);
        }
        await tenant.query("UPDATE `report_schedules` SET `last_file_id` = ? WHERE `id` = ?", { replacements: [fileId, schedule.id] });
        return true;
    } catch (error: any) {
        log.warn(`[scheduled-report] ${MARKER} the file id could not be noted on schedule ${schedule?.uuid || schedule?.id}: ${String(error?.message || error).slice(0, 200)}`);
        return false;
    }
};

/* ---------------------------------------------------------------- reading the file back */

const refuse = (res: any, status: number, message: string) =>
    res.status(status).json({ success: false, error: { message, service: "MEDIA" } });

export interface GuardDeps {
    scopeOf?: (auth: any) => Promise<{ level?: string } | null | undefined>;
    http?: Http;
    env?: Env;
}

/* GET /api/media/:uuid/reports/:file_name, after AuthMiddleware and RequirePermission("reports.action.call"). */
export const makeReportFileGuard = (deps: GuardDeps = {}) => async (req: any, res: any): Promise<any> => {
    const env = deps.env || process.env;
    const http = deps.http || defaultHttp;
    const auth = req?.auth || {};
    const pathCompany = String(req?.params?.uuid ?? "").trim();
    const fileName = String(req?.params?.file_name ?? "").trim();
    const callerCompany = String(auth?.company_uuid ?? "").trim();
    if (["guest", "aiBot"].includes(String(auth?.type || "")) || !String(auth?.uuid || "").trim())
        return refuse(res, 403, "Sign in with your own account to open this report.");
    if (!callerCompany || callerCompany !== pathCompany || !COMPANY_ID.test(pathCompany))
        return refuse(res, 403, "That file does not belong to your company.");
    const m = /^(.+)\.csv$/i.exec(fileName);
    if (!m || !FILE_ID.test(m[1])) return refuse(res, 404, "There is no such report file.");
    let level = "";
    try {
        const scopeOf = deps.scopeOf || ((a: any) => require("../ai/AiAccessScope").resolveAiScope(a));
        level = String((await scopeOf(auth))?.level || "");
    } catch {
        level = "";
    }
    if (level !== "company")
        return refuse(res, 403, "This report covers the whole company. Only people who can see all of the company's calls can open it.");
    let signed = "";
    try {
        const r = await http.get(`${mediaApi(env)}/${encodeURIComponent(pathCompany)}/${REPORT_MEDIA_TYPE}/${encodeURIComponent(fileName)}`, { timeout: 30000 });
        signed = String(r?.data?.data?.result?.url || "");
    } catch {
        signed = "";
    }
    if (!signed) return refuse(res, 502, "The report could not be fetched. Try again in a minute.");
    let file: any;
    try {
        file = await http.get(signed, { responseType: "arraybuffer", timeout: 60000, maxContentLength: Infinity, validateStatus: () => true });
    } catch {
        return refuse(res, 502, "The report could not be fetched. Try again in a minute.");
    }
    if (file?.status === 404 || file?.status === 403) return refuse(res, 404, "This report file is no longer available.");
    if (!file || file.status < 200 || file.status >= 300) return refuse(res, 502, "The report could not be fetched. Try again in a minute.");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="scheduled-report-${m[1].slice(0, 8).toLowerCase()}.csv"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).send(Buffer.from(file.data));
};

export const reportFileGuard = makeReportFileGuard();

/* Lets only a company's "reports" folder into the report route; every other type, and the built-in
   /default/ folder, goes on to the routes after it. */
export const onlyReports = (req: any, _res: any, next: (arg?: any) => void) =>
    String(req?.params?.type ?? "").trim() === REPORT_MEDIA_TYPE && String(req?.params?.uuid ?? "").trim() !== "default" ? next() : next("route");
