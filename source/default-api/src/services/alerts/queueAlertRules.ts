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

export const QUEUE_ALERTS_SECTION = "queue_alerts";

export type QueueAlertMetric =
    | "service_level_percent"
    | "abandon_percent"
    | "asa_seconds"
    | "longest_wait_seconds"
    | "waiting"
    | "agents_on_duty";

export type QueueAlertOperator = "<" | "<=" | ">" | ">=";

export interface QueueAlertMetricDefinition {
    key: QueueAlertMetric;
    label: string;
    unit: "percent" | "seconds" | "calls" | "people";
    /* The comparison and threshold a new rule starts with. */
    default_operator: QueueAlertOperator;
    default_threshold: number;
    /* Whether the cron can measure it today. All six are measured: the four
       call and people metrics from call_history and the agent rows, the two
       "right now" metrics by asking the switch which callers a queue is
       holding at the moment of the check (MCM_LIVE_QUEUE_V1,
       services/alerts/liveQueueState.ts). Kept as a field so a metric that
       cannot be measured on some server can be marked so without a code
       change elsewhere. */
    evaluated: boolean;
    /* Metrics computed from calls need at least one call in the window to
       mean anything; a person count does not. */
    needs_calls: boolean;
}

export const QUEUE_ALERT_METRICS: QueueAlertMetricDefinition[] = [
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
export const LIVE_QUEUE_METRICS: QueueAlertMetric[] = ["waiting", "longest_wait_seconds"];
export const isLiveQueueMetric = (metric: unknown): metric is "waiting" | "longest_wait_seconds" =>
    typeof metric === "string" && (LIVE_QUEUE_METRICS as string[]).includes(metric);

export const QUEUE_ALERT_METRIC_KEYS = QUEUE_ALERT_METRICS.map((m) => m.key);
export const QUEUE_ALERT_OPERATORS: QueueAlertOperator[] = ["<", "<=", ">", ">="];
export const QUEUE_ALERT_WINDOWS = [5, 15, 60] as const;
export type QueueAlertWindow = (typeof QUEUE_ALERT_WINDOWS)[number];
export const QUEUE_ALERT_MAX_RULES = 50;
export const QUEUE_ALERT_MAX_RECIPIENTS = 25;

export interface QueueAlertRecipients {
    /* "admins": every active administrator and supervisor of the company.
       "custom": the addresses (and, for SMS, the numbers) written on the rule. */
    mode: "admins" | "custom";
    emails: string[];
    phones: string[];
}

export interface QueueAlertChannel {
    email: boolean;
    /* Never on by default: a text costs credits. */
    sms: boolean;
}

export interface QueueAlertRule {
    id: string;
    /* MCM_ALERT_WEBHOOK (10.8): optional https address a breach is POSTed to as JSON. */
    webhook_url?: string | null;
    name: string;
    metric: QueueAlertMetric;
    operator: QueueAlertOperator;
    threshold: number;
    window_minutes: QueueAlertWindow;
    /* Empty = every queue the company has. */
    queue_uuids: string[];
    /* Call-based metrics are only judged once the window holds this many
       offered calls; a quiet hour is not a 0% service level. */
    min_calls: number;
    recipients: QueueAlertRecipients;
    channel: QueueAlertChannel;
    enabled: boolean;
}

export interface QueueAlertsSettings {
    schema_version: 1;
    rules: QueueAlertRule[];
    [key: string]: any;
}

export const metricDefinition = (key: string): QueueAlertMetricDefinition | undefined =>
    QUEUE_ALERT_METRICS.find((m) => m.key === key);

export const isQueueAlertMetric = (value: unknown): value is QueueAlertMetric =>
    typeof value === "string" && QUEUE_ALERT_METRIC_KEYS.includes(value as QueueAlertMetric);

export const isQueueAlertOperator = (value: unknown): value is QueueAlertOperator =>
    typeof value === "string" && QUEUE_ALERT_OPERATORS.includes(value as QueueAlertOperator);

export const isQueueAlertWindow = (value: unknown): value is QueueAlertWindow =>
    typeof value === "number" && (QUEUE_ALERT_WINDOWS as readonly number[]).includes(value);

const unitWord = (unit: QueueAlertMetricDefinition["unit"], value: number): string => {
    if (unit === "percent") return `${value}%`;
    if (unit === "seconds") return `${value} second${value === 1 ? "" : "s"}`;
    if (unit === "calls") return `${value} call${value === 1 ? "" : "s"}`;
    return `${value} agent${value === 1 ? "" : "s"}`;
};

const operatorWords: Record<QueueAlertOperator, string> = {
    "<": "drops below",
    "<=": "is at or below",
    ">": "goes above",
    ">=": "is at or above",
};

/* "Service level drops below 80% over the last 15 minutes". Used for the
   email subject and the screen, so both say the same thing. */
export const describeQueueAlertRule = (rule: Pick<QueueAlertRule, "metric" | "operator" | "threshold" | "window_minutes">): string => {
    const def = metricDefinition(rule.metric);
    const label = def?.label || rule.metric;
    const value = unitWord(def?.unit || "calls", rule.threshold);
    const words = operatorWords[rule.operator] || rule.operator;
    /* Agents on duty and the two "right now" metrics are read as they are at
       the moment of the check; a window would be a lie in the sentence. */
    if (def && !def.needs_calls) {
        return `${label} ${words} ${value}`;
    }
    return `${label} ${words} ${value} over the last ${rule.window_minutes} minutes`;
};

/* Format a measured value the way the threshold is written. */
export const formatQueueAlertValue = (metric: string, value: number | null): string => {
    if (value === null || !Number.isFinite(value)) return "no data";
    const def = metricDefinition(metric);
    const rounded = Math.round(value * 10) / 10;
    return unitWord(def?.unit || "calls", rounded);
};

const cleanStringList = (value: unknown, limit: number): string[] => {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of value) {
        const s = String(item ?? "").trim();
        if (!s || seen.has(s.toLowerCase())) continue;
        seen.add(s.toLowerCase());
        out.push(s);
        if (out.length >= limit) break;
    }
    return out;
};

