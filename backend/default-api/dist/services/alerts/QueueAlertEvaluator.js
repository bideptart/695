"use strict";
/* The arithmetic behind queue metric alerts.
 *
 * Pure functions over plain rows, so the cron's decisions can be tested
 * without a database. The cron (QueueAlertService) fetches the rows and
 * hands them here; nothing in this file talks to anything.
 *
 * Formula (the same one the queue report uses, so an alert and the report
 * never disagree):
 *   answered            = is_missed = 0
 *   abandoned           = is_missed = 1 with waitsec at or beyond the queue's
 *                         short-abandon floor; a shorter wait (or no wait
 *                         recorded) is a short abandon and is set aside
 *   answered in target  = answered with waitsec recorded and <= the queue's
 *                         target seconds
 *   service level %     = answered in target / (answered + abandoned)
 *   abandon %           = abandoned / (answered + abandoned)
 *   ASA                 = mean waitsec of answered calls with a wait recorded
 * Everything is summed across the queues in scope first and divided once;
 * percentages are never averaged.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.queueAlertEmail = exports.evaluateQueueAlertRule = exports.inCooldown = exports.compareMetric = exports.countAgentsOnDuty = exports.computeQueueMetrics = exports.queueTargetFromSettings = exports.DEFAULT_QUEUE_TARGET = void 0;
const queueAlertRules_1 = require("./queueAlertRules");
exports.DEFAULT_QUEUE_TARGET = { target_seconds: 20, short_abandon_seconds: 5 };
/* Read a per-queue target out of the queue's settings, with the platform
   fallback for a queue that has none, has it switched off, or has nonsense. */
const queueTargetFromSettings = (settings) => {
    let parsed = settings;
    if (typeof parsed === "string") {
        try {
            parsed = JSON.parse(parsed || "{}");
        }
        catch (e) {
            parsed = {};
        }
    }
    const afterCall = (parsed === null || parsed === void 0 ? void 0 : parsed.after_call) || {};
    const level = afterCall === null || afterCall === void 0 ? void 0 : afterCall.service_level;
    const seconds = Number(level === null || level === void 0 ? void 0 : level.seconds);
    const target_seconds = (level === null || level === void 0 ? void 0 : level.enabled) && Number.isFinite(seconds) && seconds > 0
        ? Math.min(600, Math.round(seconds))
        : exports.DEFAULT_QUEUE_TARGET.target_seconds;
    const floor = Number(afterCall === null || afterCall === void 0 ? void 0 : afterCall.short_abandon_seconds);
    const short_abandon_seconds = Number.isFinite(floor) && floor >= 0
        ? Math.min(60, Math.round(floor))
        : exports.DEFAULT_QUEUE_TARGET.short_abandon_seconds;
    return { target_seconds, short_abandon_seconds };
};
exports.queueTargetFromSettings = queueTargetFromSettings;
const emptyTotals = () => ({
    offered: 0,
    answered: 0,
    abandoned: 0,
    short_abandoned: 0,
    answered_within_target: 0,
    wait_total_seconds: 0,
    wait_samples: 0,
    service_level_percent: null,
    abandon_percent: null,
    asa_seconds: null,
});
const waitOf = (row) => {
    if (row.waitsec === null || row.waitsec === undefined || row.waitsec === "")
        return null;
    const n = Number(row.waitsec);
    return Number.isFinite(n) && n >= 0 ? n : null;
};
const finish = (t) => {
    const denominator = t.answered + t.abandoned;
    t.offered = denominator;
    t.service_level_percent = denominator > 0 ? Math.round((t.answered_within_target / denominator) * 1000) / 10 : null;
    t.abandon_percent = denominator > 0 ? Math.round((t.abandoned / denominator) * 1000) / 10 : null;
    t.asa_seconds = t.wait_samples > 0 ? Math.round((t.wait_total_seconds / t.wait_samples) * 10) / 10 : null;
    return t;
};
/**
 * Sum the calls of the queues in scope and compute the three call metrics.
 *
 * @param rows        call_history rows with forward_type QUEUE inside the window
 * @param targets     queue uuid -> its target; a queue missing here gets the default
 * @param queueUuids  the rule's scope; empty means every queue in `rows`
 */
