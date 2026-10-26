/* Scheduled reports without a database, a service or a mailer: what a run
   sends and to whom, that the agent-day reports go to campaign-api as the
   schedule's own company and nobody else's, that a failure is written on
   the row and the next company still runs, and when the next run is.
   Run: npx ts-node -r tsconfig-paths/register --transpile-only tests/scheduledReport.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
    buildReportRequest,
    companyIdentity,
    describeMail,
    isAgentReportType,
    recipientsOf,
    rowsFromTenantResponse,
    runDue,
    type ScheduledReportDeps,
} from "../src/services/scheduledReportCore";
import { computeNextRun, periodFor, toCsv, type IReportSchedule } from "../src/helpers/reportSchedule";

const A = { uuid: "co-a", db_name: "mcm_a" };
const B = { uuid: "co-b", db_name: "mcm_b" };
const NOW = new Date("2026-09-10T03:00:00Z");

const schedule = (over: Partial<IReportSchedule> = {}): IReportSchedule => ({
    id: 1, uuid: "s-1", name: "Agent day", report_type: "agent-day", filters: "{}", frequency: "daily",
    send_hour: 7, send_day: null, timezone: "Asia/Kolkata", recipients: '["ops@example.com"]', format: "csv", ...over,
});

test("agent-day goes to campaign-api as the company, flat, in the schedule's zone", () => {
    const r = buildReportRequest(schedule(), A, NOW);
    assert.equal(r.service, "campaign");
    assert.equal(r.endpoint, "queue/agent-day/summary");
    assert.equal(r.body.flat, true);
    assert.equal(r.body.timezone, "Asia/Kolkata");
    assert.equal(r.body.from_date, "2026-09-09 03:00:00");
    assert.equal(r.body.to_date, "2026-09-10 03:00:00");
    assert.deepEqual(r.identity, { company_uuid: "co-a", role: "ADMIN", first_name: "Scheduled", last_name: "Report", db_name: "mcm_a", userId: "scheduled-report" });
});

test("agent-breaks carries the allowances filter and a filter zone wins over the schedule's", () => {
    const r = buildReportRequest(schedule({ report_type: "agent-breaks", filters: { allowances: { lunch: 30 }, timezone: "Europe/London" }, frequency: "weekly" }), B, NOW);
    assert.equal(r.endpoint, "queue/agent-day/breaks");
    assert.deepEqual(r.body.allowances, { lunch: 30 });
    assert.equal(r.body.timezone, "Europe/London");
    assert.equal(r.body.from_date, "2026-09-03 03:00:00");
    assert.equal(r.identity.company_uuid, "co-b");
    assert.equal(r.identity.db_name, "mcm_b");
});

test("a tenant-api report keeps its page/limit shape and the plain identity", () => {
    const r = buildReportRequest(schedule({ report_type: "call-history", frequency: "monthly" }), A, NOW);
    assert.equal(r.service, "tenant");
    assert.equal(r.endpoint, "report/call-history");
    assert.equal(r.body.page, 1);
    assert.equal(r.body.limit, 10000);
    assert.equal(r.body.from_date, "2026-08-10 03:00:00");
    assert.deepEqual(r.identity, companyIdentity(A));
    assert.throws(() => buildReportRequest(schedule({ report_type: "payroll" }), A, NOW), /unknown report type/);
});

test("which types are agent reports; recipients and rows are read from either shape", () => {
    assert.equal(isAgentReportType("agent-day"), true);
    assert.equal(isAgentReportType("agent-breaks"), true);
    assert.equal(isAgentReportType("call-history"), false);
    assert.equal(isAgentReportType(""), false);
    assert.deepEqual(recipientsOf(schedule({ recipients: '["a@x.com"," b@x.com ",""]' })), ["a@x.com", "b@x.com"]);
    assert.deepEqual(recipientsOf(schedule({ recipients: ["c@x.com"] })), ["c@x.com"]);
    assert.deepEqual(recipientsOf(schedule({ recipients: "not json" })), []);
    assert.deepEqual(rowsFromTenantResponse({ data: { result: { rows: [1] } } }), [1]);
    assert.deepEqual(rowsFromTenantResponse({ data: { rows: [2] } }), [2]);
    assert.deepEqual(rowsFromTenantResponse({ data: {} }), []);
});

test("the mail says what it covers and links the file; no rows says so", () => {
    /*MCM_REPORT_MAIL_V1 the mail links only the Analytics sign-in page; a file URL or a row count is never in it */
    const link = "https://695.example.test/analytics/library/scheduled?file=0b3e1c5a-2f4d-4c6b-8a9e-1d2c3b4a5f60";
    const m = describeMail(schedule(), { from: "2026-09-09 03:00:00", to: "2026-09-10 03:00:00" }, 0, link);
    assert.equal(m.subject, "Agent day — 2026-09-09 to 2026-09-10");
    assert.ok(m.body.includes(`href="${link}"`) && m.body.includes("sign in") && !m.body.includes("rows"));
    const raw = describeMail(schedule(), { from: "2026-09-09", to: "2026-09-10" }, 1, "https://f/x.csv");
    assert.ok(!raw.body.includes("https://f/x.csv") && raw.body.includes("Scheduled &amp; exports"));
    const named = describeMail(schedule({ name: "<b>Ops</b>" }), { from: "2026-09-09", to: "2026-09-10" }, 1, "");
    assert.ok(named.body.includes("&lt;b&gt;Ops&lt;/b&gt;") && !named.body.includes("<b>Ops"));
});

