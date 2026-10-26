import axios from "axios";
import { tenantDb } from "@/config/database";
import { v4 as uuidv4 } from "uuid";
import Company from "@/models/Company";
import { sendEmail } from "@/helpers/emailHelper";
import { CampaignApiService } from "@/services/CampaignApiService";
import { sendPreAssignedUrl, mediaUrl } from "@/helpers/mediaHelper";
import { TenantApiService } from "@/services/TenantApiService";
import {
    IReportSchedule,
    computeNextRun,
    periodFor,
    toCsv,
} from "@/helpers/reportSchedule";
import {
    REPORT_ENDPOINTS,
    ScheduledReportDeps,
    isAgentReportType,
    runDue,
} from "@/services/scheduledReportCore";

export { computeNextRun, periodFor, toCsv, REPORT_ENDPOINTS, isAgentReportType };
export type { IReportSchedule };

/**
 * Scheduled reports: the cron entry.
 *
 * A company says "email me the queue report every Monday at 7". This runs from
 * default-api's cron, which is the only service with one, and reads each
 * tenant's own `report_schedules` table.
 *
 * Everything that is DECIDED - which service produces a report type, what the
 * request carries, what the mail says, how a failure is recorded, that one
 * company never stops the next - lives in services/scheduledReportCore.ts
 * behind a `deps` object, and is proven in tests/scheduledReport.test.ts with
 * nothing sent. This file is only the wiring of those deps to the real
 * database, services and mailer.
 */

/* Uploads the CSV and returns a link to it. */
const storeCsv = async (companyUuid: string, filename: string, csv: string): Promise<string> => {
    const presigned = await sendPreAssignedUrl({
        uuid: companyUuid,
        type: "reports",
        filename,
        contentType: "text/csv",
    });
    const putUrl = presigned?.url || presigned?.data?.url || presigned?.preassignedUrl;
    if (!putUrl) throw new Error("media-api returned no upload URL");

    await axios.put(putUrl, csv, { headers: { "Content-Type": "text/csv" } });

    const read = await mediaUrl({ uuid: companyUuid, type: "reports", filename });
    return read?.url || read?.data?.url || "";
};

export const liveDeps = (): ScheduledReportDeps => ({
    listCompanies: async () => (await Company.findAll({ attributes: ["uuid", "db_name"], raw: true })) as any,
    openTenant: (dbName: string) => {
        const connection = tenantDb(dbName);
        return {
            query: (sql: string, options?: { replacements?: any[] }) => connection.query(sql, options as any),
            close: () => connection.close(),
        };
    },
    callCampaignApi: (endpoint, method, body, identity) => CampaignApiService.callCampaignApi(endpoint, method, body, identity),
    callTenantApi: (dbName, endpoint, method, body, identity) => TenantApiService.callTenantApi(dbName, endpoint, method, body, identity),
    /*MCM_REPORT_MAIL_V1 the CSV goes to media-api POST /api/v1/upload/url as type "reports" (private, random name); the answer is the sign-in link */
    storeCsv: (companyUuid: string, fileName: string, csv: string) => require("./analytics/McmReportMailV1").storeReportCsv(companyUuid, fileName, csv) as Promise<string>,
    sendEmail: (mail) => sendEmail(mail as any),
    fileSuffix: () => uuidv4().slice(0, 8),
});

export const runDueScheduledReports = async (): Promise<void> => {
    await runDue(liveDeps());
};
