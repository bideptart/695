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
exports.QueueAlertService = void 0;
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
const database_1 = require("../../config/database");
const Company_1 = __importDefault(require("../../models/Company"));
const User_1 = __importDefault(require("../../models/User"));
const Role_1 = __importDefault(require("../../models/Role"));
const QueueModel_1 = __importDefault(require("../../models/QueueModel"));
const QueueAgentModel_1 = __importDefault(require("../../models/QueueAgentModel"));
const SmsController_1 = require("../../controllers/SmsController");
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const QueueAlertEventRepository_1 = require("../../repositories/QueueAlertEventRepository");
const queueAlertRules_1 = require("./queueAlertRules");
const liveQueueState_1 = require("./liveQueueState");
const QueueAlertEvaluator_1 = require("./QueueAlertEvaluator");
const LONGEST_WINDOW_MINUTES = Math.max(...queueAlertRules_1.QUEUE_ALERT_WINDOWS);
const MAX_ROWS_PER_COMPANY = 20000;
const sqlDate = (d) => d.toISOString().slice(0, 19).replace("T", " ");
class QueueAlertService {
    /* The rules of one tenant, read from the section store's own table. */
    static loadRules(connection) {
        return __awaiter(this, void 0, void 0, function* () {
            const [rows] = yield connection.query("SELECT `settings` FROM `company_settings` WHERE `section` = ? LIMIT 1", { replacements: [queueAlertRules_1.QUEUE_ALERTS_SECTION] });
            const row = Array.isArray(rows) ? rows[0] : null;
            if (!row)
                return { rules: [], found: false };
            let settings = row.settings;
            if (typeof settings === "string") {
                try {
                    settings = JSON.parse(settings);
                }
                catch (e) {
                    settings = {};
                }
            }
            return { rules: (0, queueAlertRules_1.normaliseQueueAlertRules)(settings), found: true };
        });
    }
    /* The queue calls that started inside the longest window. The rule's own
       window is applied in memory, so one query serves all its rules. */
    static loadCallRows(connection, from, to) {
        return __awaiter(this, void 0, void 0, function* () {
            const [rows] = yield connection.query("SELECT `forward_value`, `is_missed`, `waitsec`, `start_stamp` FROM `call_history` " +
                "WHERE `forward_type` = 'QUEUE' AND `start_stamp` >= ? AND `start_stamp` < ? " +
                "ORDER BY `start_stamp` DESC LIMIT ?", { replacements: [sqlDate(from), sqlDate(to), MAX_ROWS_PER_COMPANY] });
            return (Array.isArray(rows) ? rows : []).map((r) => ({
                forward_value: r.forward_value == null ? null : String(r.forward_value),
                is_missed: r.is_missed,
                waitsec: r.waitsec,
                start_stamp: r.start_stamp,
            }));
        });
    }
    static loadQueues(companyUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            /* Inbound queues only: a campaign's calls are not queue calls
               (forward_type CAMPAIGN, not QUEUE) and its agents are not on duty
               for callers. */
            const queues = yield QueueModel_1.default.find({ company_uuid: String(companyUuid), type: { $ne: "CAMPAIGN" } })
                .select("_id name settings")
                .lean();
            const targets = {};
            const names = {};
            const ids = [];
            for (const q of queues || []) {
                const id = String(q._id);
                ids.push(id);
                targets[id] = (0, QueueAlertEvaluator_1.queueTargetFromSettings)(q.settings);
                names[id] = String(q.name || id);
            }
            return { targets, names, ids };
        });
    }
    static loadAgents(queueIds) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!queueIds.length)
                return [];
            return QueueAgentModel_1.default.find({ queue_uuid: { $in: queueIds } })
                .select("name queue_uuid status disconnected_at")
                .lean();
        });
    }
    /* "All admins and supervisors": every active person in the company whose
       role is the administrator role or whose role's name says supervisor. */
    static adminRecipients(companyUuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const users = yield User_1.default.findAll({
                attributes: ["uuid", "first_name", "last_name", "email", "phone", "role", "role_uuid"],
                where: { company_uuid: String(companyUuid), status: "ACTIVE" },
                include: [{ model: Role_1.default, as: "role_data", required: false, attributes: ["name"] }],
            });
            const out = [];
            for (const u of users || []) {
                const plain = (u === null || u === void 0 ? void 0 : u.get) ? u.get({ plain: true }) : u;
                const role = String((plain === null || plain === void 0 ? void 0 : plain.role) || "").toUpperCase();
                const roleName = String(((_a = plain === null || plain === void 0 ? void 0 : plain.role_data) === null || _a === void 0 ? void 0 : _a.name) || "").toLowerCase();
                const isAdmin = role === "ADMIN";
                const isSupervisor = /supervisor/.test(roleName) || role === "SUPERVISOR";
                if (!isAdmin && !isSupervisor)
                    continue;
                if (!(plain === null || plain === void 0 ? void 0 : plain.email) && !(plain === null || plain === void 0 ? void 0 : plain.phone))
                    continue;
                out.push({
                    email: (plain === null || plain === void 0 ? void 0 : plain.email) || null,
                    phone: (plain === null || plain === void 0 ? void 0 : plain.phone) || null,
                    name: [plain === null || plain === void 0 ? void 0 : plain.first_name, plain === null || plain === void 0 ? void 0 : plain.last_name].filter(Boolean).join(" ") || "Administrator",
                });
            }
            return out;
        });
    }
    static resolveRecipients(companyUuid, rule, cache) {
        return __awaiter(this, void 0, void 0, function* () {
            if (rule.recipients.mode === "custom") {
                const list = rule.recipients.emails.map((email) => ({ email, phone: null, name: email }));
                if (rule.channel.sms) {
                    rule.recipients.phones.forEach((phone) => list.push({ email: null, phone, name: phone }));
                }
                return list;
            }
            if (!cache.admins)
                cache.admins = yield this.adminRecipients(companyUuid);
            return cache.admins;
        });
    }
    /* One call per recipient through the same path every other alert email
       takes (brand sender, provider from the company's website settings).
       template:false, so the body is sent as written. */
    static deliver(companyUuid, rule, recipient, mail) {
        return __awaiter(this, void 0, void 0, function* () {
            const wantEmail = rule.channel.email && Boolean(recipient.email);
            const wantSms = rule.channel.sms && Boolean(recipient.phone);
            if (!wantEmail && !wantSms)
                return { email: false, sms: false };
            const payload = {
                type: "queue_alert",
                email_notification: wantEmail
                    ? { subject: mail.subject, body: mail.body, template: false, data: { name: recipient.name } }
                    : null,
                socket_notification: null,
                sms_notification: wantSms
                    ? { service_type: "DIDWW", data: { to: recipient.phone, body: `${mail.subject}. ${mail.text}`.slice(0, 450) } }
                    : null,
            };
            const result = yield SmsController_1.SmsController.sendNotification(payload, recipient.email || "", null, null, companyUuid);
            const ok = (channel) => {
                if (!Array.isArray(result))
                    return true;
                const hit = result.find((item) => (item === null || item === void 0 ? void 0 : item.channel) === channel);
                return hit ? Boolean(hit.result) : true;
            };
            return { email: wantEmail && ok("email"), sms: wantSms && ok("sms") };
        });
    }
    /* MCM_LIVE_QUEUE_V1: the switch is asked once per run, and only if some
       company has a "right now" rule. The one list serves every company - a
       caller carries its queue id, and the rule's scope picks its own out. */
    static liveCallers(snapshot) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!snapshot.loaded) {
                snapshot.loaded = true;
                snapshot.callers = yield (0, liveQueueState_1.readLiveQueueState)();
                if (snapshot.callers === null) {
                    console.warn("CRON:- queueMetricAlerts: the switch could not be asked who is waiting; 'right now' rules read as not measured this run");
                }
            }
            return snapshot.callers;
        });
    }
    static runForCompany(company_1, now_1, summary_1) {
        return __awaiter(this, arguments, void 0, function* (company, now, summary, snapshot = { loaded: false, callers: null }) {
            var _a;
            let connection = null;
            try {
                connection = (0, database_1.tenantDb)(company.db_name);
                const { rules, found } = yield this.loadRules(connection);
                const enabled = rules.filter((r) => r.enabled);
                if (!found || !enabled.length)
                    return;
                summary.companies_with_rules += 1;
                summary.rules += enabled.length;
                const windowTo = now;
                const longestFrom = new Date(now.getTime() - LONGEST_WINDOW_MINUTES * 60 * 1000);
                const [rows, queues, lastByRule] = yield Promise.all([
                    this.loadCallRows(connection, longestFrom, windowTo),
                    this.loadQueues(company.uuid),
                    QueueAlertEventRepository_1.QueueAlertEventRepository.latestByRule(company.uuid),
                ]);
                const needsAgents = enabled.some((r) => r.metric === "agents_on_duty");
                const agents = needsAgents ? yield this.loadAgents(queues.ids) : [];
                const needsLive = enabled.some((r) => (0, queueAlertRules_1.isLiveQueueMetric)(r.metric));
                const callers = needsLive ? yield this.liveCallers(snapshot) : null;
                const recipientCache = {};
                let portalUrl = null;
                try {
                    const base = yield CommonHelper_1.default.getWebsiteUrl(company.uuid);
                    portalUrl = base ? `${String(base).replace(/\/$/, "")}/performance` : null;
                }
                catch (e) {
                    portalUrl = null;
                }
                for (const rule of enabled) {
                    const windowFrom = new Date(now.getTime() - rule.window_minutes * 60 * 1000);
                    const inWindow = rows.filter((r) => {
                        const t = r.start_stamp ? new Date(r.start_stamp).getTime() : NaN;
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
                    if (!scope.length)
                        continue;
                    const metrics = (0, QueueAlertEvaluator_1.computeQueueMetrics)(inWindow, queues.targets, scope);
                    const onDuty = rule.metric === "agents_on_duty" ? (0, QueueAlertEvaluator_1.countAgentsOnDuty)(agents, scope) : 0;
                    /* Null when the switch could not be asked: the evaluator then
                       answers "not measured" rather than judging on a zero. */
                    const live = (0, queueAlertRules_1.isLiveQueueMetric)(rule.metric) && callers ? (0, liveQueueState_1.liveQueueReading)(callers, scope, now) : null;
                    const decision = (0, QueueAlertEvaluator_1.evaluateQueueAlertRule)(rule, metrics, onDuty, lastByRule[rule.id] || null, now, live);
                    if (decision.breached)
                        summary.breached += 1;
                    if (!decision.notify && !decision.recovered)
                        continue;
                    /* On the history row an empty list means "all queues". */
                    const scopeForRow = explicit ? scope : [];
                    const queueNames = scopeForRow.map((id) => queues.names[id] || id);
                    const common = {
                        company_uuid: company.uuid,
                        rule_id: rule.id,
                        rule_name: rule.name || (0, queueAlertRules_1.describeQueueAlertRule)(rule),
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
                        window_from: ((_a = (0, queueAlertRules_1.metricDefinition)(rule.metric)) === null || _a === void 0 ? void 0 : _a.needs_calls) === false ? null : windowFrom,
                        window_to: windowTo,
                        evaluated_at: now,
                        channel: { email: rule.channel.email, sms: rule.channel.sms },
                    };
                    if (decision.recovered) {
                        summary.recovered += 1;
                        yield QueueAlertEventRepository_1.QueueAlertEventRepository.record(Object.assign(Object.assign({}, common), { status: "recovered", recipients: [], email_sent: 0, sms_sent: 0, delivery_error: null, message: `Back within limits: ${decision.value_text}.` }));
                        continue;
                    }
                    const mail = (0, QueueAlertEvaluator_1.queueAlertEmail)({ rule, decision, queueNames, windowFrom, windowTo, companyName: company.name, portalUrl });
                    const recipients = yield this.resolveRecipients(company.uuid, rule, recipientCache);
                    let emailSent = 0;
                    let smsSent = 0;
                    let deliveryError = null;
                    for (const recipient of recipients) {
                        try {
                            const sent = yield this.deliver(company.uuid, rule, recipient, mail);
                            if (sent.email)
                                emailSent += 1;
                            if (sent.sms)
                                smsSent += 1;
                        }
                        catch (error) {
                            deliveryError = String((error === null || error === void 0 ? void 0 : error.message) || error).slice(0, 300);
                            console.error(`CRON:- queueMetricAlerts delivery failed [${company.db_name}] rule ${rule.id} to ${/*MCM_LOG_REDACTION_V1*/ ((value) => { try { const mask = require("../../helpers/requestLogRedaction").maskContact; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(recipient.email || recipient.phone)}: ${deliveryError}`);
                        }
                    }
                    /* MCM_ALERT_WEBHOOK (10.8): the same breach to the rule's webhook, as JSON. */
                    const webhookUrl = String((rule === null || rule === void 0 ? void 0 : rule.webhook_url) || "").trim();
                    if (webhookUrl) {
                        try {
                            const res = yield fetch(webhookUrl, {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                signal: AbortSignal.timeout(8000),
                                body: JSON.stringify({ event: "queue-alert", status: "breached", rule: { id: rule.id, name: rule.name, metric: rule.metric, operator: rule.operator, threshold: rule.threshold, window_minutes: rule.window_minutes }, value: decision.value, value_text: decision.value_text, queues: queueNames, window_from: windowFrom, window_to: windowTo, company: company.name, text: (mail && (mail.subject || mail.text)) || "", at: new Date().toISOString() }),
                            });
                            if (!res.ok)
                                deliveryError = `webhook answered ${res.status}`;
                        }
                        catch (error) {
                            deliveryError = "webhook: " + String((error === null || error === void 0 ? void 0 : error.message) || error).slice(0, 200);
                        }
                    }
                    if (!recipients.length && !webhookUrl)
                        deliveryError = "No recipients: nobody with an administrator or supervisor role has an email address.";
                    summary.notified += 1;
                    yield QueueAlertEventRepository_1.QueueAlertEventRepository.record(Object.assign(Object.assign({}, common), { status: "breached", recipients: recipients.map((r) => r.email || r.phone || "").filter(Boolean), email_sent: emailSent, sms_sent: smsSent, delivery_error: deliveryError, message: mail.text }));
                }
            }
            catch (error) {
                const message = String((error === null || error === void 0 ? void 0 : error.message) || error);
                /* A tenant with no company_settings table yet, or an unreachable
                   database, is skipped quietly - it has no rules to run. */
                if (!/doesn't exist|Unknown database/i.test(message)) {
                    summary.failed += 1;
                    summary.failures.push({ company: company.db_name, error: message.slice(0, 300) });
                    console.error(`CRON:- queueMetricAlerts tenant error [${company.db_name}]: ${message}`);
                }
            }
            finally {
                try {
                    yield (connection === null || connection === void 0 ? void 0 : connection.close());
                }
                catch (e) {
                    /* already gone */
                }
            }
        });
    }
    /* Cron entry point. */
    static runQueueMetricAlerts() {
        return __awaiter(this, arguments, void 0, function* (now = new Date()) {
            const summary = {
                companies: 0,
                companies_with_rules: 0,
                rules: 0,
                breached: 0,
                notified: 0,
                recovered: 0,
                failed: 0,
                failures: [],
            };
            const companies = yield Company_1.default.findAll({
                attributes: ["uuid", "name", "db_name"],
                where: { db_status: 1 },
                raw: true,
            });
            const snapshot = { loaded: false, callers: null };
            for (const company of companies || []) {
                if (!(company === null || company === void 0 ? void 0 : company.db_name) || !(company === null || company === void 0 ? void 0 : company.uuid))
                    continue;
                summary.companies += 1;
                yield this.runForCompany(company, now, summary, snapshot);
            }
            return summary;
        });
    }
}
exports.QueueAlertService = QueueAlertService;
/*MCM_LOG_REDACTION_CUT b06d44a05efd*/