/* A fake of everything outside: records every call, sends nothing. */
const fakeDeps = (plan: Record<string, { due: any[]; missing?: boolean }>, fail: string[] = []) => {
    const calls: any = { campaign: [], tenant: [], mail: [], stored: [], queries: [] as any[], closed: [] as string[] };
    const deps: ScheduledReportDeps = {
        listCompanies: async () => Object.keys(plan).map((db) => ({ uuid: `co-${db}`, db_name: db })),
        openTenant: (db) => ({
            query: async (sql, options) => {
                calls.queries.push({ db, sql, replacements: options?.replacements });
                if (plan[db]?.missing) throw new Error(`Table 'x.report_schedules' doesn't exist`);
                if (sql.startsWith("SELECT")) return [plan[db].due];
                return [{}, {}];
            },
            close: async () => { calls.closed.push(db); },
        }),
        callCampaignApi: async (endpoint, method, body, identity) => {
            calls.campaign.push({ endpoint, method, body, identity });
            if (fail.includes(identity.company_uuid)) throw new Error("campaign-api said no");
            return { data: { data: { rows: [{ Agent: "Asha", "Signed in": "8:00:00" }, { Agent: "Priya, P", "Signed in": "7:00:00" }] } } };
        },
        callTenantApi: async (db, endpoint, method, body, identity) => {
            calls.tenant.push({ db, endpoint, method, body, identity });
            return { data: { data: { result: { rows: [{ a: 1 }] } } } };
        },
        storeCsv: async (companyUuid, fileName, csv) => { calls.stored.push({ companyUuid, fileName, csv }); return `https://files/${companyUuid}/${fileName}`; },
        sendEmail: async (mail) => { calls.mail.push(mail); },
        now: () => NOW,
        fileSuffix: () => "abcd1234",
        log: { error: () => undefined },
    };
    return { deps, calls };
};

test("runDue: each company's agent-day report is asked for as that company, mailed to its recipients, and recorded", async () => {
    const { deps, calls } = fakeDeps({
        mcm_a: { due: [schedule({ id: 11, uuid: "s-a", recipients: '["a1@x.com","a2@x.com"]' })] },
        mcm_b: { due: [schedule({ id: 22, uuid: "s-b", report_type: "call-history", timezone: "Europe/London", recipients: '["b@x.com"]' })] },
        mcm_c: { due: [], missing: true },
    });
    const outcome = await runDue(deps);
    assert.deepEqual(outcome, { ran: 2, failed: 0, skipped: 1 });
    /* company A's campaign call carries A and only A */
    assert.equal(calls.campaign.length, 1);
    assert.equal(calls.campaign[0].identity.company_uuid, "co-mcm_a");
    assert.equal(calls.campaign[0].identity.db_name, "mcm_a");
    assert.equal(calls.campaign[0].body.flat, true);
    assert.ok(!JSON.stringify(calls.campaign).includes("mcm_b"), "nothing of company B in company A's request");
    /* company B's tenant call is B's */
    assert.equal(calls.tenant.length, 1);
    assert.equal(calls.tenant[0].db, "mcm_b");
    assert.equal(calls.tenant[0].identity.company_uuid, "co-mcm_b");
    /* the CSV of A quotes the comma and lands under A */
    assert.equal(calls.stored[0].companyUuid, "co-mcm_a");
    assert.equal(calls.stored[0].fileName, "agent-day-2026-09-09-to-2026-09-10-abcd1234.csv");
    assert.equal(calls.stored[0].csv, 'Agent,Signed in\nAsha,8:00:00\n"Priya, P",7:00:00');
    /* mail: two to A's people, one to B's; nothing crossed */
    assert.deepEqual(calls.mail.map((m: any) => m.email), ["a1@x.com", "a2@x.com", "b@x.com"]);
    /*MCM_REPORT_MAIL_V1 the mail carries no row data and no row count */
    assert.ok(!calls.mail[0].body.includes("Asha") && !/\b2 rows\b/.test(calls.mail[0].body) && calls.mail[0].body.includes("is ready"));
    /* the ok row is written with the next run in the schedule's zone (07:00 Kolkata = 01:30Z) */
    const okA = calls.queries.find((q: any) => q.db === "mcm_a" && q.sql.includes("'ok'"));
    assert.ok(okA, "A's row records ok");
    assert.equal(okA.replacements[0].toISOString(), "2026-09-11T01:30:00.000Z");
    assert.equal(okA.replacements[1], 11);
    /* every tenant handle is closed, the missing one included */
    assert.deepEqual(calls.closed.sort(), ["mcm_a", "mcm_b", "mcm_c"]);
});

