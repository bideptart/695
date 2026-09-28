/* Queue metric alerts: the cron side.
 *
 * Every five minutes (app.ts, the 2-59/5 schedule), for each company that has
 * rules in its `queue_alerts` section: read the queue calls of the last hour
 * from the tenant's call_history, the company's queues from Mongo (for the
 * per-queue target and the names), the agent rows from Mongo (for who is on
 * duty), judge every enabled rule with QueueAlertEvaluator, and for each new
 * breach send one email per recipient and write one history row. A reading
 * that ends a breach writes a "recovered" row and sends nothing.
 *
 * Reads only: the tenant database is opened read-only in intent (SELECT), the
 * rules are read straight from the company_settings table the section store
 * keeps, and nothing here writes to MySQL. The only writes are Mongo rows in
 * queue_alert_events and the mail itself.
 *
 * Shape borrowed from ScheduledReportService: one company's failure never
 * stops the rest; a tenant with no table yet is skipped quietly.
 */
import { tenantDb } from "@/config/database";
import Company from "@/models/Company";
import User from "@/models/User";
import Role from "@/models/Role";
import QueueModel from "@/models/QueueModel";
import QueueAgentModel from "@/models/QueueAgentModel";
import { SmsController } from "@/controllers/SmsController";
import CommonHelper from "@/helpers/CommonHelper";
import { QueueAlertEventRepository } from "@/repositories/QueueAlertEventRepository";
import {
    QUEUE_ALERTS_SECTION,
    QUEUE_ALERT_WINDOWS,
    QueueAlertRule,
    describeQueueAlertRule,
    isLiveQueueMetric,
    metricDefinition,
    normaliseQueueAlertRules,
} from "./queueAlertRules";
import { WaitingCaller, liveQueueReading, readLiveQueueState } from "./liveQueueState";
import {
    QueueCallRow,
    QueueTarget,
    computeQueueMetrics,
    countAgentsOnDuty,
    evaluateQueueAlertRule,
    queueAlertEmail,
    queueTargetFromSettings,
} from "./QueueAlertEvaluator";

const LONGEST_WINDOW_MINUTES = Math.max(...QUEUE_ALERT_WINDOWS);
const MAX_ROWS_PER_COMPANY = 20000;

export interface QueueAlertRecipient {
    email: string | null;
    phone: string | null;
    name: string;
}

/* MCM_LIVE_QUEUE_V1: one reading of the switch shared by every company in a
   run. `loaded` false = not asked yet; `callers` null after loading = the
   switch could not be asked. */
export interface LiveQueueSnapshot {
    loaded: boolean;
    callers: WaitingCaller[] | null;
}

export interface QueueAlertRunSummary {
    companies: number;
    companies_with_rules: number;
    rules: number;
    breached: number;
    notified: number;
    recovered: number;
    failed: number;
    failures: { company: string; error: string }[];
}

const sqlDate = (d: Date): string => d.toISOString().slice(0, 19).replace("T", " ");

export class QueueAlertService {
    /* The rules of one tenant, read from the section store's own table. */
    public static async loadRules(connection: any): Promise<{ rules: QueueAlertRule[]; found: boolean }> {
        const [rows]: any = await connection.query(
            "SELECT `settings` FROM `company_settings` WHERE `section` = ? LIMIT 1",
            { replacements: [QUEUE_ALERTS_SECTION] },
        );
        const row = Array.isArray(rows) ? rows[0] : null;
        if (!row) return { rules: [], found: false };
        let settings: any = row.settings;
        if (typeof settings === "string") {
            try {
                settings = JSON.parse(settings);
            } catch (e) {
                settings = {};
            }
        }
        return { rules: normaliseQueueAlertRules(settings), found: true };
    }

    /* The queue calls that started inside the longest window. The rule's own
       window is applied in memory, so one query serves all its rules. */
    public static async loadCallRows(connection: any, from: Date, to: Date): Promise<QueueCallRow[]> {
        const [rows]: any = await connection.query(
            "SELECT `forward_value`, `is_missed`, `waitsec`, `start_stamp` FROM `call_history` " +
            "WHERE `forward_type` = 'QUEUE' AND `start_stamp` >= ? AND `start_stamp` < ? " +
            "ORDER BY `start_stamp` DESC LIMIT ?",
            { replacements: [sqlDate(from), sqlDate(to), MAX_ROWS_PER_COMPANY] },
        );
        return (Array.isArray(rows) ? rows : []).map((r: any) => ({
            forward_value: r.forward_value == null ? null : String(r.forward_value),
            is_missed: r.is_missed,
            waitsec: r.waitsec,
            start_stamp: r.start_stamp,
        }));
    }

