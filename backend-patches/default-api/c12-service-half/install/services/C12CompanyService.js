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
var C12CompanyService_exports = {};
__export(C12CompanyService_exports, {
  clearDefault: () => clearDefault,
  companyCallerIdName: () => companyCallerIdName,
  default: () => C12CompanyService_default,
  deleteOffice: () => deleteOffice,
  ensureDefaultOffice: () => ensureDefaultOffice,
  makeDefault: () => makeDefault,
  officesOf: () => officesOf,
  resolveForNumber: () => resolveForNumber,
  setCompanyCallerIdName: () => setCompanyCallerIdName,
  setNumberCallerIdName: () => setNumberCallerIdName
});
module.exports = __toCommonJS(C12CompanyService_exports);
var import_database = require("../config/database");
var import_Company = __toESM(require("../models/Company"));
var import_Site = __toESM(require("../models/Site"));
var import_DIDNumber = __toESM(require("../models/DIDNumber"));
var import_callerIdName = require("../lib/c12/callerIdName");
var import_defaultOffice = require("../lib/c12/defaultOffice");
const SAFE_DB = /^[A-Za-z0-9_]+$/;
async function companyCallerIdName(company_uuid) {
  const company = await import_Company.default.findOne({
    where: { uuid: company_uuid },
    attributes: ["uuid", "caller_id_name", "db_name"],
    raw: true
  });
  const fromColumn = (0, import_callerIdName.normaliseCallerIdName)(company?.caller_id_name);
  if (fromColumn) return { name: fromColumn, source: "column" };
  const db = String(company?.db_name ?? "").trim();
  if (db && SAFE_DB.test(db)) {
    try {
      const [rows] = await import_database.sequelize.query(
        `SELECT settings FROM \`${db}\`.\`company_settings\` WHERE section = ? LIMIT 1`,
        { replacements: [import_callerIdName.CALLER_ID_NAME_SECTION] }
      );
      const row = Array.isArray(rows) ? rows[0] : null;
      const raw = typeof row?.settings === "string" ? JSON.parse(row.settings) : row?.settings;
      const legacy = (0, import_callerIdName.normaliseCallerIdName)(raw?.name);
      if (legacy && (0, import_callerIdName.checkCallerIdName)(legacy).ok) return { name: legacy, source: "legacy_section" };
    } catch (error) {
    }
  }
  return { name: null, source: "none" };
}
async function setCompanyCallerIdName(company_uuid, value) {
  const name = (0, import_callerIdName.normaliseCallerIdName)(value);
  const verdict = (0, import_callerIdName.checkCallerIdName)(name);
  if (!verdict.ok) return { ok: false, code: verdict.code, message: verdict.message };
  await import_Company.default.update({ caller_id_name: name || null }, { where: { uuid: company_uuid } });
  return { ok: true, name: name || null };
}
async function setNumberCallerIdName(company_uuid, number_uuid, value) {
  const name = (0, import_callerIdName.normaliseCallerIdName)(value);
  const verdict = (0, import_callerIdName.checkCallerIdName)(name);
  if (!verdict.ok) return { ok: false, code: verdict.code, message: verdict.message };
  const number = await import_DIDNumber.default.findOne({
    where: { uuid: number_uuid, company_uuid },
    attributes: ["uuid"],
    raw: true
  });
  if (!number) return { ok: false, code: "NOT_FOUND", message: "That number is not on this account." };
  await import_DIDNumber.default.update(
    { caller_id_name: name || null },
    { where: { uuid: number_uuid, company_uuid } }
  );
  return { ok: true, name: name || null };
}
async function resolveForNumber(company_uuid, number_uuid) {
  const [number, company] = await Promise.all([
    import_DIDNumber.default.findOne({ where: { uuid: number_uuid, company_uuid }, attributes: ["caller_id_name"], raw: true }),
    companyCallerIdName(company_uuid)
  ]);
  return (0, import_callerIdName.resolveCallerIdName)({ number_name: number?.caller_id_name ?? null, company_name: company.name });
}
async function officesOf(company_uuid, transaction) {
  const rows = await import_Site.default.findAll({
    where: { company_uuid },
    attributes: ["uuid", "name", "is_default", "created_at", "deleted_at"],
    raw: true,
    paranoid: false,
    transaction
  });
  return rows.map((row) => ({
    uuid: row.uuid,
    name: row.name,
    is_default: row.is_default,
    created_at: row.created_at ? String(row.created_at) : null,
    deleted_at: row.deleted_at ? String(row.deleted_at) : null
  }));
}
async function makeDefault(company_uuid, site_uuid) {
  return import_database.sequelize.transaction(async (transaction) => {
    const offices = await officesOf(company_uuid, transaction);
    const plan = (0, import_defaultOffice.planDefaultChange)(offices, site_uuid);
    if (!plan.set) {
      return { ok: false, code: "NOT_FOUND", message: "That location is not in this company." };
    }
    for (const uuid of plan.clear) {
      await import_Site.default.update({ is_default: "0" }, { where: { uuid, company_uuid }, transaction });
    }
    await import_Site.default.update({ is_default: "1" }, { where: { uuid: plan.set, company_uuid }, transaction });
    return { ok: true, default_uuid: plan.set };
  });
}
async function deleteOffice(company_uuid, site_uuid, successor_uuid) {
  return import_database.sequelize.transaction(async (transaction) => {
    const offices = await officesOf(company_uuid, transaction);
    const verdict = (0, import_defaultOffice.checkDeleteOffice)(site_uuid, offices, successor_uuid ?? null);
    if (!verdict.ok) return verdict;
    const target = offices.find((office) => office.uuid === site_uuid);
    const handingOver = !!target && !!successor_uuid && !!(0, import_defaultOffice.defaultOffice)(offices) && (0, import_defaultOffice.defaultOffice)(offices).uuid === site_uuid;
    if (handingOver) {
      await import_Site.default.update({ is_default: "0" }, { where: { uuid: site_uuid, company_uuid }, transaction });
      await import_Site.default.update({ is_default: "1" }, { where: { uuid: successor_uuid, company_uuid }, transaction });
    }
    await import_Site.default.destroy({ where: { uuid: site_uuid, company_uuid }, transaction });
    return { ok: true, new_default_uuid: handingOver ? successor_uuid : null };
  });
}
async function clearDefault(company_uuid, site_uuid, successor_uuid) {
  const offices = await officesOf(company_uuid);
  const verdict = (0, import_defaultOffice.checkClearDefault)(site_uuid, offices, successor_uuid ?? null);
  if (!verdict.ok) return verdict;
  return makeDefault(company_uuid, successor_uuid);
}
async function ensureDefaultOffice(company_uuid, new_site_uuid, transaction) {
  const offices = await officesOf(company_uuid, transaction);
  if (!(0, import_defaultOffice.shouldBecomeDefault)(offices)) return false;
  await import_Site.default.update({ is_default: "1" }, { where: { uuid: new_site_uuid, company_uuid }, transaction });
  return true;
}
var C12CompanyService_default = {
  companyCallerIdName,
  setCompanyCallerIdName,
  setNumberCallerIdName,
  resolveForNumber,
  officesOf,
  makeDefault,
  deleteOffice,
  clearDefault,
  ensureDefaultOffice
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  clearDefault,
  companyCallerIdName,
  deleteOffice,
  ensureDefaultOffice,
  makeDefault,
  officesOf,
  resolveForNumber,
  setCompanyCallerIdName,
  setNumberCallerIdName
});
