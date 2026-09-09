var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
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

// src/lib/agent-duty.ts
var agent_duty_exports = {};
__export(agent_duty_exports, {
  DUTY_LABEL: () => DUTY_LABEL,
  INCOMING_UNANSWERED_EVENT: () => INCOMING_UNANSWERED_EVENT,
  MISSED_REFETCH_DELAY_MS: () => MISSED_REFETCH_DELAY_MS,
  clock: () => clock,
  describeDuty: () => describeDuty,
  describePending: () => describePending,
  dutyTone: () => dutyTone,
  missedCallNotice: () => missedCallNotice,
  overBy: () => overBy,
  secondsInState: () => secondsInState
});
var DUTY_LABEL, dutyTone, describeDuty, describePending, secondsInState, clock, overBy, missedCallNotice, INCOMING_UNANSWERED_EVENT, MISSED_REFETCH_DELAY_MS;
var init_agent_duty = __esm({
  "src/lib/agent-duty.ts"() {
    DUTY_LABEL = {
      on_duty: "On duty",
      on_break: "On break",
      off_duty: "Off duty"
    };
    dutyTone = (duty) => {
      if (!duty) return "idle";
      if (duty.missed_too_many) return "busy";
      if (duty.duty === "on_duty") return "good";
      if (duty.duty === "on_break") return "warn";
      return "idle";
    };
    describeDuty = (duty) => {
      if (!duty) return "Off duty";
      if (duty.duty === "on_break") return duty.reason ? `On break \xB7 ${duty.reason}` : "On break";
      return DUTY_LABEL[duty.duty];
    };
    describePending = (duty) => {
      const p = duty?.pending;
      if (!p) return "";
      if (p.duty === "on_break") return `next: ${p.reason ? `break \xB7 ${p.reason}` : "break"} (after this call)`;
      return `next: ${DUTY_LABEL[p.duty].toLowerCase()} (after this call)`;
    };
    secondsInState = (duty, nowMs = Date.now()) => {
      const since = Number(duty?.since) || 0;
      if (!since) return 0;
      return Math.max(0, Math.floor(nowMs / 1e3) - since);
    };
    clock = (seconds) => {
      const s = Math.max(0, Math.floor(seconds));
      const h = Math.floor(s / 3600);
      const m = Math.floor(s % 3600 / 60);
      const sec = s % 60;
      const mm = String(m).padStart(2, "0");
      const ss = String(sec).padStart(2, "0");
      return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
    };
    overBy = (duty, limitMinutes, nowMs = Date.now()) => {
      if (!duty || duty.duty !== "on_break" || !limitMinutes || limitMinutes <= 0) return 0;
      const over = secondsInState(duty, nowMs) - limitMinutes * 60;
      return over > 0 ? Math.ceil(over / 60) : 0;
    };
    missedCallNotice = (duty) => {
      if (!duty?.missed_too_many) return null;
      const n = Number(duty.no_answer_count) || 0;
      return `You missed ${n} queue call${n === 1 ? "" : "s"} in a row, so calls are not being offered to you.`;
    };
    INCOMING_UNANSWERED_EVENT = "mcm:incoming-call-unanswered";
    MISSED_REFETCH_DELAY_MS = 2500;
  }
});

// src/lib/queue-company-settings.ts
var queue_company_settings_exports = {};
__export(queue_company_settings_exports, {
  GRACE_RANGE: () => GRACE_RANGE,
  QUEUE_SECTION: () => QUEUE_SECTION,
  describeGrace: () => describeGrace,
  mergeQueueSettings: () => mergeQueueSettings,
  readGraceSeconds: () => readGraceSeconds
});
var QUEUE_SECTION, GRACE_RANGE, readGraceSeconds, mergeQueueSettings, describeGrace;
var init_queue_company_settings = __esm({
  "src/lib/queue-company-settings.ts"() {
    QUEUE_SECTION = "queue";
    GRACE_RANGE = { min: 15, max: 86400, default: 60 };
    readGraceSeconds = (raw) => {
      const value = raw?.disconnect_grace_seconds;
      if (value === null || value === void 0 || value === "") return null;
      const n = Number(value);
      if (!Number.isFinite(n) || n <= 0) return null;
      return Math.max(GRACE_RANGE.min, Math.min(GRACE_RANGE.max, Math.round(n)));
    };
    mergeQueueSettings = (existing, patch) => {
      const base = existing && typeof existing === "object" && !Array.isArray(existing) ? { ...existing } : {};
      if ("disconnect_grace_seconds" in patch) {
        base.disconnect_grace_seconds = readGraceSeconds({
          disconnect_grace_seconds: patch.disconnect_grace_seconds
        });
      }
      return base;
    };
    describeGrace = (seconds) => {
      const s = seconds ?? GRACE_RANGE.default;
      const m = Math.floor(s / 60);
      const rest = s % 60;
      const parts = [];
      if (m) parts.push(`${m} minute${m === 1 ? "" : "s"}`);
      if (rest || !m) parts.push(`${rest} second${rest === 1 ? "" : "s"}`);
      return parts.join(" ");
    };
  }
});

// tests/agent-duty.entry.cjs
module.exports = {
  ...(init_agent_duty(), __toCommonJS(agent_duty_exports)),
  ...(init_queue_company_settings(), __toCommonJS(queue_company_settings_exports))
};
