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
var C12MembershipGuards_exports = {};
__export(C12MembershipGuards_exports, {
  C12DepartmentRoomGuard: () => C12DepartmentRoomGuard,
  C12QueueLicenceGuard: () => C12QueueLicenceGuard,
  default: () => C12MembershipGuards_default
});
module.exports = __toCommonJS(C12MembershipGuards_exports);
var import_C12MembershipService = __toESM(require("../services/C12MembershipService"));
var import_auditSeam = require("../lib/c12/auditSeam");
const C12QueueLicenceGuard = async (req, res, next) => {
  try {
    const auth = req.auth;
    if (!auth?.company_uuid) return next();
    const body = req.body ?? {};
    const members = Array.isArray(body.members) ? body.members : [];
    if (!members.length) return next();
    const plan = await import_C12MembershipService.default.checkRoster(
      auth.company_uuid,
      body.uuid ?? body.id ?? body._id ?? null,
      members.map((member) => String(member?.user_uuid ?? member?.value ?? "").trim())
    );
    if (plan.ok) return next();
    await (0, import_auditSeam.recordC12)((0, import_auditSeam.c12Actor)(auth), {
      action: "c12.licence.join",
      entity_type: "queue",
      entity_uuid: body.uuid ?? null,
      summary: String(plan.message ?? "").slice(0, 200),
      outcome: "denied",
      status_code: 422
    });
    return res.status(422).json({
      success: false,
      message: plan.message,
      data: { code: plan.code, used: plan.used, licensed: plan.licensed, link: plan.link }
    });
  } catch (licenceError) {
    console.error(`[c12 licences] could not count seats, letting the save through: ${licenceError?.message || licenceError}`);
    return next();
  }
};
const C12DepartmentRoomGuard = async (req, res, next) => {
  try {
    const auth = req.auth;
    if (!auth?.company_uuid) return next();
    const body = req.body ?? {};
    const rooms = await import_C12MembershipService.default.roomsFor(auth.company_uuid, body?.site?.uuid ?? null);
    const verdict = import_C12MembershipService.default.checkDepartmentMembers(body.members, body.manager, rooms);
    if (!verdict.ok) {
      await (0, import_auditSeam.recordC12)((0, import_auditSeam.c12Actor)(auth), {
        action: "c12.room.member",
        entity_type: "department",
        entity_uuid: String(req.params?.uuid ?? "") || null,
        summary: String(verdict.message ?? "").slice(0, 200),
        outcome: "denied",
        status_code: 422
      });
      return res.status(422).json({ success: false, message: verdict.message });
    }
    if (verdict.members) body.members = verdict.members;
    return next();
  } catch (roomError) {
    console.error(`[c12 rooms] could not check department members, letting the save through: ${roomError?.message || roomError}`);
    return next();
  }
};
var C12MembershipGuards_default = { C12QueueLicenceGuard, C12DepartmentRoomGuard };
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  C12DepartmentRoomGuard,
  C12QueueLicenceGuard
});
