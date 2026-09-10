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
  WORKDAY_DEFAULTS: () => WORKDAY_DEFAULTS,
  WORKDAY_KEYS: () => WORKDAY_KEYS,
  WORKDAY_REFUSALS: () => WORKDAY_REFUSALS,
  WORKDAY_SENTENCES: () => WORKDAY_SENTENCES,
  WORKDAY_TREE_MODULE: () => WORKDAY_TREE_MODULE,
  isWorkdayKey: () => isWorkdayKey,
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
const workdayColumnForRole = (role) => {
  const key = String(role ?? "").trim().toUpperCase().replace(/_/g, "-");
  if (key === "ADMIN" || key === "SUPER-ADMIN") return "ADMIN";
  if (key === "MANAGER" || key === "SUB-ADMIN" || key === "SUPERVISOR") return "SUPERVISOR";
  return "AGENT";
};
const isWorkdayKey = (key) => WORKDAY_KEYS.includes(String(key ?? ""));
const WORKDAY_TREE_MODULE = "agent_workday";
const workdayTreePath = (key) => `${WORKDAY_TREE_MODULE}.action.${key.replace(/\./g, "_")}`;
const WORKDAY_REFUSALS = {
  default: "Your role does not allow this.",
  tree: "Your role does not allow this.",
  locked: "Your supervisor sets your status."
};
const resolveWorkdayPermission = (input) => {
  const column = workdayColumnForRole(input.role);
  if (column === "ADMIN") return { ok: true, reason: "owner" };
  if (input.key === "duty.own" && column === "AGENT" && input.lockOwnStatus) {
    return { ok: false, reason: "locked", message: WORKDAY_REFUSALS.locked };
  }
  if (typeof input.tree === "boolean") {
    return input.tree ? { ok: true, reason: "tree" } : { ok: false, reason: "tree", message: WORKDAY_REFUSALS.tree };
  }
  return WORKDAY_DEFAULTS[input.key][column] ? { ok: true, reason: "default" } : { ok: false, reason: "default", message: WORKDAY_REFUSALS.default };
};