    public static async loadQueues(companyUuid: string): Promise<{ targets: Record<string, QueueTarget>; names: Record<string, string>; ids: string[] }> {
        /* Inbound queues only: a campaign's calls are not queue calls
           (forward_type CAMPAIGN, not QUEUE) and its agents are not on duty
           for callers. */
        const queues: any[] = await QueueModel.find({ company_uuid: String(companyUuid), type: { $ne: "CAMPAIGN" } })
            .select("_id name settings")
            .lean();
        const targets: Record<string, QueueTarget> = {};
        const names: Record<string, string> = {};
        const ids: string[] = [];
        for (const q of queues || []) {
            const id = String(q._id);
            ids.push(id);
            targets[id] = queueTargetFromSettings(q.settings);
            names[id] = String(q.name || id);
        }
        return { targets, names, ids };
    }

    public static async loadAgents(queueIds: string[]): Promise<any[]> {
        if (!queueIds.length) return [];
        return QueueAgentModel.find({ queue_uuid: { $in: queueIds } })
            .select("name queue_uuid status disconnected_at")
            .lean();
    }

    /* "All admins and supervisors": every active person in the company whose
       role is the administrator role or whose role's name says supervisor. */
    public static async adminRecipients(companyUuid: string): Promise<QueueAlertRecipient[]> {
        const users: any[] = await User.findAll({
            attributes: ["uuid", "first_name", "last_name", "email", "phone", "role", "role_uuid"],
            where: { company_uuid: String(companyUuid), status: "ACTIVE" },
            include: [{ model: Role, as: "role_data", required: false, attributes: ["name"] }],
        });
        const out: QueueAlertRecipient[] = [];
        for (const u of users || []) {
            const plain = u?.get ? u.get({ plain: true }) : u;
            const role = String(plain?.role || "").toUpperCase();
            const roleName = String(plain?.role_data?.name || "").toLowerCase();
            const isAdmin = role === "ADMIN";
            const isSupervisor = /supervisor/.test(roleName) || role === "SUPERVISOR";
            if (!isAdmin && !isSupervisor) continue;
            if (!plain?.email && !plain?.phone) continue;
            out.push({
                email: plain?.email || null,
                phone: plain?.phone || null,
                name: [plain?.first_name, plain?.last_name].filter(Boolean).join(" ") || "Administrator",
            });
        }
        return out;
    }

    public static async resolveRecipients(companyUuid: string, rule: QueueAlertRule, cache: { admins?: QueueAlertRecipient[] }): Promise<QueueAlertRecipient[]> {
        if (rule.recipients.mode === "custom") {
            const list: QueueAlertRecipient[] = rule.recipients.emails.map((email) => ({ email, phone: null, name: email }));
            if (rule.channel.sms) {
                rule.recipients.phones.forEach((phone) => list.push({ email: null, phone, name: phone }));
            }
            return list;
        }
        if (!cache.admins) cache.admins = await this.adminRecipients(companyUuid);
        return cache.admins;
    }

    /* One call per recipient through the same path every other alert email
       takes (brand sender, provider from the company's website settings).
       template:false, so the body is sent as written. */
    public static async deliver(companyUuid: string, rule: QueueAlertRule, recipient: QueueAlertRecipient, mail: { subject: string; body: string; text: string }): Promise<{ email: boolean; sms: boolean }> {
        const wantEmail = rule.channel.email && Boolean(recipient.email);
        const wantSms = rule.channel.sms && Boolean(recipient.phone);
        if (!wantEmail && !wantSms) return { email: false, sms: false };
        const payload: any = {
            type: "queue_alert",
            email_notification: wantEmail
                ? { subject: mail.subject, body: mail.body, template: false, data: { name: recipient.name } }
                : null,
            socket_notification: null,
            sms_notification: wantSms
                ? { service_type: "DIDWW", data: { to: recipient.phone, body: `${mail.subject}. ${mail.text}`.slice(0, 450) } }
                : null,
        };
        const result = await SmsController.sendNotification(payload, recipient.email || "", null, null, companyUuid);
        const ok = (channel: string) => {
            if (!Array.isArray(result)) return true;
            const hit = result.find((item: any) => item?.channel === channel);
            return hit ? Boolean(hit.result) : true;
        };
        return { email: wantEmail && ok("email"), sms: wantSms && ok("sms") };
    }

