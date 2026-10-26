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

import { IReportSchedule, computeNextRun, periodFor, toCsv } from "@/helpers/reportSchedule";

/* report_type -> the endpoint that produces it. "campaign:" means campaign-api
   (it holds the duty history); anything else is tenant-api. A string map
   rather than an enum so adding a report is one line here, not a migration. */
export const REPORT_ENDPOINTS: Record<string, string> = {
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

export const CAMPAIGN_PREFIX = "campaign:";

/* The agent-day reports: scheduling one needs reports.agents.schedule. */
export const isAgentReportType = (reportType: unknown): boolean =>
    String(REPORT_ENDPOINTS[String(reportType ?? "")] ?? "").startsWith(CAMPAIGN_PREFIX);

export interface CompanyRow {
    uuid: string;
    db_name: string;
}

/* The cron has no signed-in person. It reports for the whole company, so it
   presents itself as that company with an admin's reach - and ONLY that
   company: the identity is built from the company row the schedule was read
   from, never from anything inside the schedule. */
export const companyIdentity = (company: CompanyRow) => ({
    company_uuid: company.uuid,
    role: "ADMIN" as const,
    first_name: "Scheduled",
    last_name: "Report",
});

export const parseJson = (value: unknown, fallback: any): any => {
    if (typeof value !== "string") return value ?? fallback;
    try {
        return JSON.parse(value || "") ?? fallback;
    } catch {
        return fallback;
    }
};

export interface ReportRequest {
    service: "campaign" | "tenant";
    endpoint: string;
    body: Record<string, any>;
    identity: Record<string, any>;
    period: { from: string; to: string };
}

/* Everything one run sends, decided up front so a test can read it. */
export const buildReportRequest = (schedule: IReportSchedule, company: CompanyRow, now: Date = new Date()): ReportRequest => {
    const endpoint = REPORT_ENDPOINTS[schedule.report_type];
    if (!endpoint) throw new Error(`unknown report type "${schedule.report_type}"`);
    const period = periodFor(schedule.frequency, now);
    const filters = parseJson(schedule.filters, {}) || {};
    const identity = companyIdentity(company);
    if (endpoint.startsWith(CAMPAIGN_PREFIX)) {
        return {
            service: "campaign",
            endpoint: endpoint.slice(CAMPAIGN_PREFIX.length),
            /* Agent-day rows are flattened server-side so the CSV reads in
               plain English; the days are cut in the schedule's own zone. */
            body: {
                ...filters,
                from_date: period.from,
                to_date: period.to,
                timezone: filters?.timezone || schedule.timezone || "UTC",
                flat: true,
            },
            identity: { ...identity, db_name: company.db_name, userId: "scheduled-report" },
            period,
        };
    }
    return {
        service: "tenant",
        endpoint,
        body: { ...filters, from_date: period.from, to_date: period.to, page: 1, limit: 10000 },
        identity,
        period,
    };
};

export const rowsFromTenantResponse = (payload: any): any[] => {
    /* tenant-api answers { data: { result: { rows } } }; campaign-api { data: { rows } }. */
    const holder = payload?.data?.result ?? payload?.result ?? payload?.data ?? payload;
    if (Array.isArray(holder)) return holder;
    if (Array.isArray(holder?.rows)) return holder.rows;
    return [];
};

export const recipientsOf = (schedule: IReportSchedule): string[] => {
    const list = parseJson(schedule.recipients, []);
    return Array.isArray(list) ? list.map((r) => String(r ?? "").trim()).filter(Boolean) : [];
};

export const csvFileName = (schedule: IReportSchedule, period: { from: string; to: string }, suffix: string): string =>
    `${schedule.report_type}-${period.from.slice(0, 10)}-to-${period.to.slice(0, 10)}-${suffix}.csv`;

export const describeMail = (
    schedule: IReportSchedule,
    period: { from: string; to: string },
    rowCount: number,
    link: string,
): { subject: string; body: string } => {
    /*MCM_REPORT_MAIL_V1 the mail says the report is ready and links to Analytics (sign-in); it carries no call data */
    return require("./analytics/McmReportMailV1").describeReadyMail(schedule, period, link);
    const subject = `${schedule.name} — ${period.from.slice(0, 10)} to ${period.to.slice(0, 10)}`;
    const body =
        `<p>Your scheduled report <strong>${schedule.name}</strong> is ready.</p>` +
        `<p>It covers ${period.from.slice(0, 10)} to ${period.to.slice(0, 10)} and contains ` +
        `${rowCount} row${rowCount === 1 ? "" : "s"}.</p>` +
        (link
            ? `<p><a href="${link}">Download the CSV</a></p>`
            : `<p>The file could not be linked. Please open the report in the portal.</p>`) +
        (rowCount ? "" : "<p>There was no activity in this period.</p>");
    return { subject, body };
};

/* What the service hands in. Each is one real thing outside this file. */
export interface TenantHandle {
    query(sql: string, options?: { replacements?: any[] }): Promise<any>;
    close(): Promise<void>;
}

export interface ScheduledReportDeps {
    listCompanies(): Promise<CompanyRow[]>;
    openTenant(dbName: string): TenantHandle;
    callCampaignApi(endpoint: string, method: string, body: any, identity: any): Promise<any>;
    callTenantApi(dbName: string, endpoint: string, method: string, body: any, identity: any): Promise<any>;
    storeCsv(companyUuid: string, fileName: string, csv: string): Promise<string>;
    sendEmail(mail: { email: string; subject: string; body: string }): Promise<any>;
    now?: () => Date;
    fileSuffix?: () => string;
    log?: { error(...args: any[]): void };
}

const SELECT_DUE =
    "SELECT * FROM `report_schedules` WHERE `enabled` = 1 AND `next_run_at` IS NOT NULL AND `next_run_at` <= UTC_TIMESTAMP() LIMIT 50";
const RECORD_OK =
    "UPDATE `report_schedules` SET `last_run_at` = NOW(), `last_status` = 'ok', `last_error` = NULL, `next_run_at` = ? WHERE `id` = ?";
const RECORD_FAILED =
    "UPDATE `report_schedules` SET `last_run_at` = NOW(), `last_status` = 'failed', `last_error` = ?, `next_run_at` = ? WHERE `id` = ?";

export const runOne = async (
    company: CompanyRow,
    schedule: IReportSchedule,
    tenant: TenantHandle,
    deps: ScheduledReportDeps,
): Promise<{ rows: number; recipients: number }> => {
    const now = deps.now ? deps.now() : new Date();
    const request = buildReportRequest(schedule, company, now);
    const response =
        request.service === "campaign"
            ? await deps.callCampaignApi(request.endpoint, "POST", request.body, request.identity)
            : await deps.callTenantApi(company.db_name, request.endpoint, "POST", request.body, request.identity);

    const rows = rowsFromTenantResponse(response?.data);
    const csv = toCsv(rows);
    const fileName = csvFileName(schedule, request.period, deps.fileSuffix ? deps.fileSuffix() : String(Date.now()));
    const link = await deps.storeCsv(company.uuid, fileName, csv);

    const recipients = recipientsOf(schedule);
    if (!recipients.length) throw new Error("no recipients");

    const mail = describeMail(schedule, request.period, rows.length, link);
    for (const email of recipients) {
        await deps.sendEmail({ email, ...mail });
    }
    /* MCM_WEBHOOK (10.9): the same result to a webhook when the schedule names one.
       A delivery failure goes in the log, never marks the run failed: the mail went. */
    const webhookUrl = String((schedule as any)?.webhook_url || "").trim();
    if (webhookUrl) {
        try {
            const res = await fetch(webhookUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                signal: AbortSignal.timeout(8000),
                body: JSON.stringify({ event: "scheduled-report", schedule: { uuid: schedule.uuid, name: schedule.name, report_type: schedule.report_type }, period: request.period, rows: rows.length, csv_url: link, company_uuid: company.uuid, sent_at: new Date().toISOString() }),
            });
            if (!res.ok) console.warn(`[scheduled-report] webhook ${webhookUrl} answered ${res.status}`);
        } catch (e: any) {
            console.warn(`[scheduled-report] webhook ${webhookUrl} failed:`, e?.message || e);
        }
    }

    await tenant.query(RECORD_OK, { replacements: [computeNextRun(schedule, now), schedule.id] });
    /*MCM_REPORT_MAIL_V1 report_schedules.last_file_id = the file of this send */ await require("./analytics/McmReportMailV1").recordLastFile(tenant, schedule, link, company.db_name);
    return { rows: rows.length, recipients: recipients.length };
};

