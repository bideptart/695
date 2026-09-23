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

// src/lib/agent-duty.ts
var agent_duty_exports = {};
__export(agent_duty_exports, {
  DUTY_LABEL: () => DUTY_LABEL,
  INCOMING_UNANSWERED_EVENT: () => INCOMING_UNANSWERED_EVENT,
  MISSED_CALL_ACTION: () => MISSED_CALL_ACTION,
  MISSED_REFETCH_DELAY_MS: () => MISSED_REFETCH_DELAY_MS,
  clock: () => clock,
  describeDuty: () => describeDuty,
  describePending: () => describePending,
  dutyTone: () => dutyTone,
  missedCallNotice: () => missedCallNotice,
  overBy: () => overBy,
  secondsInState: () => secondsInState
});
module.exports = __toCommonJS(agent_duty_exports);
var DUTY_LABEL = {
  on_duty: "On duty",
  on_break: "On break",
  off_duty: "Off duty"
};
var dutyTone = (duty) => {
  if (!duty) return "idle";
  if (duty.missed_too_many) return "busy";
  if (duty.duty === "on_duty") return "good";
  if (duty.duty === "on_break") return "warn";
  return "idle";
};
var describeDuty = (duty) => {
  if (!duty) return "Off duty";
  if (duty.duty === "on_break") return duty.reason ? `On break \xB7 ${duty.reason}` : "On break";
  return DUTY_LABEL[duty.duty];
};
var describePending = (duty) => {
  const p = duty?.pending;
  if (!p) return "";
  if (p.duty === "on_break") return `next: ${p.reason ? `break \xB7 ${p.reason}` : "break"} (after this call)`;
  return `next: ${DUTY_LABEL[p.duty].toLowerCase()} (after this call)`;
};
var secondsInState = (duty, nowMs = Date.now()) => {
  const since = Number(duty?.since) || 0;
  if (!since) return 0;
  return Math.max(0, Math.floor(nowMs / 1e3) - since);
};
var clock = (seconds) => {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor(s % 3600 / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
};
var overBy = (duty, limitMinutes, nowMs = Date.now()) => {
  if (!duty || duty.duty !== "on_break" || !limitMinutes || limitMinutes <= 0) return 0;
  const over = secondsInState(duty, nowMs) - limitMinutes * 60;
  return over > 0 ? Math.ceil(over / 60) : 0;
};
var missedCallNotice = (duty) => {
  if (!duty?.missed_too_many) return null;
  const n = Number(duty.no_answer_count) || 0;
  return `You missed ${n} queue call${n === 1 ? "" : "s"} in a row, so calls are not being offered to you.`;
};
var MISSED_CALL_ACTION = "Press Ready again when you are back.";
var INCOMING_UNANSWERED_EVENT = "mcm:incoming-call-unanswered";
var MISSED_REFETCH_DELAY_MS = 2500;
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DUTY_LABEL,
  INCOMING_UNANSWERED_EVENT,
  MISSED_CALL_ACTION,
  MISSED_REFETCH_DELAY_MS,
  clock,
  describeDuty,
  describePending,
  dutyTone,
  missedCallNotice,
  overBy,
  secondsInState
});