/* A stable id for a rule that arrived without one. Not a uuid on purpose:
   no dependency, and the same input gives the same id, so a re-save of an
   old rule does not fork its history. */
export const queueAlertRuleId = (seed: string): string => {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) {
        h ^= seed.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return `qa_${h.toString(16).padStart(8, "0")}`;
};

/* Read whatever the section holds and hand back a full, sane list. Anything
   that is not a rule is dropped rather than repaired into something the
   admin never wrote. */
export const normaliseQueueAlertRules = (raw: unknown): QueueAlertRule[] => {
    const list = Array.isArray((raw as any)?.rules) ? (raw as any).rules : Array.isArray(raw) ? raw : [];
    const rules: QueueAlertRule[] = [];
    const ids = new Set<string>();
    for (const item of list) {
        if (!item || typeof item !== "object") continue;
        const metric = (item as any).metric;
        if (!isQueueAlertMetric(metric)) continue;
        const def = metricDefinition(metric)!;
        const operator = isQueueAlertOperator((item as any).operator) ? (item as any).operator : def.default_operator;
        const threshold = Number((item as any).threshold);
        if (!Number.isFinite(threshold) || threshold < 0) continue;
        const windowRaw = Number((item as any).window_minutes);
        const window_minutes: QueueAlertWindow = isQueueAlertWindow(windowRaw) ? windowRaw : 15;
        const queue_uuids = cleanStringList((item as any).queue_uuids, 200);
        const minCallsRaw = Number((item as any).min_calls);
        const min_calls = Number.isFinite(minCallsRaw) && minCallsRaw >= 1 ? Math.min(1000, Math.round(minCallsRaw)) : 1;
        const recipientsRaw = (item as any).recipients || {};
        const mode: QueueAlertRecipients["mode"] = recipientsRaw?.mode === "custom" ? "custom" : "admins";
        const recipients: QueueAlertRecipients = {
            mode,
            emails: cleanStringList(recipientsRaw?.emails, QUEUE_ALERT_MAX_RECIPIENTS),
            phones: cleanStringList(recipientsRaw?.phones, QUEUE_ALERT_MAX_RECIPIENTS),
        };
        const channelRaw = (item as any).channel || {};
        const channel: QueueAlertChannel = {
            email: channelRaw?.email !== false,
            sms: channelRaw?.sms === true,
        };
        /* MCM_ALERT_WEBHOOK (10.8): optional https address; anything else is dropped, not saved. */
        const webhookRaw = String((item as any).webhook_url || "").trim();
        const webhook_url = webhookRaw && webhookRaw.length <= 500 && /^https:\/\/[^\s]+$/i.test(webhookRaw) ? webhookRaw : null;
        const name = String((item as any).name ?? "").trim().slice(0, 80) || describeQueueAlertRule({ metric, operator, threshold, window_minutes });
        let id = String((item as any).id ?? "").trim().slice(0, 40);
        if (!id) id = queueAlertRuleId(`${metric}|${operator}|${threshold}|${window_minutes}|${queue_uuids.join(",")}`);
        if (ids.has(id)) continue;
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
            enabled: (item as any).enabled !== false,
        });
        if (rules.length >= QUEUE_ALERT_MAX_RULES) break;
    }
    return rules;
};

/* Merge, never replace: the section may hold keys this code does not know
   about (a later release's), and they must survive a save of the rules. */
export const mergeQueueAlertSection = (current: unknown, rules: QueueAlertRule[]): QueueAlertsSettings => {
    const base = current && typeof current === "object" && !Array.isArray(current) ? { ...(current as Record<string, any>) } : {};
    return { ...base, schema_version: 1, rules };
};
