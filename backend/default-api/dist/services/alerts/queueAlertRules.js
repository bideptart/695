"use strict";
/* Queue metric alert rules: the vocabulary and the shape of one rule.
 *
 * Pure. No database, no clock, so it is tested with plain objects and the
 * website's copy of the catalogue can be checked against it.
 *
 * A rule says: "when <metric> is <operator> <threshold> over the last
 * <window> minutes on <these queues>, tell <these people> by <channel>".
 * Rules live in the company settings section `queue_alerts` as
 * `{ schema_version: 1, rules: [...] }`, saved through the section store so
 * they carry a version and a change log like every other company setting.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.mergeQueueAlertSection = exports.normaliseQueueAlertRules = exports.queueAlertRuleId = exports.formatQueueAlertValue = exports.describeQueueAlertRule = exports.isQueueAlertWindow = exports.isQueueAlertOperator = exports.isQueueAlertMetric = exports.metricDefinition = exports.QUEUE_ALERT_MAX_RECIPIENTS = exports.QUEUE_ALERT_MAX_RULES = exports.QUEUE_ALERT_WINDOWS = exports.QUEUE_ALERT_OPERATORS = exports.QUEUE_ALERT_METRIC_KEYS = exports.isLiveQueueMetric = exports.LIVE_QUEUE_METRICS = exports.QUEUE_ALERT_METRICS = exports.QUEUE_ALERTS_SECTION = void 0;
exports.QUEUE_ALERTS_SECTION = "queue_alerts";
exports.QUEUE_ALERT_METRICS = [
    { key: "service_level_percent", label: "Service level", unit: "percent", default_operator: "<", default_threshold: 80, evaluated: true, needs_calls: true },
    { key: "abandon_percent", label: "Abandon rate", unit: "percent", default_operator: ">", default_threshold: 10, evaluated: true, needs_calls: true },
    { key: "asa_seconds", label: "Average speed of answer", unit: "seconds", default_operator: ">", default_threshold: 60, evaluated: true, needs_calls: true },
    { key: "agents_on_duty", label: "Agents on duty", unit: "people", default_operator: "<", default_threshold: 1, evaluated: true, needs_calls: false },
    { key: "longest_wait_seconds", label: "Longest wait right now", unit: "seconds", default_operator: ">", default_threshold: 120, evaluated: true, needs_calls: false },
    { key: "waiting", label: "Calls waiting right now", unit: "calls", default_operator: ">", default_threshold: 5, evaluated: true, needs_calls: false },
];
/* MCM_LIVE_QUEUE_V1: the metrics read off the switch at the moment of the
   check rather than from finished calls. They have no window: the window on
   such a rule only spaces repeat emails, exactly as it does for agents on
   duty. */
exports.LIVE_QUEUE_METRICS = ["waiting", "longest_wait_seconds"];
const isLiveQueueMetric = (metric) => typeof metric === "string" && exports.LIVE_QUEUE_METRICS.includes(metric);
exports.isLiveQueueMetric = isLiveQueueMetric;
exports.QUEUE_ALERT_METRIC_KEYS = exports.QUEUE_ALERT_METRICS.map((m) => m.key);
exports.QUEUE_ALERT_OPERATORS = ["<", "<=", ">", ">="];
exports.QUEUE_ALERT_WINDOWS = [5, 15, 60];
exports.QUEUE_ALERT_MAX_RULES = 50;
exports.QUEUE_ALERT_MAX_RECIPIENTS = 25;
const metricDefinition = (key) => exports.QUEUE_ALERT_METRICS.find((m) => m.key === key);
exports.metricDefinition = metricDefinition;
const isQueueAlertMetric = (value) => typeof value === "string" && exports.QUEUE_ALERT_METRIC_KEYS.includes(value);
exports.isQueueAlertMetric = isQueueAlertMetric;
const isQueueAlertOperator = (value) => typeof value === "string" && exports.QUEUE_ALERT_OPERATORS.includes(value);
exports.isQueueAlertOperator = isQueueAlertOperator;
const isQueueAlertWindow = (value) => typeof value === "number" && exports.QUEUE_ALERT_WINDOWS.includes(value);
exports.isQueueAlertWindow = isQueueAlertWindow;
const unitWord = (unit, value) => {
    if (unit === "percent")
        return `${value}%`;
    if (unit === "seconds")
        return `${value} second${value === 1 ? "" : "s"}`;
    if (unit === "calls")
        return `${value} call${value === 1 ? "" : "s"}`;
    return `${value} agent${value === 1 ? "" : "s"}`;
};
const operatorWords = {
    "<": "drops below",
    "<=": "is at or below",
    ">": "goes above",
    ">=": "is at or above",
};
/* "Service level drops below 80% over the last 15 minutes". Used for the
   email subject and the screen, so both say the same thing. */