test("runDue: one company's failure is written on its row and the next company still runs; nothing is mailed for it", async () => {
    const { deps, calls } = fakeDeps({
        mcm_a: { due: [schedule({ id: 11, uuid: "s-a" })] },
        mcm_b: { due: [schedule({ id: 22, uuid: "s-b", recipients: '["b@x.com"]' })] },
    }, ["co-mcm_a"]);
    const outcome = await runDue(deps);
    assert.deepEqual(outcome, { ran: 1, failed: 1, skipped: 0 });
    const failedA = calls.queries.find((q: any) => q.db === "mcm_a" && q.sql.includes("'failed'"));
    assert.ok(failedA);
    assert.equal(failedA.replacements[0], "campaign-api said no");
    assert.equal(failedA.replacements[2], 11);
    assert.deepEqual(calls.mail.map((m: any) => m.email), ["b@x.com"]);
    assert.equal(calls.stored.length, 1);
});

test("runDue: no recipients is a recorded failure, not a silent success; a company without a database is skipped", async () => {
    const { deps, calls } = fakeDeps({ mcm_a: { due: [schedule({ id: 5, uuid: "s-a", recipients: "[]" })] } });
    (deps as any).listCompanies = async () => [{ uuid: "co-none", db_name: "" }, { uuid: "co-mcm_a", db_name: "mcm_a" }];
    const outcome = await runDue(deps);
    assert.deepEqual(outcome, { ran: 0, failed: 1, skipped: 1 });
    assert.equal(calls.mail.length, 0);
    const failed = calls.queries.find((q: any) => q.sql.includes("'failed'"));
    assert.equal(failed.replacements[0], "no recipients");
});

/*MCM_REPORT_MAIL_V1 a stored report: the mail has the sign-in link, the row notes the file id, nothing of the rows is mailed */
test("runDue: the stored report is linked by its id only and the id is noted on the row", async () => {
    const { ReportLink } = require("../src/services/analytics/McmReportMailV1");
    const { deps, calls } = fakeDeps({ mcm_a: { due: [schedule({ id: 11, uuid: "s-a" })] } });
    const id = "0b3e1c5a-2f4d-4c6b-8a9e-1d2c3b4a5f60";
    const href = `https://695.example.test/analytics/library/scheduled?file=${id}`;
    (deps as any).storeCsv = async () => new ReportLink(id, href);
    const outcome = await runDue(deps);
    assert.deepEqual(outcome, { ran: 1, failed: 0, skipped: 0 });
    assert.ok(calls.mail[0].body.includes(`href="${href}"`) && !calls.mail[0].body.includes("Asha") && !calls.mail[0].body.includes("8:00:00"));
    const noted = calls.queries.find((q: any) => q.sql.includes("last_file_id") && q.sql.startsWith("UPDATE"));
    assert.ok(noted, "the file id is noted on the schedule row");
    assert.deepEqual(noted.replacements, [id, 11]);
});

test("computeNextRun: daily, weekly and monthly land on the company's wall clock", () => {
    const from = new Date("2026-09-09T03:00:00Z"); // Wednesday, 08:30 in Kolkata, 23:00 Tuesday in New York
    const inZone = (d: Date, tz: string) => {
        const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour12: false, weekday: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" })
            .formatToParts(d).reduce((a: any, x) => ((a[x.type] = x.value), a), {});
        return `${p.weekday} ${p.day} ${p.hour}:${p.minute}`;
    };
    /* 07:00 Kolkata has passed today (it is 08:30 there), so tomorrow */
    assert.equal(inZone(computeNextRun(schedule({ frequency: "daily", send_hour: 7, timezone: "Asia/Kolkata" }), from), "Asia/Kolkata"), "Thu 10 07:00");
    /* 07:00 New York is still ahead (it is 23:00 Tuesday there), so today */
    assert.equal(inZone(computeNextRun(schedule({ frequency: "daily", send_hour: 7, timezone: "America/New_York" }), from), "America/New_York"), "Wed 09 07:00");
    assert.equal(inZone(computeNextRun(schedule({ frequency: "weekly", send_day: 1, send_hour: 9, timezone: "Europe/London" }), from), "Europe/London"), "Mon 14 09:00");
    assert.equal(inZone(computeNextRun(schedule({ frequency: "monthly", send_day: 28, send_hour: 6, timezone: "Australia/Sydney" }), from), "Australia/Sydney"), "Mon 28 06:00");
    /* the period is derived from now, never stored */
    assert.equal(periodFor("weekly", from).from, "2026-09-02 03:00:00");
    assert.equal(toCsv([{ a: 'say "hi"', b: null }]), 'a,b\n"say ""hi""",');
});
