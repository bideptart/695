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

import { Response } from "express";
import BaseController from "../BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import { TenantApiError, TenantApiService } from "@/services/TenantApiService";
import { RequireWorkdayPermission } from "@/middlewares/WorkdayPermissionGuard";
import {
    IReportSchedule,
    REPORT_ENDPOINTS,
    computeNextRun,
    isAgentReportType,
} from "@/services/ScheduledReportService";

const BASE = "report/schedules";

/* THE AGENT-DAY REPORTS ("agent-day", "agent-breaks") carry other people's
   days. Scheduling one to be mailed is `reports.agents.schedule` (the owner
   by default; a custom role's tree box can grant it) - the same decision the
   duty routes make, run here because the answer depends on the report type,
   which is in the body on create/update and on the stored row for run-now,
   toggle and delete. Types this person may not schedule are left out of the
   list the screen offers, so the refusal is a missing option, not an error
   after filling in a form. */
const agentScheduleGuard = RequireWorkdayPermission("reports.agents.schedule");

type GateAnswer = { ok: true } | { ok: false; status: number; body: any };

const mayScheduleAgentReports = (req: IRequest): Promise<GateAnswer> =>
    new Promise((resolve) => {
        const res: any = {
            status(code: number) {
                return { json: (body: any) => resolve({ ok: false, status: code, body }) };
            },
        };
        Promise.resolve(agentScheduleGuard(req, res, () => resolve({ ok: true }))).catch((error: any) =>
            resolve({ ok: false, status: 403, body: { success: false, message: error?.message || "Not allowed" } }),
        );
    });

/* The stored row's report type, for the routes that only carry a uuid. An
   unreadable row answers "" and the pass-through below reports the same
   failure properly. */
const storedReportType = async (req: IRequest, uuid: string): Promise<string> => {
    const { db_name } = req.auth as IAuth;
    try {
        const current = await TenantApiService.callTenantApi(db_name, `${BASE}/get`, "POST", { uuid }, req?.auth);
        return String(current?.data?.data?.result?.report_type ?? "");
    } catch {
        return "";
    }
};

/* Refuses, with the guard's own answer, when the type is an agent report and
   the caller lacks the right; otherwise null. */
const refuseAgentSchedule = async (req: IRequest, reportType: string): Promise<{ status: number; body: any } | null> => {
    if (!isAgentReportType(reportType)) return null;
    const answer = await mayScheduleAgentReports(req);
    return answer.ok ? null : answer;
};

/* The report types a schedule may use, with a label for the screen. Derived from
   the cron's own map so the two cannot disagree. */