const computeQueueMetrics = (rows, targets, queueUuids = []) => {
    var _a;
    const scope = queueUuids.length ? new Set(queueUuids.map(String)) : null;
    const totals = emptyTotals();
    for (const row of rows || []) {
        const queue = String((_a = row === null || row === void 0 ? void 0 : row.forward_value) !== null && _a !== void 0 ? _a : "");
        if (scope && !scope.has(queue))
            continue;
        const target = targets[queue] || exports.DEFAULT_QUEUE_TARGET;
        const missed = Number(row.is_missed) === 1 || row.is_missed === true;
        const wait = waitOf(row);
        if (missed) {
            if ((wait !== null && wait !== void 0 ? wait : 0) < target.short_abandon_seconds) {
                totals.short_abandoned += 1;
            }
            else {
                totals.abandoned += 1;
            }
            continue;
        }
        totals.answered += 1;
        if (wait !== null) {
            totals.wait_total_seconds += wait;
            totals.wait_samples += 1;
            if (wait <= target.target_seconds)
                totals.answered_within_target += 1;
        }
    }
    return finish(totals);
};
exports.computeQueueMetrics = computeQueueMetrics;
/* Distinct people on duty on the queues in scope: status Available and not
   sitting in a disconnect grace window. One person on three queues is one
   person. Status is compared lower-cased because both "On Break" and "On
   break" exist in the data. */
const countAgentsOnDuty = (agents, queueUuids = []) => {
    var _a, _b, _c, _d;
    const scope = queueUuids.length ? new Set(queueUuids.map(String)) : null;
    const people = new Set();
    for (const agent of agents || []) {
        const queue = String((_a = agent === null || agent === void 0 ? void 0 : agent.queue_uuid) !== null && _a !== void 0 ? _a : "");
        if (scope && !scope.has(queue))
            continue;
        if (String((_b = agent === null || agent === void 0 ? void 0 : agent.status) !== null && _b !== void 0 ? _b : "").trim().toLowerCase() !== "available")
            continue;
        if (Number((_c = agent === null || agent === void 0 ? void 0 : agent.disconnected_at) !== null && _c !== void 0 ? _c : 0) > 0)
            continue;
        people.add(String((_d = agent === null || agent === void 0 ? void 0 : agent.name) !== null && _d !== void 0 ? _d : "").trim() || `row:${queue}`);
    }
    return people.size;
};
exports.countAgentsOnDuty = countAgentsOnDuty;
const compareMetric = (operator, value, threshold) => {
    switch (operator) {
        case "<": return value < threshold;
        case "<=": return value <= threshold;
        case ">": return value > threshold;
        case ">=": return value >= threshold;
        default: return false;
    }
};
exports.compareMetric = compareMetric;
const toMillis = (value) => {
    if (!value)
        return 0;
    const t = value instanceof Date ? value.getTime() : new Date(value).getTime();
    return Number.isFinite(t) ? t : 0;
};
/* Sent already for this breach, and the rule's own window has not passed
   since? Then this reading is the same breach, not a new one. */
const inCooldown = (lastEvent, windowMinutes, now) => {
    if (!lastEvent || lastEvent.status !== "breached")
        return false;
    const since = now.getTime() - toMillis(lastEvent.evaluated_at);
    return since >= 0 && since < windowMinutes * 60 * 1000;
};
exports.inCooldown = inCooldown;
/**
 * Judge one rule against one reading.
 *
 * @param metrics    the call totals for the rule's queues over its window
 * @param agentsOnDuty  the people count for the rule's queues
 * @param lastEvent  the most recent history row for this rule, if any
 * @param live       MCM_LIVE_QUEUE_V1: what the switch holds for the rule's
 *                   queues right now; null when the switch could not be asked
 *                   (the rule then reads "not measured", never "0 waiting")
 */