/* Cron body. One company's failure must never stop the rest, so every
   schedule is isolated and its error recorded on its own row - a person can
   see why their report stopped arriving without reading a server log. */
export const runDue = async (deps: ScheduledReportDeps): Promise<{ ran: number; failed: number; skipped: number }> => {
    const log = deps.log || console;
    const now = deps.now ? deps.now() : new Date();
    const outcome = { ran: 0, failed: 0, skipped: 0 };
    const companies = await deps.listCompanies();

    for (const company of companies) {
        if (!company?.db_name) {
            outcome.skipped += 1;
            continue;
        }
        let tenant: TenantHandle | null = null;
        try {
            tenant = deps.openTenant(company.db_name);
            const [due]: any = await tenant.query(SELECT_DUE);

            for (const schedule of due || []) {
                try {
                    await runOne(company, schedule, tenant, deps);
                    outcome.ran += 1;
                } catch (error: any) {
                    outcome.failed += 1;
                    const reason = String(error?.message || error).slice(0, 500);
                    log.error(`scheduledReport failed [${company.db_name}] ${schedule.uuid}:`, reason);
                    await tenant.query(RECORD_FAILED, { replacements: [reason, computeNextRun(schedule, now), schedule.id] });
                }
            }
        } catch (error: any) {
            /* A tenant with no such table yet, or an unreachable database, is
               skipped quietly - it is not this cron's job to report on schema. */
            outcome.skipped += 1;
            if (!/doesn't exist|Unknown database/i.test(String(error?.message || ""))) {
                log.error(`scheduledReport tenant error [${company.db_name}]:`, error?.message || error);
            }
        } finally {
            try {
                await tenant?.close();
            } catch {
                /* already gone */
            }
        }
    }
    return outcome;
};
