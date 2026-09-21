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
var managerLine_exports = {};
__export(managerLine_exports, {
  UNASSIGNED_LABEL: () => UNASSIGNED_LABEL,
  checkManager: () => checkManager,
  eligibleManagers: () => eligibleManagers,
  groupByManager: () => groupByManager,
  isManagerUsable: () => isManagerUsable,
  orphanedReports: () => orphanedReports,
  reportingChain: () => reportingChain,
  wouldCycle: () => wouldCycle
});
module.exports = __toCommonJS(managerLine_exports);
const UNASSIGNED_LABEL = "Unassigned";
const INACTIVE_STATUSES = ["SUSPENDED", "REMOVED", "DELETED", "INACTIVE", "EXPIRED"];
const isManagerUsable = (person) => {
  if (!person) return false;
  const status = String(person.status || "").toUpperCase();
  return !INACTIVE_STATUSES.includes(status);
};
const indexBy = (people) => {
  const map = /* @__PURE__ */ new Map();
  people.forEach((person) => map.set(person.uuid, person));
  return map;
};
const wouldCycle = (personUuid, managerUuid, people) => {
  if (!managerUuid) return false;
  if (managerUuid === personUuid) return true;
  const byUuid = indexBy(people);
  const seen = /* @__PURE__ */ new Set([personUuid]);
  let current = managerUuid;
  let steps = 0;
  while (current && steps <= people.length + 1) {
    if (current === personUuid) return true;
    if (seen.has(current)) return true;
    seen.add(current);
    current = byUuid.get(current)?.manager_uuid ?? null;
    steps += 1;
  }
  return false;
};
const reportingChain = (personUuid, people) => {
  const byUuid = indexBy(people);
  const chain = [];
  const seen = /* @__PURE__ */ new Set();
  let current = personUuid;
  while (current && !seen.has(current)) {
    const person = byUuid.get(current);
    if (!person) break;
    chain.push(person);
    seen.add(current);
    current = person.manager_uuid ?? null;
  }
  return chain;
};
const checkManager = (person, managerUuid, people) => {
  if (!managerUuid) return { ok: true };
  if (managerUuid === person.uuid) {
    return { ok: false, code: "SELF", message: "Somebody cannot be their own manager." };
  }
  const manager = people.find((entry) => entry.uuid === managerUuid);
  if (!manager) {
    return { ok: false, code: "NOT_FOUND", message: "That manager is not on this company." };
  }
  if (person.company_uuid && manager.company_uuid && person.company_uuid !== manager.company_uuid) {
    return { ok: false, code: "OTHER_COMPANY", message: "A manager has to be somebody in this company." };
  }
  if (!isManagerUsable(manager)) {
    return {
      ok: false,
      code: "NOT_USABLE",
      message: `${manager.name} is suspended or removed and cannot be somebody's manager.`
    };
  }
  if (wouldCycle(person.uuid, managerUuid, people)) {
    const chain = reportingChain(managerUuid, people).map((entry) => entry.name).join(" \u2192 ");
    return {
      ok: false,
      code: "CYCLE",
      message: `That would make a loop in the reporting line: ${person.name} \u2192 ${chain}.`
    };
  }
  return { ok: true };
};
const eligibleManagers = (person, people) => people.filter(
  (candidate) => checkManager(person, candidate.uuid, people).ok
);
const groupByManager = (people) => {
  const byUuid = indexBy(people);
  const groups = /* @__PURE__ */ new Map();
  const unassigned = [];
  people.forEach((person) => {
    const managerUuid = person.manager_uuid || null;
    const manager = managerUuid ? byUuid.get(managerUuid) : void 0;
    if (!managerUuid || !manager || !isManagerUsable(manager)) {
      unassigned.push(person);
      return;
    }
    const group = groups.get(managerUuid) || { manager_uuid: managerUuid, label: manager.name, people: [] };
    group.people.push(person);
    groups.set(managerUuid, group);
  });
  const out = Array.from(groups.values()).sort((a, b) => a.label.localeCompare(b.label));
  if (unassigned.length) {
    out.push({ manager_uuid: null, label: UNASSIGNED_LABEL, people: unassigned });
  }
  return out;
};
const orphanedReports = (goneUuid, people) => people.filter((person) => person.manager_uuid === goneUuid);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  UNASSIGNED_LABEL,
  checkManager,
  eligibleManagers,
  groupByManager,
  isManagerUsable,
  orphanedReports,
  reportingChain,
  wouldCycle
});