    /* MCM_LIVE_QUEUE_V1: the switch is asked once per run, and only if some
       company has a "right now" rule. The one list serves every company - a
       caller carries its queue id, and the rule's scope picks its own out. */
    public static async liveCallers(snapshot: LiveQueueSnapshot): Promise<WaitingCaller[] | null> {
        if (!snapshot.loaded) {
            snapshot.loaded = true;
            snapshot.callers = await readLiveQueueState();
            if (snapshot.callers === null) {
                console.warn("CRON:- queueMetricAlerts: the switch could not be asked who is waiting; 'right now' rules read as not measured this run");
            }
        }
        return snapshot.callers;
    }

    public static async runForCompany(
        company: { uuid: string; name?: string | null; db_name: string },
        now: Date,
        summary: QueueAlertRunSummary,
        snapshot: LiveQueueSnapshot = { loaded: false, callers: null },
    ): Promise<void> {
        let connection: any = null;
        try {
            connection = tenantDb(company.db_name);
            const { rules, found } = await this.loadRules(connection);
            const enabled = rules.filter((r) => r.enabled);
            if (!found || !enabled.length) return;
            summary.companies_with_rules += 1;
            summary.rules += enabled.length;

            const windowTo = now;
            const longestFrom = new Date(now.getTime() - LONGEST_WINDOW_MINUTES * 60 * 1000);
            const [rows, queues, lastByRule] = await Promise.all([
                this.loadCallRows(connection, longestFrom, windowTo),
                this.loadQueues(company.uuid),
                QueueAlertEventRepository.latestByRule(company.uuid),
            ]);
            const needsAgents = enabled.some((r) => r.metric === "agents_on_duty");
            const agents = needsAgents ? await this.loadAgents(queues.ids) : [];
            const needsLive = enabled.some((r) => isLiveQueueMetric(r.metric));
            const callers = needsLive ? await this.liveCallers(snapshot) : null;
            const recipientCache: { admins?: QueueAlertRecipient[] } = {};
            let portalUrl: string | null = null;
            try {
                const base = await CommonHelper.getWebsiteUrl(company.uuid);
                portalUrl = base ? `${String(base).replace(/\/$/, "")}/performance` : null;
            } catch (e) {
                portalUrl = null;
            }

            for (const rule of enabled) {
                const windowFrom = new Date(now.getTime() - rule.window_minutes * 60 * 1000);
                const inWindow = rows.filter((r) => {
                    const t = r.start_stamp ? new Date(r.start_stamp as any).getTime() : NaN;
                    return Number.isFinite(t) ? t >= windowFrom.getTime() : true;
                });
                /* The scope is always an explicit list of the company's
                   inbound queues: the rule's own, minus any that no longer
                   exist, or all of them. A campaign's queue rows (the dialer
                   also files its calls as QUEUE) stay out either way, so the
                   call figures and the on-duty count describe the same
                   queues. A rule left with nothing to watch judges nothing. */
                const explicit = rule.queue_uuids.length > 0;
                const scope = explicit ? rule.queue_uuids.filter((id) => queues.ids.includes(id)) : queues.ids;
                if (!scope.length) continue;
                const metrics = computeQueueMetrics(inWindow, queues.targets, scope);
                const onDuty = rule.metric === "agents_on_duty" ? countAgentsOnDuty(agents, scope) : 0;
                /* Null when the switch could not be asked: the evaluator then
                   answers "not measured" rather than judging on a zero. */
                const live = isLiveQueueMetric(rule.metric) && callers ? liveQueueReading(callers, scope, now) : null;
                const decision = evaluateQueueAlertRule(rule, metrics, onDuty, lastByRule[rule.id] || null, now, live);
                if (decision.breached) summary.breached += 1;
                if (!decision.notify && !decision.recovered) continue;

                /* On the history row an empty list means "all queues". */
                const scopeForRow = explicit ? scope : [];
                const queueNames = scopeForRow.map((id) => queues.names[id] || id);
                const common = {
                    company_uuid: company.uuid,
                    rule_id: rule.id,
                    rule_name: rule.name || describeQueueAlertRule(rule),
                    metric: rule.metric,
                    operator: rule.operator,
                    threshold: rule.threshold,
                    window_minutes: rule.window_minutes,
                    queue_uuids: scopeForRow,
                    queue_names: queueNames,
                    value: decision.value,
                    value_text: decision.value_text,
                    offered: decision.offered,
                    /* A momentary reading (people on duty, callers waiting)
                       has no window; the row says when it was checked. */
                    window_from: metricDefinition(rule.metric)?.needs_calls === false ? null : windowFrom,
                    window_to: windowTo,
                    evaluated_at: now,
                    channel: { email: rule.channel.email, sms: rule.channel.sms },
                };

                if (decision.recovered) {
                    summary.recovered += 1;
                    await QueueAlertEventRepository.record({
                        ...common,
                        status: "recovered",
                        recipients: [],
                        email_sent: 0,
                        sms_sent: 0,
                        delivery_error: null,
                        message: `Back within limits: ${decision.value_text}.`,
                    });
                    continue;
                }

                const mail = queueAlertEmail({ rule, decision, queueNames, windowFrom, windowTo, companyName: company.name, portalUrl });
                const recipients = await this.resolveRecipients(company.uuid, rule, recipientCache);
                let emailSent = 0;
                let smsSent = 0;
                let deliveryError: string | null = null;
                for (const recipient of recipients) {
                    try {
                        const sent = await this.deliver(company.uuid, rule, recipient, mail);
                        if (sent.email) emailSent += 1;
                        if (sent.sms) smsSent += 1;
                    } catch (error: any) {
                        deliveryError = String(error?.message || error).slice(0, 300);
                        console.error(`CRON:- queueMetricAlerts delivery failed [${company.db_name}] rule ${rule.id} to ${recipient.email || recipient.phone}: ${deliveryError}`);
                    }
                }
                /* MCM_ALERT_WEBHOOK (10.8): the same breach to the rule's webhook, as JSON. */
                const webhookUrl = String((rule as any)?.webhook_url || "").trim();
                if (webhookUrl) {
                    try {
                        const res = await fetch(webhookUrl, {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            signal: AbortSignal.timeout(8000),
                            body: JSON.stringify({ event: "queue-alert", status: "breached", rule: { id: rule.id, name: rule.name, metric: rule.metric, operator: rule.operator, threshold: rule.threshold, window_minutes: rule.window_minutes }, value: (decision as any).value, value_text: (decision as any).value_text, queues: queueNames, window_from: windowFrom, window_to: windowTo, company: company.name, text: (mail && (mail.subject || mail.text)) || "", at: new Date().toISOString() }),
                        });
                        if (!res.ok) deliveryError = `webhook answered ${res.status}`;
                    } catch (error: any) {
                        deliveryError = "webhook: " + String(error?.message || error).slice(0, 200);
                    }
                }
                if (!recipients.length && !webhookUrl) deliveryError = "No recipients: nobody with an administrator or supervisor role has an email address.";
                summary.notified += 1;
                await QueueAlertEventRepository.record({
                    ...common,
                    status: "breached",
                    recipients: recipients.map((r) => r.email || r.phone || "").filter(Boolean),
                    email_sent: emailSent,
                    sms_sent: smsSent,
                    delivery_error: deliveryError,
                    message: mail.text,
                });
            }
        } catch (error: any) {
            const message = String(error?.message || error);
            /* A tenant with no company_settings table yet, or an unreachable
               database, is skipped quietly - it has no rules to run. */
            if (!/doesn't exist|Unknown database/i.test(message)) {
                summary.failed += 1;
                summary.failures.push({ company: company.db_name, error: message.slice(0, 300) });
                console.error(`CRON:- queueMetricAlerts tenant error [${company.db_name}]: ${message}`);
            }
        } finally {
            try {
                await connection?.close();
            } catch (e) {
                /* already gone */
            }
        }
    }

    /* Cron entry point. */
    public static async runQueueMetricAlerts(now: Date = new Date()): Promise<QueueAlertRunSummary> {
        const summary: QueueAlertRunSummary = {
            companies: 0,
            companies_with_rules: 0,
            rules: 0,
            breached: 0,
            notified: 0,
            recovered: 0,
            failed: 0,
            failures: [],
        };
        const companies: any[] = await Company.findAll({
            attributes: ["uuid", "name", "db_name"],
            where: { db_status: 1 },
            raw: true,
        });
        const snapshot: LiveQueueSnapshot = { loaded: false, callers: null };
        for (const company of companies || []) {
            if (!company?.db_name || !company?.uuid) continue;
            summary.companies += 1;
            await this.runForCompany(company, now, summary, snapshot);
        }
        return summary;
    }
}
