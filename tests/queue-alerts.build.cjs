var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/lib/queue-alerts.ts
var queue_alerts_exports = {};
__export(queue_alerts_exports, {
  QUEUE_ALERTS_SECTION: () => QUEUE_ALERTS_SECTION,
  QUEUE_ALERT_MAX_RECIPIENTS: () => QUEUE_ALERT_MAX_RECIPIENTS,
  QUEUE_ALERT_MAX_RULES: () => QUEUE_ALERT_MAX_RULES,
  QUEUE_ALERT_METRICS: () => QUEUE_ALERT_METRICS,
  QUEUE_ALERT_OPERATORS: () => QUEUE_ALERT_OPERATORS,
  QUEUE_ALERT_WINDOWS: () => QUEUE_ALERT_WINDOWS,
  blankQueueAlertRule: () => blankQueueAlertRule,
  describeQueueAlertRecipients: () => describeQueueAlertRecipients,
  describeQueueAlertRule: () => describeQueueAlertRule,
  describeQueueAlertScope: () => describeQueueAlertScope,
  describeWhen: () => describeWhen,
  formatQueueAlertValue: () => formatQueueAlertValue,
  isLiveQueueMetric: () => isLiveQueueMetric,
  metricInfo: () => metricInfo,
  newQueueAlertRuleId: () => newQueueAlertRuleId,
  normaliseQueueAlertRules: () => normaliseQueueAlertRules,
  queueAlertRuleProblem: () => queueAlertRuleProblem,
  splitAddresses: () => splitAddresses
});
module.exports = __toCommonJS(queue_alerts_exports);
var QUEUE_ALERTS_SECTION = "queue_alerts";
var QUEUE_ALERT_METRICS = [
  {
    key: "service_level_percent",
    label: "Service level",
    unit: "percent",
    default_operator: "<",
    default_threshold: 80,
    evaluated: true,
    needs_calls: true,
    help: "The share of calls answered within the queue\u2019s target time. Short hang-ups are left out."
  },
  {
    key: "abandon_percent",
    label: "Abandon rate",
    unit: "percent",
    default_operator: ">",
    default_threshold: 10,
    evaluated: true,
    needs_calls: true,
    help: "The share of callers who hung up while waiting, not counting very short hang-ups."
  },
  {
    key: "asa_seconds",
    label: "Average speed of answer",
    unit: "seconds",
    default_operator: ">",
    default_threshold: 60,
    evaluated: true,
    needs_calls: true,
    help: "How long an answered caller waited, on average."
  },
  {
    key: "agents_on_duty",
    label: "Agents on duty",
    unit: "people",
    default_operator: "<",
    default_threshold: 1,
    evaluated: true,
    needs_calls: false,
    help: "People marked Available on these queues right now. \u201CBelow 1\u201D means nobody is on duty."
  },
  {
    key: "longest_wait_seconds",
    label: "Longest wait right now",
    unit: "seconds",
    default_operator: ">",
    default_threshold: 120,
    evaluated: true,
    needs_calls: false,
    help: "How long the caller who has waited longest has been holding, read off the phone switch at the moment of each check."
  },
  {
    key: "waiting",
    label: "Calls waiting right now",
    unit: "calls",
    default_operator: ">",
    default_threshold: 5,
    evaluated: true,
    needs_calls: false,
    help: "Callers holding in these queues who have not yet reached a person, read off the phone switch at the moment of each check."
  }
];
var isLiveQueueMetric = (metric) => metric === "waiting" || metric === "longest_wait_seconds";
var QUEUE_ALERT_OPERATORS = [
  { value: "<", label: "drops below" },
  { value: "<=", label: "is at or below" },
  { value: ">", label: "goes above" },
  { value: ">=", label: "is at or above" }
];
var QUEUE_ALERT_WINDOWS = [
  { value: 5, label: "last 5 minutes" },
  { value: 15, label: "last 15 minutes" },
  { value: 60, label: "last hour" }
];
var QUEUE_ALERT_MAX_RULES = 50;
var QUEUE_ALERT_MAX_RECIPIENTS = 25;
var metricInfo = (key) => QUEUE_ALERT_METRICS.find((m) => m.key === key);
var isMetric = (v) => typeof v === "string" && QUEUE_ALERT_METRICS.some((m) => m.key === v);
var isOperator = (v) => typeof v === "string" && QUEUE_ALERT_OPERATORS.some((o) => o.value === v);
var isWindow = (v) => typeof v === "number" && QUEUE_ALERT_WINDOWS.some((w) => w.value === v);
var unitWord = (unit, value) => {
  if (unit === "percent") return `${value}%`;
  if (unit === "seconds") return `${value} second${value === 1 ? "" : "s"}`;
  if (unit === "calls") return `${value} call${value === 1 ? "" : "s"}`;
  return `${value} agent${value === 1 ? "" : "s"}`;
};
var formatQueueAlertValue = (metric, value) => {
  if (value === null || value === void 0 || !Number.isFinite(value)) return "no data";
  const info = metricInfo(metric);
  const rounded = Math.round(value * 10) / 10;
  return unitWord(info?.unit || "calls", rounded);
};
var describeQueueAlertRule = (rule) => {
  const info = metricInfo(rule.metric);
  const label = info?.label || rule.metric;
  const words = QUEUE_ALERT_OPERATORS.find((o) => o.value === rule.operator)?.label || rule.operator;
  const value = unitWord(info?.unit || "calls", rule.threshold);
  if (info && !info.needs_calls) return `${label} ${words} ${value}`;
  return `${label} ${words} ${value} over the last ${rule.window_minutes} minutes`;
};
var describeQueueAlertScope = (rule, queueNames) => {
  if (!rule.queue_uuids.length) return "All queues";
  const names = rule.queue_uuids.map((id) => queueNames[id] || "a removed queue");
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
};
var describeQueueAlertRecipients = (rule) => {
  const via = rule.channel.sms ? rule.channel.email ? "email and text" : "text" : "email";
  if (rule.recipients.mode === "admins") return `All admins and supervisors, by ${via}`;
  const count = rule.recipients.emails.length + (rule.channel.sms ? rule.recipients.phones.length : 0);
  return `${count} chosen ${count === 1 ? "person" : "people"}, by ${via}`;
};
var counter = 0;
var newQueueAlertRuleId = () => {
  counter += 1;
  return `qa_${Date.now().toString(36)}${counter.toString(36)}`;
};
var blankQueueAlertRule = (metric = "service_level_percent") => {
  const info = metricInfo(metric) || QUEUE_ALERT_METRICS[0];
  return {
    id: newQueueAlertRuleId(),
    name: "",
    metric: info.key,
    operator: info.default_operator,
    threshold: info.default_threshold,
    window_minutes: 15,
    queue_uuids: [],
    min_calls: 1,
    recipients: { mode: "admins", emails: [], phones: [] },
    channel: { email: true, sms: false },
    webhook_url: null,
    enabled: true
  };
};
var cleanList = (value, limit) => {
  if (!Array.isArray(value)) return [];
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const item of value) {
    const s = String(item ?? "").trim();
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length >= limit) break;
  }
  return out;
};
var normaliseQueueAlertRules = (raw) => {
  const list = Array.isArray(raw?.rules) ? raw.rules : Array.isArray(raw) ? raw : [];
  const out = [];
  const ids = /* @__PURE__ */ new Set();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const metric = item.metric;
    if (!isMetric(metric)) continue;
    const info = metricInfo(metric);
    const threshold = Number(item.threshold);
    if (!Number.isFinite(threshold) || threshold < 0) continue;
    const operator = isOperator(item.operator) ? item.operator : info.default_operator;
    const windowRaw = Number(item.window_minutes);
    const window_minutes = isWindow(windowRaw) ? windowRaw : 15;
    const minCalls = Number(item.min_calls);
    const recipientsRaw = item.recipients || {};
    const channelRaw = item.channel || {};
    let id = String(item.id ?? "").trim();
    if (!id) id = newQueueAlertRuleId();
    if (ids.has(id)) continue;
    ids.add(id);
    out.push({
      id,
      name: String(item.name ?? "").trim().slice(0, 80),
      metric,
      operator,
      threshold: Math.round(threshold * 100) / 100,
      window_minutes,
      queue_uuids: cleanList(item.queue_uuids, 200),
      min_calls: Number.isFinite(minCalls) && minCalls >= 1 ? Math.min(1e3, Math.round(minCalls)) : 1,
      recipients: {
        mode: recipientsRaw?.mode === "custom" ? "custom" : "admins",
        emails: cleanList(recipientsRaw?.emails, QUEUE_ALERT_MAX_RECIPIENTS),
        phones: cleanList(recipientsRaw?.phones, QUEUE_ALERT_MAX_RECIPIENTS)
      },
      channel: { email: channelRaw?.email !== false, sms: channelRaw?.sms === true },
      webhook_url: String(item.webhook_url || "").trim() || null,
      enabled: item.enabled !== false
    });
    if (out.length >= QUEUE_ALERT_MAX_RULES) break;
  }
  return out;
};
var queueAlertRuleProblem = (rule) => {
  if (!isMetric(rule.metric)) return "Pick what to watch.";
  if (!Number.isFinite(rule.threshold) || rule.threshold < 0) return "The number must be zero or more.";
  const info = metricInfo(rule.metric);
  if (info.unit === "percent" && rule.threshold > 100) return "A percentage cannot be above 100.";
  if (!rule.channel.email && !rule.channel.sms) return "Turn on email or text, or both.";
  if (rule.recipients.mode === "custom") {
    const emails = rule.channel.email ? rule.recipients.emails : [];
    const phones = rule.channel.sms ? rule.recipients.phones : [];
    if (!emails.length && !phones.length) {
      return rule.channel.email ? "Add at least one email address." : "Add at least one phone number.";
    }
    const badEmail = emails.find((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    if (badEmail) return `\u201C${badEmail}\u201D is not an email address.`;
    const badPhone = phones.find((p) => !/^\+?[0-9]{7,16}$/.test(p));
    if (badPhone) return `\u201C${badPhone}\u201D is not a phone number (digits only, + allowed).`;
  }
  return null;
};
var splitAddresses = (text, limit = QUEUE_ALERT_MAX_RECIPIENTS) => cleanList(String(text || "").split(/[\s,;]+/), limit);
var describeWhen = (iso, now = /* @__PURE__ */ new Date()) => {
  if (!iso) return "";
  const t = new Date(iso);
  if (!Number.isFinite(t.getTime())) return "";
  const diff = now.getTime() - t.getTime();
  if (diff >= 0 && diff < 60 * 1e3) return "just now";
  if (diff >= 0 && diff < 60 * 60 * 1e3) {
    const m = Math.round(diff / 6e4);
    return `${m} minute${m === 1 ? "" : "s"} ago`;
  }
  const hh = String(t.getHours()).padStart(2, "0");
  const mm = String(t.getMinutes()).padStart(2, "0");
  const sameDay = t.toDateString() === now.toDateString();
  if (sameDay) return `today at ${hh}:${mm}`;
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1e3);
  if (t.toDateString() === yesterday.toDateString()) return `yesterday at ${hh}:${mm}`;
  return `${t.toLocaleDateString(void 0, { day: "numeric", month: "short" })} at ${hh}:${mm}`;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  QUEUE_ALERTS_SECTION,
  QUEUE_ALERT_MAX_RECIPIENTS,
  QUEUE_ALERT_MAX_RULES,
  QUEUE_ALERT_METRICS,
  QUEUE_ALERT_OPERATORS,
  QUEUE_ALERT_WINDOWS,
  blankQueueAlertRule,
  describeQueueAlertRecipients,
  describeQueueAlertRule,
  describeQueueAlertScope,
  describeWhen,
  formatQueueAlertValue,
  isLiveQueueMetric,
  metricInfo,
  newQueueAlertRuleId,
  normaliseQueueAlertRules,
  queueAlertRuleProblem,
  splitAddresses
});
