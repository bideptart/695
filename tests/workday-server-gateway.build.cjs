"use strict";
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
var workdayPermissions_exports = {};
__export(workdayPermissions_exports, {
  DUTY_LOCK_KEY: () => DUTY_LOCK_KEY,
  DUTY_POLICY_SECTION: () => DUTY_POLICY_SECTION,
  SUPERVISOR_DUTY_SWITCH_KEY: () => SUPERVISOR_DUTY_SWITCH_KEY,
  WORKDAY_DEFAULTS: () => WORKDAY_DEFAULTS,
  WORKDAY_KEYS: () => WORKDAY_KEYS,
  WORKDAY_REFUSALS: () => WORKDAY_REFUSALS,
  WORKDAY_SENTENCES: () => WORKDAY_SENTENCES,
  WORKDAY_TREE_MODULE: () => WORKDAY_TREE_MODULE,
  isSupervisorRole: () => isSupervisorRole,
  isWorkdayKey: () => isWorkdayKey,
  readDutyLock: () => readDutyLock,
  readDutyPolicyFlag: () => readDutyPolicyFlag,
  readSupervisorDutySwitch: () => readSupervisorDutySwitch,
  resolveWorkdayPermission: () => resolveWorkdayPermission,
  workdayColumnForRole: () => workdayColumnForRole,
  workdayTreePath: () => workdayTreePath
});
module.exports = __toCommonJS(workdayPermissions_exports);
const WORKDAY_KEYS = [
  "duty.own",
  "duty.others",
  "breaks.reasons.manage",
  "breaks.limits.manage",
  "campaign.timers.manage",
  "reports.agents.view",
  "reports.agents.export",
  "reports.agents.schedule",
  "duty.lock"
];
const WORKDAY_SENTENCES = {
  "duty.own": "May start and end their own shift and take their own breaks",
  "duty.others": "May end another person's shift or change their duty",
  "breaks.reasons.manage": "May add, rename and remove the company's break reasons",
  "breaks.limits.manage": "May set the allowance on a break reason",
  "campaign.timers.manage": "May change the company's campaign timer defaults",
  "reports.agents.view": "May read agent reports for everyone (without it: their own day only)",
  "reports.agents.export": "May export agent reports",
  "reports.agents.schedule": "May schedule agent reports to be sent",
  "duty.lock": "May lock agents out of changing their own duty"
};
const WORKDAY_DEFAULTS = {
  "duty.own": { AGENT: true, SUPERVISOR: true, ADMIN: true },
  "duty.others": { AGENT: false, SUPERVISOR: true, ADMIN: true },
  "breaks.reasons.manage": { AGENT: false, SUPERVISOR: false, ADMIN: true },
  "breaks.limits.manage": { AGENT: false, SUPERVISOR: false, ADMIN: true },
  "campaign.timers.manage": { AGENT: false, SUPERVISOR: false, ADMIN: true },
  /* AGENT: true here means "their own day"; the report route scopes it. */
  "reports.agents.view": { AGENT: true, SUPERVISOR: true, ADMIN: true },
  "reports.agents.export": { AGENT: false, SUPERVISOR: true, ADMIN: true },
  "reports.agents.schedule": { AGENT: false, SUPERVISOR: false, ADMIN: true },
  "duty.lock": { AGENT: false, SUPERVISOR: false, ADMIN: true }
};
const roleKeyOf = (role) => String(role ?? "").trim().toUpperCase().replace(/_/g, "-");
const workdayColumnForRole = (role) => {
  const key = roleKeyOf(role);
  if (key === "ADMIN" || key === "SUPER-ADMIN") return "ADMIN";
  if (key === "MANAGER" || key === "SUB-ADMIN" || key === "SUPERVISOR") return "SUPERVISOR";
  return "AGENT";
};
const isSupervisorRole = (role) => roleKeyOf(role) === "SUPERVISOR";
const isWorkdayKey = (key) => WORKDAY_KEYS.includes(String(key ?? ""));
const WORKDAY_TREE_MODULE = "agent_workday";
const workdayTreePath = (key) => `${WORKDAY_TREE_MODULE}.action.${key.replace(/\./g, "_")}`;
const DUTY_POLICY_SECTION = "duty_policy";
const DUTY_LOCK_KEY = "lock_own_status";
const SUPERVISOR_DUTY_SWITCH_KEY = "supervisor_may_change_duty";
const WORKDAY_REFUSALS = {
  default: "Your role does not allow this.",
  tree: "Your role does not allow this.",
  locked: "Your supervisor sets your status.",
  switch_off: "Supervisors may not change other people's duty here yet. The account owner can switch it on under Company Rules."
};
const resolveWorkdayPermission = (input) => {
  const column = workdayColumnForRole(input.role);
  if (column === "ADMIN") return { ok: true, reason: "owner" };
  if (input.key === "duty.own" && column === "AGENT" && input.lockOwnStatus) {
    return { ok: false, reason: "locked", message: WORKDAY_REFUSALS.locked };
  }
  if (input.key === "duty.others" && isSupervisorRole(input.role) && input.supervisorMayChangeDuty !== true) {
    return { ok: false, reason: "switch_off", message: WORKDAY_REFUSALS.switch_off };
  }
  if (typeof input.tree === "boolean") {
    return input.tree ? { ok: true, reason: "tree" } : { ok: false, reason: "tree", message: WORKDAY_REFUSALS.tree };
  }
  return WORKDAY_DEFAULTS[input.key][column] ? { ok: true, reason: "default" } : { ok: false, reason: "default", message: WORKDAY_REFUSALS.default };
};
const readDutyPolicyFlag = (policySettings, key) => {
  const section = policySettings && typeof policySettings === "object" ? policySettings[DUTY_POLICY_SECTION] : void 0;
  const value = section && typeof section === "object" ? section[key] : void 0;
  return value === true || value === 1 || value === "1" || value === "true";
};
const readDutyLock = (policySettings) => readDutyPolicyFlag(policySettings, DUTY_LOCK_KEY);
const readSupervisorDutySwitch = (policySettings) => readDutyPolicyFlag(policySettings, SUPERVISOR_DUTY_SWITCH_KEY);
