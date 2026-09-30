var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var C12ManagerService_exports = {};
__export(C12ManagerService_exports, {
  default: () => C12ManagerService_default,
  groupsFor: () => groupsFor,
  peopleOf: () => peopleOf,
  peopleWithSites: () => peopleWithSites,
  releaseReports: () => releaseReports,
  searchManagers: () => searchManagers,
  setManager: () => setManager
});
module.exports = __toCommonJS(C12ManagerService_exports);
var import_database = require("../config/database");
var import_User = __toESM(require("../models/User"));
var import_managerLine = require("../lib/c12/managerLine");
const nameOf = (row) => [row?.first_name, row?.last_name].filter(Boolean).join(" ").trim() || String(row?.email ?? "somebody");
async function peopleOf(company_uuid, transaction) {
  const rows = await import_User.default.findAll({
    where: { company_uuid },
    attributes: ["uuid", "first_name", "last_name", "email", "status", "company_uuid", "manager_uuid", "site_uuid"],
    raw: true,
    transaction
  });
  return rows.map((row) => ({
    uuid: row.uuid,
    name: nameOf(row),
    manager_uuid: row.manager_uuid ?? null,
    company_uuid: row.company_uuid ?? null,
    status: row.status ?? null
  }));
}
async function peopleWithSites(company_uuid) {
  const rows = await import_User.default.findAll({
    where: { company_uuid },
    attributes: ["uuid", "first_name", "last_name", "email", "status", "company_uuid", "manager_uuid", "site_uuid"],
    raw: true
  });
  return rows.map((row) => ({
    uuid: row.uuid,
    name: nameOf(row),
    manager_uuid: row.manager_uuid ?? null,
    company_uuid: row.company_uuid ?? null,
    status: row.status ?? null,
    site_uuid: row.site_uuid ?? null
  }));
}
async function setManager(company_uuid, person_uuid, manager_uuid) {
  return import_database.sequelize.transaction(async (transaction) => {
    const people = await peopleOf(company_uuid, transaction);
    const person = people.find((entry) => entry.uuid === person_uuid);
    if (!person) {
      return { ok: false, code: "NOT_FOUND", message: "That person is not in this company." };
    }
    const wanted = manager_uuid ? String(manager_uuid).trim() : null;
    const verdict = (0, import_managerLine.checkManager)(person, wanted, people);
    if (!verdict.ok) return verdict;
    await import_User.default.update(
      { manager_uuid: wanted },
      { where: { uuid: person_uuid, company_uuid }, transaction }
    );
    const manager = wanted ? people.find((entry) => entry.uuid === wanted) : void 0;
    return { ok: true, manager_uuid: wanted, manager_name: manager?.name ?? null };
  });
}
async function groupsFor(company_uuid) {
  const people = await peopleOf(company_uuid);
  const groups = (0, import_managerLine.groupByManager)(people);
  const listed = groups.reduce((sum, group) => sum + group.people.length, 0);
  if (listed !== people.length) {
    console.error(`[c12 manager] grouping lost ${people.length - listed} of ${people.length} people in ${company_uuid}`);
  }
  return { groups, unassigned_label: import_managerLine.UNASSIGNED_LABEL, total: people.length };
}
async function releaseReports(company_uuid, gone_uuid, transaction) {
  const people = await peopleOf(company_uuid, transaction);
  const reports = (0, import_managerLine.orphanedReports)(gone_uuid, people);
  if (!reports.length) return { released: 0, names: [] };
  await import_User.default.update(
    { manager_uuid: null },
    { where: { company_uuid, manager_uuid: gone_uuid }, transaction }
  );
  return { released: reports.length, names: reports.map((person) => person.name) };
}
async function searchManagers(company_uuid, person_uuid, term, limit = 20) {
  const rows = await import_User.default.findAll({
    where: { company_uuid },
    attributes: ["uuid", "first_name", "last_name", "email", "status", "company_uuid", "manager_uuid"],
    raw: true
  });
  const people = rows.map((row) => ({
    uuid: row.uuid,
    name: nameOf(row),
    manager_uuid: row.manager_uuid ?? null,
    company_uuid: row.company_uuid ?? null,
    status: row.status ?? null
  }));
  const emails = new Map(rows.map((row) => [row.uuid, row.email ?? null]));
  const person = people.find((entry) => entry.uuid === person_uuid);
  if (!person) return { candidates: [], total: 0, truncated: false };
  const currentUuid = person.manager_uuid ?? null;
  const needle = String(term ?? "").trim().toLowerCase();
  const matches = (entry) => !needle || entry.name.toLowerCase().includes(needle) || String(emails.get(entry.uuid) ?? "").toLowerCase().includes(needle);
  const eligible = (0, import_managerLine.eligibleManagers)(person, people).filter(matches);
  eligible.sort((a, b) => {
    if (a.uuid === currentUuid) return -1;
    if (b.uuid === currentUuid) return 1;
    return a.name.localeCompare(b.name);
  });
  const capped = Math.max(1, Math.min(Number(limit) || 20, 50));
  return {
    candidates: eligible.slice(0, capped).map((entry) => ({
      uuid: entry.uuid,
      name: entry.name,
      email: emails.get(entry.uuid) ?? null,
      status: entry.status ?? null,
      is_current: entry.uuid === currentUuid
    })),
    total: eligible.length,
    truncated: eligible.length > capped
  };
}
var C12ManagerService_default = { peopleOf, peopleWithSites, setManager, groupsFor, releaseReports, searchManagers };
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  groupsFor,
  peopleOf,
  peopleWithSites,
  releaseReports,
  searchManagers,
  setManager
});