const describeQueueAlertRule = (rule) => {
    const def = (0, exports.metricDefinition)(rule.metric);
    const label = (def === null || def === void 0 ? void 0 : def.label) || rule.metric;
    const value = unitWord((def === null || def === void 0 ? void 0 : def.unit) || "calls", rule.threshold);
    const words = operatorWords[rule.operator] || rule.operator;
    /* Agents on duty and the two "right now" metrics are read as they are at
       the moment of the check; a window would be a lie in the sentence. */
    if (def && !def.needs_calls) {
        return `${label} ${words} ${value}`;
    }
    return `${label} ${words} ${value} over the last ${rule.window_minutes} minutes`;
};
exports.describeQueueAlertRule = describeQueueAlertRule;
/* Format a measured value the way the threshold is written. */
const formatQueueAlertValue = (metric, value) => {
    if (value === null || !Number.isFinite(value))
        return "no data";
    const def = (0, exports.metricDefinition)(metric);
    const rounded = Math.round(value * 10) / 10;
    return unitWord((def === null || def === void 0 ? void 0 : def.unit) || "calls", rounded);
};
exports.formatQueueAlertValue = formatQueueAlertValue;
const cleanStringList = (value, limit) => {
    if (!Array.isArray(value))
        return [];
    const seen = new Set();
    const out = [];
    for (const item of value) {
        const s = String(item !== null && item !== void 0 ? item : "").trim();
        if (!s || seen.has(s.toLowerCase()))
            continue;
        seen.add(s.toLowerCase());
        out.push(s);
        if (out.length >= limit)
            break;
    }
    return out;
};
/* A stable id for a rule that arrived without one. Not a uuid on purpose:
   no dependency, and the same input gives the same id, so a re-save of an
   old rule does not fork its history. */
const queueAlertRuleId = (seed) => {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) {
        h ^= seed.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return `qa_${h.toString(16).padStart(8, "0")}`;
};
exports.queueAlertRuleId = queueAlertRuleId;
/* Read whatever the section holds and hand back a full, sane list. Anything
   that is not a rule is dropped rather than repaired into something the
   admin never wrote. */
const normaliseQueueAlertRules = (raw) => {
    var _a, _b;
    const list = Array.isArray(raw === null || raw === void 0 ? void 0 : raw.rules) ? raw.rules : Array.isArray(raw) ? raw : [];
    const rules = [];
    const ids = new Set();
    for (const item of list) {
        if (!item || typeof item !== "object")
            continue;
        const metric = item.metric;
        if (!(0, exports.isQueueAlertMetric)(metric))
            continue;
        const def = (0, exports.metricDefinition)(metric);
        const operator = (0, exports.isQueueAlertOperator)(item.operator) ? item.operator : def.default_operator;
        const threshold = Number(item.threshold);
        if (!Number.isFinite(threshold) || threshold < 0)
            continue;
        const windowRaw = Number(item.window_minutes);
        const window_minutes = (0, exports.isQueueAlertWindow)(windowRaw) ? windowRaw : 15;
        const queue_uuids = cleanStringList(item.queue_uuids, 200);
        const minCallsRaw = Number(item.min_calls);
        const min_calls = Number.isFinite(minCallsRaw) && minCallsRaw >= 1 ? Math.min(1000, Math.round(minCallsRaw)) : 1;
        const recipientsRaw = item.recipients || {};
        const mode = (recipientsRaw === null || recipientsRaw === void 0 ? void 0 : recipientsRaw.mode) === "custom" ? "custom" : "admins";
        const recipients = {
            mode,
            emails: cleanStringList(recipientsRaw === null || recipientsRaw === void 0 ? void 0 : recipientsRaw.emails, exports.QUEUE_ALERT_MAX_RECIPIENTS),
            phones: cleanStringList(recipientsRaw === null || recipientsRaw === void 0 ? void 0 : recipientsRaw.phones, exports.QUEUE_ALERT_MAX_RECIPIENTS),
        };
        const channelRaw = item.channel || {};
        const channel = {
            email: (channelRaw === null || channelRaw === void 0 ? void 0 : channelRaw.email) !== false,
            sms: (channelRaw === null || channelRaw === void 0 ? void 0 : channelRaw.sms) === true,
        };
        /* MCM_ALERT_WEBHOOK (10.8): optional https address; anything else is dropped, not saved. */
        const webhookRaw = String(item.webhook_url || "").trim();
        const webhook_url = webhookRaw && webhookRaw.length <= 500 && /^https:\/\/[^\s]+$/i.test(webhookRaw) ? webhookRaw : null;
        const name = String((_a = item.name) !== null && _a !== void 0 ? _a : "").trim().slice(0, 80) || (0, exports.describeQueueAlertRule)({ metric, operator, threshold, window_minutes });
        let id = String((_b = item.id) !== null && _b !== void 0 ? _b : "").trim().slice(0, 40);
        if (!id)
            id = (0, exports.queueAlertRuleId)(`${metric}|${operator}|${threshold}|${window_minutes}|${queue_uuids.join(",")}`);
        if (ids.has(id))
            continue;
        ids.add(id);
        rules.push({
            id,
            name,
            metric,
            operator,
            threshold: Math.round(threshold * 100) / 100,
            window_minutes,
            queue_uuids,
            min_calls,
            recipients,
            channel,
            webhook_url,
            enabled: item.enabled !== false,
        });
        if (rules.length >= exports.QUEUE_ALERT_MAX_RULES)
            break;
    }
    return rules;
};
exports.normaliseQueueAlertRules = normaliseQueueAlertRules;
/* Merge, never replace: the section may hold keys this code does not know
   about (a later release's), and they must survive a save of the rules. */
const mergeQueueAlertSection = (current, rules) => {
    const base = current && typeof current === "object" && !Array.isArray(current) ? Object.assign({}, current) : {};
    return Object.assign(Object.assign({}, base), { schema_version: 1, rules });
};
exports.mergeQueueAlertSection = mergeQueueAlertSection;
