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
var C12StructureController_exports = {};
__export(C12StructureController_exports, {
  default: () => C12StructureController
});
module.exports = __toCommonJS(C12StructureController_exports);
var import_BaseController = __toESM(require("./BaseController"));
var import_CommonHelper = __toESM(require("../helpers/CommonHelper"));
var import_C12ExtensionService = __toESM(require("../services/C12ExtensionService"));
var import_C12ManagerService = __toESM(require("../services/C12ManagerService"));
var import_C12CompanyService = __toESM(require("../services/C12CompanyService"));
var import_C12MembershipService = __toESM(require("../services/C12MembershipService"));
var import_auditSeam = require("../lib/c12/auditSeam");
var import_callerIdName = require("../lib/c12/callerIdName");
var import_refusalStatus = require("../lib/c12/refusalStatus");
class C12StructureController extends import_BaseController.default {
  async actor(req) {
    const auth = req.auth;
    let client_ip = null;
    try {
      client_ip = await import_CommonHelper.default.getClientIp(req);
    } catch {
      client_ip = null;
    }
    return (0, import_auditSeam.c12Actor)(auth, client_ip);
  }
  /** One place so a refusal is never recorded with a different shape. */
  async refused(req, action, entity_type, entity_uuid, summary, status_code = 422) {
    await (0, import_auditSeam.recordC12)(await this.actor(req), {
      action,
      entity_type,
      entity_uuid,
      summary,
      outcome: "denied",
      status_code
    });
  }
  /* ---- Extensions ------------------------------------------------------ */
  /** GET /api/c12/extension/next-free?office=<site_uuid> */
  nextFreeExtension = async (req, res) => {
    const { company_uuid } = req.auth;
    const office = String(req.query?.office ?? "").trim() || null;
    const { extension, partial } = await import_C12ExtensionService.default.nextFreeFor(company_uuid, office);
    if (!extension) {
      return super.sendSuccess(res, "No free extension in this range", {
        extension: null,
        partial,
        message: partial ? "The numbers already in use could not all be read, so no suggestion is being made." : "Every number in this location's range is taken. Widen the range, or free one up."
      });
    }
    return super.sendSuccess(res, "Next free extension", { extension, partial });
  };
  /** POST /api/c12/extension/check  { extension, site_uuid?, ignore_uuid? } */
  checkExtension = async (req, res) => {
    const { company_uuid } = req.auth;
    const verdict = await import_C12ExtensionService.default.checkExtensionFor({
      company_uuid,
      extension: req.body?.extension,
      site_uuid: req.body?.site_uuid ?? null,
      ignore_uuid: req.body?.ignore_uuid ?? null
    });
    return super.sendSuccess(res, verdict.ok ? "Free" : "Not available", verdict);
  };
  /** PUT /api/c12/extension/:user_uuid  { extension, site_uuid? } */
  setExtension = async (req, res) => {
    const { company_uuid } = req.auth;
    const user_uuid = String(req.params?.user_uuid ?? "").trim();
    if (!user_uuid) return super.sendError(res, "Which person?");
    const result = await import_C12ExtensionService.default.allocateExtension({
      company_uuid,
      user_uuid,
      extension: req.body?.extension,
      site_uuid: req.body?.site_uuid ?? null,
      ignore_uuid: user_uuid
    });
    if (!result.ok) {
      const status = (0, import_refusalStatus.statusForC12Refusal)(result.code);
      await this.refused(req, "c12.extension.set", "user", user_uuid, String(result.message ?? "").slice(0, 200), status);
      return super.sendError(res, result.message || "That extension cannot be used.", {
        code: result.code,
        holder: result.holder ?? null
      }, status);
    }
    return super.sendSuccess(res, "Extension saved", { extension: result.extension });
  };
  /** POST /api/c12/office/:site_uuid/extension-range  { prefix?, range_start?, range_end? } */
  setOfficeRange = async (req, res) => {
    const { company_uuid } = req.auth;
    const site_uuid = String(req.params?.site_uuid ?? "").trim();
    const body = req.body ?? {};
    const proposed = {
      site_uuid,
      name: String(body.name ?? "this location"),
      prefix: body.prefix ?? null,
      range_start: body.range_start ?? null,
      range_end: body.range_end ?? null
    };
    const overlaps = await import_C12ExtensionService.default.prefixOverlapsFor(company_uuid, proposed);
    if (overlaps.length) {
      const message = overlaps.map((overlap) => overlap.message).join(" ");
      await this.refused(req, "c12.office.range", "site", site_uuid, message.slice(0, 200), 409);
      return super.sendError(res, message, { code: "OVERLAP", overlaps }, 409);
    }
    const Site = require("../models/Site").default;
    await Site.update(
      {
        extension_prefix: body.prefix ?? null,
        extension_range_start: body.range_start ?? null,
        extension_range_end: body.range_end ?? null
      },
      { where: { uuid: site_uuid, company_uuid } }
    );
    return super.sendSuccess(res, "Extension range saved", proposed);
  };
  /** GET /api/c12/extension/pool */
  extensionPool = async (req, res) => {
    const { company_uuid } = req.auth;
    const { pool, offices } = await import_C12ExtensionService.default.poolAndOffices(company_uuid);
    return super.sendSuccess(res, "Extension pool", { pool, offices });
  };
  /** POST /api/c12/extension/pool  { start, end } */
  setExtensionPool = async (req, res) => {
    const { company_uuid } = req.auth;
    const body = req.body ?? {};
    const Company = require("../models/Company").default;
    await Company.update(
      {
        extension_pool_start: String(body.start ?? "").trim() || null,
        extension_pool_end: String(body.end ?? "").trim() || null
      },
      { where: { uuid: company_uuid } }
    );
    return super.sendSuccess(res, "Extension range saved");
  };
  /* ---- The manager line ------------------------------------------------ */
  /** PUT /api/user/:uuid/manager  { manager_uuid | null }
   *
   *  Deliberately NOT a field on /api/user/update: that handler destructures
   *  a fixed key list and replaces the record, and eight other callers share
   *  it. One field, one route, nothing else can move through it. */
  setManager = async (req, res) => {
    const { company_uuid } = req.auth;
    const person_uuid = String(req.params?.uuid ?? "").trim();
    const raw = req.body?.manager_uuid;
    const manager_uuid = raw === null || raw === void 0 || String(raw).trim() === "" ? null : String(raw).trim();
    const result = await import_C12ManagerService.default.setManager(company_uuid, person_uuid, manager_uuid);
    if (!result.ok) {
      const status = (0, import_refusalStatus.statusForC12Refusal)(result.code);
      await this.refused(req, "c12.manager.set", "user", person_uuid, String(result.message ?? "").slice(0, 200), status);
      return super.sendError(res, result.message || "That manager cannot be set.", { code: result.code }, status);
    }
    return super.sendSuccess(res, manager_uuid ? "Manager saved" : "Manager cleared", {
      manager_uuid: result.manager_uuid ?? null,
      manager_name: result.manager_name ?? null
    });
  };
  /** GET /api/c12/people/search?person=<uuid>&q=<term>&limit=<n>
   *
   *  The manager picker's only source. It answers with people this ONE person
   *  may report to, already filtered for company, self and loops, so the list
   *  cannot offer something the save refuses. The save still re-checks. */
  searchManagers = async (req, res) => {
    const { company_uuid } = req.auth;
    const person_uuid = String(req.query?.person ?? "").trim();
    if (!person_uuid) return super.sendError(res, "Which person?");
    const result = await import_C12ManagerService.default.searchManagers(
      company_uuid,
      person_uuid,
      req.query?.q ?? "",
      Number(req.query?.limit ?? 20)
    );
    return super.sendSuccess(res, "People who could be the manager", result);
  };
  /** GET /api/c12/people/by-manager - the grouped list, Unassigned included. */
  peopleByManager = async (req, res) => {
    const { company_uuid } = req.auth;
    const grouped = await import_C12ManagerService.default.groupsFor(company_uuid);
    return super.sendSuccess(res, "People by manager", grouped);
  };
  /* ---- The caller-ID name ---------------------------------------------- */
  /** GET /api/c12/company/caller-id-name */
  getCompanyCallerIdName = async (req, res) => {
    const { company_uuid } = req.auth;
    const current = await import_C12CompanyService.default.companyCallerIdName(company_uuid);
    return super.sendSuccess(res, "Company caller ID name", {
      ...current,
      caveat: import_callerIdName.CALLER_ID_DISPLAY_CAVEAT
    });
  };
  /** POST /api/c12/company/caller-id-name  { name } */
  setCompanyCallerIdName = async (req, res) => {
    const { company_uuid } = req.auth;
    const result = await import_C12CompanyService.default.setCompanyCallerIdName(company_uuid, req.body?.name);
    if (!result.ok) {
      const status = (0, import_refusalStatus.statusForC12Refusal)(result.code);
      await this.refused(req, "c12.caller_id_name.company", "company", company_uuid, String(result.message ?? "").slice(0, 200), status);
      return super.sendError(res, result.message || "That name cannot be used.", { code: result.code }, status);
    }
    return super.sendSuccess(res, "Caller ID name saved", { name: result.name, caveat: import_callerIdName.CALLER_ID_DISPLAY_CAVEAT });
  };
  /** POST /api/c12/number/:uuid/caller-id-name  { name } */
  setNumberCallerIdName = async (req, res) => {
    const { company_uuid } = req.auth;
    const number_uuid = String(req.params?.uuid ?? "").trim();
    const result = await import_C12CompanyService.default.setNumberCallerIdName(company_uuid, number_uuid, req.body?.name);
    if (!result.ok) {
      const status = (0, import_refusalStatus.statusForC12Refusal)(result.code);
      await this.refused(req, "c12.caller_id_name.number", "did_number", number_uuid, String(result.message ?? "").slice(0, 200), status);
      return super.sendError(res, result.message || "That name cannot be used.", { code: result.code }, status);
    }
    const resolution = await import_C12CompanyService.default.resolveForNumber(company_uuid, number_uuid);
    return super.sendSuccess(res, "Caller ID name saved", {
      name: result.name,
      in_force: resolution,
      caveat: import_callerIdName.CALLER_ID_DISPLAY_CAVEAT
    });
  };
  /* ---- The default office ---------------------------------------------- */
  /** POST /api/c12/office/:site_uuid/make-default */
  makeDefaultOffice = async (req, res) => {
    const { company_uuid } = req.auth;
    const site_uuid = String(req.params?.site_uuid ?? "").trim();
    const result = await import_C12CompanyService.default.makeDefault(company_uuid, site_uuid);
    if (!result.ok) {
      const status = (0, import_refusalStatus.statusForC12Refusal)(result.code);
      await this.refused(req, "c12.office.default", "site", site_uuid, String(result.message ?? "").slice(0, 200), status);
      return super.sendError(res, result.message || "That location cannot become the default.", { code: result.code }, status);
    }
    return super.sendSuccess(res, "Default location saved", { default_uuid: result.default_uuid });
  };
  /** DELETE /api/c12/office/:site_uuid?successor=<uuid> */
  deleteOffice = async (req, res) => {
    const { company_uuid } = req.auth;
    const site_uuid = String(req.params?.site_uuid ?? "").trim();
    const successor = String(req.query?.successor ?? req.body?.successor_uuid ?? "").trim() || null;
    const result = await import_C12CompanyService.default.deleteOffice(company_uuid, site_uuid, successor);
    if (!result.ok) {
      const status = (0, import_refusalStatus.statusForC12Refusal)(result.code);
      await this.refused(req, "c12.office.delete", "site", site_uuid, String(result.message ?? "").slice(0, 200), status);
      return super.sendError(res, result.message || "That location cannot be deleted.", { code: result.code }, status);
    }
    return super.sendSuccess(res, "Location deleted", { new_default_uuid: result.new_default_uuid ?? null });
  };
  /* ---- Contact-centre licences and room members ------------------------ */
  /** GET /api/c12/contact-centre/licences */
  licenceSummary = async (req, res) => {
    const { company_uuid } = req.auth;
    return super.sendSuccess(res, "Contact-centre licences", await import_C12MembershipService.default.summaryFor(company_uuid));
  };
  /** POST /api/c12/contact-centre/check-roster  { queue_uuid?, user_uuids[] } */
  checkRoster = async (req, res) => {
    const { company_uuid } = req.auth;
    const body = req.body ?? {};
    const plan = await import_C12MembershipService.default.checkRoster(
      company_uuid,
      body.queue_uuid ?? null,
      Array.isArray(body.user_uuids) ? body.user_uuids : []
    );
    if (!plan.ok) {
      await this.refused(req, "c12.licence.join", "queue", body.queue_uuid ?? null, String(plan.message ?? "").slice(0, 200), 409);
      return super.sendError(res, plan.message || "No contact-centre licences left.", plan, 409);
    }
    return super.sendSuccess(res, "Licences available", plan);
  };
  /** GET /api/c12/rooms?office=<site_uuid> - the rooms a picker may offer. */
  rooms = async (req, res) => {
    const { company_uuid } = req.auth;
    const office = String(req.query?.office ?? "").trim() || null;
    const devices = await import_C12MembershipService.default.roomsFor(company_uuid, office);
    return super.sendSuccess(res, "Room phones", { rooms: devices });
  };
}