const REPORT_LABELS: Record<string, string> = {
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

const passThrough = async (
    req: IRequest,
    res: Response,
    endpoint: string,
    body: any,
): Promise<Response> => {
    const { db_name } = req.auth as IAuth;
    try {
        const tenantApiResponse = await TenantApiService.callTenantApi(
            db_name,
            `${BASE}/${endpoint}`,
            "POST",
            body,
            req?.auth,
        );
        return res.status(200).json(tenantApiResponse.data);
    } catch (error) {
        if (error instanceof TenantApiError) {
            return res.status(error.statusCode).json({
                message: error.message,
                service: error?.service,
            });
        }
        return res.status(500).json({ message: "Something went wrong" });
    }
};

/* Everything a save needs settled before tenant-api sees it. Throws a plain
   message the screen can show as-is. */
const prepare = (req: IRequest): any => {
    const body = req.body || {};
    const reportType = String(body?.report_type || "").trim();
    if (!REPORT_ENDPOINTS[reportType]) {
        throw new Error(
            `"${reportType || "(none)"}" is not a report that can be scheduled`,
        );
    }

    const auth = req.auth as IAuth;
    const draft = {
        name: String(body?.name || "").trim(),
        report_type: reportType,
        filters: body?.filters ?? {},
        frequency: String(body?.frequency || "daily").trim().toLowerCase(),
        send_hour: Number(body?.send_hour ?? 7),
        send_day: body?.send_day ?? null,
        timezone: String(body?.timezone || "UTC").trim() || "UTC",
        recipients: body?.recipients ?? [],
        format: "csv",
        enabled: body?.enabled === undefined ? true : Boolean(body.enabled),
    };

    return {
        ...draft,
        ...(body?.uuid ? { uuid: String(body.uuid) } : {}),
        /* A schedule that is off has nothing to compute; it gets a next run when
           somebody switches it on. */
        next_run_at: draft.enabled ? computeNextRun(draft as unknown as IReportSchedule) : null,
        created_by_name: [auth?.first_name, auth?.last_name].filter(Boolean).join(" ").trim(),
    };
};

export default class TenantReportScheduleController extends BaseController {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor") continue;
            const fn = (this as any)[name];
            if (typeof fn === "function") (this as any)[name] = fn.bind(this);
        }
    }

    /* The screen asks what it may schedule rather than carrying its own list,
       so adding a report type is one line in ScheduledReportService. */
    public async types(req: IRequest, res: Response) {
        const agentReports = (await mayScheduleAgentReports(req)).ok;
        return res.status(200).json({
            success: true,
            data: {
                result: Object.keys(REPORT_ENDPOINTS)
                    .filter((key) => agentReports || !isAgentReportType(key))
                    .map((key) => ({
                        value: key,
                        label: REPORT_LABELS[key] || key,
                    })),
            },
        });
    }

    public async list(req: IRequest, res: Response) {
        return passThrough(req, res, "list", {});
    }

    public async get(req: IRequest, res: Response) {
        return passThrough(req, res, "get", { uuid: req.body?.uuid });
    }

    public async create(req: IRequest, res: Response) {
        let body: any;
        try {
            body = prepare(req);
        } catch (error: any) {
            return res.status(400).json({ message: error?.message || "That schedule is not valid" });
        }
        const refused = await refuseAgentSchedule(req, body.report_type);
        if (refused) return res.status(refused.status).json(refused.body);
        return passThrough(req, res, "create", body);
    }

    public async update(req: IRequest, res: Response) {
        let body: any;
        try {
            body = prepare(req);
        } catch (error: any) {
            return res.status(400).json({ message: error?.message || "That schedule is not valid" });
        }
        if (!body.uuid) return res.status(400).json({ message: "Which schedule?" });
        /* Both the type it is being changed to and the type it was. */
        const refused =
            (await refuseAgentSchedule(req, body.report_type)) ||
            (await refuseAgentSchedule(req, await storedReportType(req, body.uuid)));
        if (refused) return res.status(refused.status).json(refused.body);
        return passThrough(req, res, "update", body);
    }

    /* Switching a schedule back on needs a fresh next run, which means knowing
       what it is set to - so this reads the row before it writes. */
    public async toggle(req: IRequest, res: Response) {
        const { db_name } = req.auth as IAuth;
        const uuid = String(req.body?.uuid || "").trim();
        if (!uuid) return res.status(400).json({ message: "Which schedule?" });
        const enabled = Boolean(req.body?.enabled);
        const refused = await refuseAgentSchedule(req, await storedReportType(req, uuid));
        if (refused) return res.status(refused.status).json(refused.body);

        let nextRunAt: Date | null = null;
        if (enabled) {
            try {
                const current = await TenantApiService.callTenantApi(
                    db_name,
                    `${BASE}/get`,
                    "POST",
                    { uuid },
                    req?.auth,
                );
                const row = current?.data?.data?.result;
                if (row) nextRunAt = computeNextRun(row as IReportSchedule);
            } catch (error) {
                /* If the row cannot be read the toggle below will report the same
                   failure properly; nothing is gained by guessing a time here. */
                nextRunAt = null;
            }
        }

        return passThrough(req, res, "toggle", { uuid, enabled, next_run_at: nextRunAt });
    }

    public async remove(req: IRequest, res: Response) {
        const uuid = String(req.body?.uuid || "").trim();
        if (!uuid) return res.status(400).json({ message: "Which schedule?" });
        const refused = await refuseAgentSchedule(req, await storedReportType(req, uuid));
        if (refused) return res.status(refused.status).json(refused.body);
        return passThrough(req, res, "delete", { uuid });
    }

    /* "Send it to me now" marks the row due for the next cron pass; for an
       agent report that is the same right as scheduling it. */
    public async runNow(req: IRequest, res: Response) {
        const uuid = String(req.body?.uuid || "").trim();
        if (!uuid) return res.status(400).json({ message: "Which schedule?" });
        const refused = await refuseAgentSchedule(req, await storedReportType(req, uuid));
        if (refused) return res.status(refused.status).json(refused.body);
        return passThrough(req, res, "run-now", { uuid });
    }
}