const evaluateQueueAlertRule = (rule, metrics, agentsOnDuty, lastEvent, now, live = null) => {
    const def = (0, queueAlertRules_1.metricDefinition)(rule.metric);
    const base = {
        rule_id: rule.id,
        metric: rule.metric,
        offered: metrics.offered,
        recovered: false,
        notify: false,
        breached: false,
    };
    if (!rule.enabled) {
        return Object.assign(Object.assign({}, base), { value: null, value_text: "no data", reason: "disabled" });
    }
    if (!def || !def.evaluated) {
        return Object.assign(Object.assign({}, base), { value: null, value_text: "no data", reason: "not_measured" });
    }
    let value = null;
    if (rule.metric === "agents_on_duty") {
        value = agentsOnDuty;
    }
    else if ((0, queueAlertRules_1.isLiveQueueMetric)(rule.metric)) {
        /* No reading means the switch could not be asked this time round.
           Say so; a breach stays open until a real reading comes back. */
        if (!live) {
            return Object.assign(Object.assign({}, base), { value: null, value_text: "no data", reason: "not_measured" });
        }
        value = rule.metric === "waiting" ? live.waiting : live.longest_wait_seconds;
    }
    else {
        /* Too few calls to judge: say nothing either way. A breach stays
           open until a reading with enough calls comes back within limits. */
        if (metrics.offered < Math.max(1, rule.min_calls || 1)) {
            return Object.assign(Object.assign({}, base), { value: null, value_text: "no data", reason: "not_enough_calls" });
        }
        if (rule.metric === "service_level_percent")
            value = metrics.service_level_percent;
        else if (rule.metric === "abandon_percent")
            value = metrics.abandon_percent;
        else if (rule.metric === "asa_seconds")
            value = metrics.asa_seconds;
    }
    const value_text = (0, queueAlertRules_1.formatQueueAlertValue)(rule.metric, value);
    if (value === null) {
        return Object.assign(Object.assign({}, base), { value, value_text, reason: "not_enough_calls" });
    }
    const breached = (0, exports.compareMetric)(rule.operator, value, rule.threshold);
    if (!breached) {
        return Object.assign(Object.assign({}, base), { value,
            value_text, breached: false, reason: "within_limits", recovered: (lastEvent === null || lastEvent === void 0 ? void 0 : lastEvent.status) === "breached" });
    }
    if ((0, exports.inCooldown)(lastEvent, rule.window_minutes, now)) {
        return Object.assign(Object.assign({}, base), { value, value_text, breached: true, reason: "cooldown" });
    }
    return Object.assign(Object.assign({}, base), { value, value_text, breached: true, reason: "breached", notify: true });
};
exports.evaluateQueueAlertRule = evaluateQueueAlertRule;
/* The plain-English body of the email. HTML because that is what the mail
   path sends; no template so no template file has to exist anywhere. */
const queueAlertEmail = (params) => {
    const { rule, decision, queueNames, windowFrom, windowTo, companyName, portalUrl } = params;
    const def = (0, queueAlertRules_1.metricDefinition)(rule.metric);
    const scope = queueNames.length ? queueNames.join(", ") : "all queues";
    const when = `${windowFrom.toISOString().slice(11, 16)}–${windowTo.toISOString().slice(11, 16)} UTC`;
    const measured = `${(def === null || def === void 0 ? void 0 : def.label) || rule.metric} is ${decision.value_text}`;
    const limit = `the rule fires when it is ${rule.operator} ${(0, queueAlertRules_1.formatQueueAlertValue)(rule.metric, rule.threshold)}`;
    const subject = `Queue alert: ${rule.name}`;
    /* Agents on duty and the two "right now" metrics are a reading at one
       moment, not a window of calls. */
    const momentary = def ? !def.needs_calls : rule.metric === "agents_on_duty";
    const text = [
        `${measured} on ${scope}.`,
        momentary
            ? `Checked at ${windowTo.toISOString().slice(11, 16)} UTC; ${limit}.`
            : `Measured over the last ${rule.window_minutes} minutes (${when}, ${decision.offered} call${decision.offered === 1 ? "" : "s"}); ${limit}.`,
        `You will not get another email for this rule until at least ${rule.window_minutes} minutes have passed.`,
    ].join(" ");
    const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const body = `<p><strong>${escape(measured)}</strong> on ${escape(scope)}${companyName ? ` (${escape(companyName)})` : ""}.</p>` +
        `<p>${escape(momentary
            ? `Checked at ${windowTo.toISOString().slice(11, 16)} UTC. The rule fires when it is ${rule.operator} ${(0, queueAlertRules_1.formatQueueAlertValue)(rule.metric, rule.threshold)}.`
            : `Measured over the last ${rule.window_minutes} minutes (${when}, ${decision.offered} call${decision.offered === 1 ? "" : "s"}). The rule fires when it is ${rule.operator} ${(0, queueAlertRules_1.formatQueueAlertValue)(rule.metric, rule.threshold)}.`)}</p>` +
        (portalUrl ? `<p><a href="${escape(portalUrl)}">Open the performance page</a></p>` : "") +
        `<p style="color:#666;font-size:12px">You will not get another email for this rule until at least ${rule.window_minutes} minutes have passed. Rules are managed under Admin settings &rsaquo; Company &rsaquo; Alerts.</p>`;
    return { subject, body, text };
};
exports.queueAlertEmail = queueAlertEmail;
