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
var C12MembershipService_exports = {};
__export(C12MembershipService_exports, {
  checkDepartmentMembers: () => checkDepartmentMembers,
  checkRoster: () => checkRoster,
  currentMemberships: () => currentMemberships,
  default: () => C12MembershipService_default,
  leavingFreesSeat: () => leavingFreesSeat,
  licenceCeiling: () => licenceCeiling,
  roomsFor: () => roomsFor,
  seatState: () => seatState,
  summaryFor: () => summaryFor
});
module.exports = __toCommonJS(C12MembershipService_exports);
var import_sequelize = require("sequelize");
var import_Company = __toESM(require("../models/Company"));
var import_CompanyLicense = __toESM(require("../models/CompanyLicense"));
var import_QueueModel = __toESM(require("../models/QueueModel"));
var import_SipDevice = __toESM(require("../models/SipDevice"));
var import_contactCentreLicences = require("../lib/c12/contactCentreLicences");
var import_roomOperators = require("../lib/c12/roomOperators");
async function licenceCeiling(company_uuid) {
  const company = await import_Company.default.findOne({
    where: { uuid: company_uuid },
    attributes: ["uuid", "licenses"],
    raw: true
  });
  const bought = Number(company?.licenses);
  const rows = await import_CompanyLicense.default.findAll({
    where: { company_uuid, is_license_revoked: { [import_sequelize.Op.not]: true } },
    attributes: ["uuid"],
    raw: true
  });
  const provisioned = rows.length;
  const ceiling = Math.max(Number.isFinite(bought) ? bought : 0, provisioned);
  return ceiling > 0 ? ceiling : null;
}
async function currentMemberships(company_uuid) {
  const queues = await import_QueueModel.default.find({ company_uuid }).select({ _id: 1, members: 1 }).lean();
  const out = [];
  (queues || []).forEach((queue) => {
    const members = Array.isArray(queue?.members) ? queue.members : [];
    members.forEach((member) => {
      if ((0, import_roomOperators.isRoomMember)(member)) return;
      const userUuid = String(member?.user_uuid ?? member?.value ?? "").trim();
      if (userUuid) out.push({ queue_uuid: String(queue._id ?? ""), user_uuid: userUuid });
    });
  });
  return out;
}
async function seatState(company_uuid) {
  const [licensed, memberships] = await Promise.all([
    licenceCeiling(company_uuid),
    currentMemberships(company_uuid)
  ]);
  return { licensed, memberships };
}
async function checkRoster(company_uuid, queue_uuid, member_user_uuids) {
  const [licensed, all] = await Promise.all([
    licenceCeiling(company_uuid),
    currentMemberships(company_uuid)
  ]);
  const others = queue_uuid ? all.filter((entry) => entry.queue_uuid !== String(queue_uuid)) : all;
  const state = { licensed, memberships: others };
  const plan = (0, import_contactCentreLicences.planBulkJoin)(state, member_user_uuids.map((uuid) => String(uuid ?? "").trim()).filter(Boolean));
  return { ...plan, summary: (0, import_contactCentreLicences.seatSummary)(state) };
}
async function leavingFreesSeat(company_uuid, user_uuid, queue_uuid) {
  const memberships = await currentMemberships(company_uuid);
  return (0, import_contactCentreLicences.freesSeatOnLeave)(memberships, user_uuid, queue_uuid);
}
async function summaryFor(company_uuid) {
  const state = await seatState(company_uuid);
  return { summary: (0, import_contactCentreLicences.seatSummary)(state), used: (0, import_contactCentreLicences.usedSeats)(state.memberships), licensed: state.licensed ?? null };
}
async function roomsFor(company_uuid, site_uuid) {
  const rows = await import_SipDevice.default.findAll({
    where: { company_uuid },
    attributes: ["uuid", "sip_username", "site_uuid", "user_uuid", "label"],
    raw: true
  });
  const devices = rows.map((row) => ({
    uuid: row.uuid,
    label: row.label || "",
    sip_username: row.sip_username || "",
    site_uuid: row.site_uuid ?? null,
    user_uuid: row.user_uuid ?? null
  }));
  return (0, import_roomOperators.roomsForPicker)(devices, site_uuid ?? null);
}
function checkDepartmentMembers(members, manager, rooms) {
  const list = Array.isArray(members) ? members : [];
  const byUuid = new Map(rooms.map((device) => [device.uuid, device]));
  const byExtension = new Map(rooms.map((device) => [(0, import_roomOperators.roomAsMember)(device).value, device]));
  const marked = [];
  for (const member of list) {
    const device = member?.device_uuid && byUuid.get(member.device_uuid) || member?.member_kind === "room" && byExtension.get(String(member?.value ?? "")) || !member?.user_uuid && !member?.email && byExtension.get(String(member?.value ?? ""));
    const entry = device ? { ...(0, import_roomOperators.roomAsMember)(device), role: member?.role ?? null } : member;
    const verdict = (0, import_roomOperators.canRoomHoldRole)(entry, entry?.role);
    if (!verdict.ok) return { ok: false, message: verdict.message };
    marked.push(entry);
  }
  const managerEntry = manager && typeof manager === "object" ? manager : null;
  if (managerEntry) {
    const device = managerEntry.device_uuid && byUuid.get(managerEntry.device_uuid) || !managerEntry.user_uuid && !managerEntry.email && byExtension.get(String(managerEntry.value ?? ""));
    const resolved = device ? (0, import_roomOperators.roomAsMember)(device) : managerEntry;
    const verdict = (0, import_roomOperators.checkGroupManager)(resolved);
    if (!verdict.ok) return { ok: false, message: verdict.message };
  }
  return { ok: true, members: marked };
}
var C12MembershipService_default = {
  licenceCeiling,
  currentMemberships,
  seatState,
  checkRoster,
  leavingFreesSeat,
  summaryFor,
  roomsFor,
  checkDepartmentMembers
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  checkDepartmentMembers,
  checkRoster,
  currentMemberships,
  leavingFreesSeat,
  licenceCeiling,
  roomsFor,
  seatState,
  summaryFor
});
