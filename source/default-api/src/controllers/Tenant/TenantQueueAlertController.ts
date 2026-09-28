/* Queue metric alert rules and their history, for the company's own admins.
 *
 * Reached by the browser as `/api/tenant/queue-alerts/{rules|save|history}`.
 *
 * The rules are a company settings section (`queue_alerts`), so reading and
 * saving go through tenant-api's section store like every other company
 * setting: a version on every save, a history row, a 409 when somebody else
 * saved first. What this adds on the way through is the validator - a rule
 * the cron cannot run is refused where it is written, not discovered at
 * midnight - and a merge, so keys in the section this release does not know
 * about survive a save.
 *
 * The role string is the gate for saving: tenant-api refuses any role but
 * ADMIN on a section save, and this says so before the round trip.
 */
import { Response } from "express";
import BaseController from "../BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import { TenantApiError, TenantApiService } from "@/services/TenantApiService";
import { QueueAlertEventRepository } from "@/repositories/QueueAlertEventRepository";
import {
    QUEUE_ALERTS_SECTION,
    QUEUE_ALERT_METRICS,
    QUEUE_ALERT_OPERATORS,
    QUEUE_ALERT_WINDOWS,
    mergeQueueAlertSection,
    normaliseQueueAlertRules,
} from "@/services/alerts/queueAlertRules";
import { queueAlertHistoryQuery, queueAlertRulesUpdate } from "@/validators/QueueAlertValidator";

const SETTINGS_BASE = "user/company-settings";

const unwrapSection = (payload: any): { settings: any; version: number | null } => {
    const result = payload?.data?.result ?? payload?.result ?? payload?.data ?? payload;
    let settings = result?.settings;
    if (typeof settings === "string") {
        try {
            settings = JSON.parse(settings);
        } catch (e) {
            settings = {};
        }
    }
    const version = Number(result?.version);
    return { settings: settings || {}, version: Number.isFinite(version) ? version : null };
};

export default class TenantQueueAlertController extends BaseController {
    private async readSection(auth: IAuth): Promise<{ settings: any; version: number | null }> {
        try {
            const response = await TenantApiService.callTenantApi(auth.db_name, `${SETTINGS_BASE}/get`, "POST", { section: QUEUE_ALERTS_SECTION }, auth);
            return unwrapSection(response?.data);
        } catch (error: any) {
            /* No row yet is the normal first state, not an error. */
            if (error instanceof TenantApiError && error.statusCode === 404) {
                return { settings: {}, version: null };
            }
            throw error;
        }
    }

    /* The catalogue the screen builds its form from, plus the saved rules. */
    public rules = async (req: IRequest, res: Response): Promise<any> => {
        const auth = req.auth as IAuth;
        const section = await this.readSection(auth);
        return this.sendSuccess(res, "Success", {
            section: QUEUE_ALERTS_SECTION,
            version: section.version,
            rules: normaliseQueueAlertRules(section.settings),
            catalog: {
                metrics: QUEUE_ALERT_METRICS,
                operators: QUEUE_ALERT_OPERATORS,
                windows: QUEUE_ALERT_WINDOWS,
                sms_costs_credits: true,
            },
        });
    };

    public save = async (req: IRequest, res: Response): Promise<any> => {
        const auth = req.auth as IAuth;
        if (String(auth?.role || "").toUpperCase() !== "ADMIN") {
            return res.status(403).json({ message: "Only an administrator can change alert rules." });
        }
        const { error, value } = queueAlertRulesUpdate.validate(req.body || {});
        if (error) {
            return res.status(422).json({
                message: error.details?.[0]?.message || "The rules could not be saved.",
                errors: error.details?.map((d) => d.message),
            });
        }
        const rules = normaliseQueueAlertRules({ rules: value.rules });
        const current = await this.readSection(auth);
        const settings = mergeQueueAlertSection(current.settings, rules);
        const body: any = { section: QUEUE_ALERTS_SECTION, settings };
        if (typeof value.version === "number") body.version = value.version;
        try {
            const response = await TenantApiService.callTenantApi(auth.db_name, `${SETTINGS_BASE}/save`, "POST", body, auth);
            const saved = unwrapSection(response?.data);
            return this.sendSuccess(res, "Alert rules saved", {
                section: QUEUE_ALERTS_SECTION,
                version: saved.version ?? (typeof current.version === "number" ? current.version + 1 : 1),
                rules,
            });
        } catch (err: any) {
            if (err instanceof TenantApiError) {
                return res.status(err.statusCode).json({ message: err.message, service: err?.service });
            }
            throw err;
        }
    };

    public history = async (req: IRequest, res: Response): Promise<any> => {
        const auth = req.auth as IAuth;
        const { value } = queueAlertHistoryQuery.validate(req.body || {});
        const rows = await QueueAlertEventRepository.recent(auth.company_uuid, value?.limit ?? 50, value?.rule_id || null);
        return this.sendSuccess(res, "Success", {
            rows: (rows || []).map((row: any) => ({
                uuid: String(row._id),
                rule_id: row.rule_id,
                rule_name: row.rule_name,
                metric: row.metric,
                operator: row.operator,
                threshold: row.threshold,
                window_minutes: row.window_minutes,
                queue_names: row.queue_names || [],
                status: row.status,
                value: row.value,
                value_text: row.value_text,
                offered: row.offered,
                window_from: row.window_from,
                window_to: row.window_to,
                evaluated_at: row.evaluated_at,
                recipients: row.recipients || [],
                channel: row.channel || { email: true, sms: false },
                email_sent: row.email_sent || 0,
                sms_sent: row.sms_sent || 0,
                delivery_error: row.delivery_error || null,
                message: row.message || "",
            })),
        });
    };
}
