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
var C12ExtensionService_exports = {};
__export(C12ExtensionService_exports, {
  allocateExtension: () => allocateExtension,
  checkExtensionFor: () => checkExtensionFor,
  default: () => C12ExtensionService_default,
  gatherHolders: () => gatherHolders,
  nextFreeFor: () => nextFreeFor,
  poolAndOffices: () => poolAndOffices,
  prefixOverlapsFor: () => prefixOverlapsFor
});
module.exports = __toCommonJS(C12ExtensionService_exports);
var import_sequelize = require("sequelize");
var import_database = require("../config/database");
var import_User = __toESM(require("../models/User"));
var import_Company = __toESM(require("../models/Company"));
var import_Site = __toESM(require("../models/Site"));
var import_SipDevice = __toESM(require("../models/SipDevice"));
var import_QueueModel = __toESM(require("../models/QueueModel"));
var import_extensionPool = require("../lib/c12/extensionPool");
var import_roomOperators = require("../lib/c12/roomOperators");
const SAFE_DB = /^[A-Za-z0-9_]+$/;
const personName = (row) => [row?.first_name, row?.last_name].filter(Boolean).join(" ").trim() || String(row?.email ?? "somebody");
async function poolAndOffices(company_uuid) {
  const company = await import_Company.default.findOne({
    where: { uuid: company_uuid },
    attributes: ["uuid", "extension_pool_start", "extension_pool_end"],
    raw: true
  });
  const start = (0, import_extensionPool.normaliseExtension)(company?.extension_pool_start);
  const end = (0, import_extensionPool.normaliseExtension)(company?.extension_pool_end);
  const pool = start && end ? { start, end } : null;
  const sites = await import_Site.default.findAll({
    where: { company_uuid },
    attributes: ["uuid", "name", "extension_prefix", "extension_range_start", "extension_range_end"],
    raw: true
  });
  return {
    pool,
    offices: sites.map((site) => ({
      site_uuid: site.uuid,
      name: site.name,
      prefix: site.extension_prefix ?? null,
      range_start: site.extension_range_start ?? null,
      range_end: site.extension_range_end ?? null
    }))
  };
}
async function gatherHolders(company_uuid, transaction) {
  const holders = [];
  const sources = { people: false, rooms: false, departments: false, contact_centres: false };
  const people = await import_User.default.findAll({
    where: { company_uuid, extension: { [import_sequelize.Op.ne]: "" } },
    attributes: ["uuid", "first_name", "last_name", "email", "extension", "site_uuid"],
    raw: true,
    transaction,
    lock: transaction ? transaction.LOCK.UPDATE : void 0
  });
  sources.people = true;
  people.forEach((row) => {
    const extension = (0, import_extensionPool.normaliseExtension)(row.extension);
    if (extension) {
      holders.push({ kind: "person", uuid: row.uuid, name: personName(row), extension, site_uuid: row.site_uuid });
    }
  });
  const devices = await import_SipDevice.default.findAll({
    where: { company_uuid, user_uuid: null },
    attributes: ["uuid", "sip_username", "site_uuid"],
    raw: true,
    transaction
  });
  sources.rooms = true;
  devices.forEach((row) => {
    const extension = (0, import_roomOperators.extensionOfLogin)(row.sip_username);
    if (extension && (0, import_extensionPool.hasExtensionShape)(extension)) {
      holders.push({
        kind: "room",
        uuid: row.uuid,
        name: `Room ${extension}`,
        extension,
        site_uuid: row.site_uuid
      });
    }
  });
  const company = await import_Company.default.findOne({
    where: { uuid: company_uuid },
    attributes: ["uuid", "db_name"],
    raw: true,
    transaction
  });
  const db = String(company?.db_name ?? "").trim();
  if (db && SAFE_DB.test(db)) {
    try {
      const [rows] = await import_database.sequelize.query(
        `SELECT uuid, name, extension FROM \`${db}\`.\`ring_groups\` WHERE extension IS NOT NULL AND extension <> ''`
      );
      sources.departments = true;
      (Array.isArray(rows) ? rows : []).forEach((row) => {
        const extension = (0, import_extensionPool.normaliseExtension)(row.extension);
        if (extension) {
          holders.push({ kind: "department", uuid: String(row.uuid ?? ""), name: row.name || "a department", extension });
        }
      });
    } catch (error) {
      console.warn(`[c12 extensions] could not read ${db}.ring_groups: ${error?.message || error}`);
    }
  }
  try {
    const queues = await import_QueueModel.default.find({ company_uuid }).select({ _id: 1, name: 1, extension: 1 }).lean();
    sources.contact_centres = true;
    (queues || []).forEach((row) => {
      const extension = (0, import_extensionPool.normaliseExtension)(row.extension);
      if (extension) {
        holders.push({
          kind: "contact_centre",
          uuid: String(row._id ?? ""),
          name: row.name || "a contact centre",
          extension
        });
      }
    });
  } catch (error) {
    console.warn(`[c12 extensions] could not read queues in MongoDB: ${error?.message || error}`);
  }
  const partial = !sources.people || !sources.rooms || !sources.departments || !sources.contact_centres;
  return { holders, sources, partial };
}
async function checkExtensionFor(input) {
  const [{ pool, offices }, gathered] = await Promise.all([
    poolAndOffices(input.company_uuid),
    gatherHolders(input.company_uuid)
  ]);
  const verdict = (0, import_extensionPool.checkExtension)({
    extension: input.extension,
    site_uuid: input.site_uuid ?? null,
    pool,
    offices,
    holders: gathered.holders,
    ignore_uuid: input.ignore_uuid ?? null
  });
  return { ...verdict, partial: gathered.partial };
}
async function nextFreeFor(company_uuid, site_uuid) {
  const [{ pool, offices }, gathered] = await Promise.all([
    poolAndOffices(company_uuid),
    gatherHolders(company_uuid)
  ]);
  return {
    extension: (0, import_extensionPool.nextFreeExtension)({ site_uuid: site_uuid ?? null, pool, offices, holders: gathered.holders }),
    partial: gathered.partial
  };
}
async function prefixOverlapsFor(company_uuid, proposed) {
  const { pool, offices } = await poolAndOffices(company_uuid);
  const merged = proposed ? [...offices.filter((office) => office.site_uuid !== proposed.site_uuid), proposed] : offices;
  return (0, import_extensionPool.findPrefixOverlaps)(merged, pool);
}
const DUPLICATE_CODES = ["ER_DUP_ENTRY", "SQLITE_CONSTRAINT"];
const isDuplicate = (error) => DUPLICATE_CODES.includes(String(error?.original?.code ?? error?.parent?.code ?? error?.code ?? "")) || String(error?.name ?? "") === "SequelizeUniqueConstraintError";
async function allocateExtension(input) {
  const attempt = async () => import_database.sequelize.transaction(async (transaction) => {
    const { pool, offices } = await poolAndOffices(input.company_uuid);
    const gathered = await gatherHolders(input.company_uuid, transaction);
    if (gathered.partial) {
      return {
        ok: false,
        code: "UNREADABLE",
        message: "The extensions already in use could not all be read just now, so this number was not given out. Nothing was changed. Please try again."
      };
    }
    const verdict = (0, import_extensionPool.checkExtension)({
      extension: input.extension,
      site_uuid: input.site_uuid ?? null,
      pool,
      offices,
      holders: gathered.holders,
      ignore_uuid: input.ignore_uuid ?? input.user_uuid
    });
    if (!verdict.ok) {
      return { ok: false, code: verdict.code, message: verdict.message, holder: verdict.holder };
    }
    const extension = (0, import_extensionPool.normaliseExtension)(input.extension);
    await import_User.default.update(
      { extension },
      { where: { uuid: input.user_uuid, company_uuid: input.company_uuid }, transaction }
    );
    return { ok: true, extension };
  });
  try {
    return await attempt();
  } catch (error) {
    if (!isDuplicate(error)) throw error;
    try {
      return await attempt();
    } catch (retryError) {
      if (!isDuplicate(retryError)) throw retryError;
      return {
        ok: false,
        code: "IN_USE",
        message: `${(0, import_extensionPool.normaliseExtension)(input.extension)} was taken by somebody else while this was being saved. Nothing was changed. Please choose another number.`
      };
    }
  }
}
var C12ExtensionService_default = {
  poolAndOffices,
  gatherHolders,
  checkExtensionFor,
  nextFreeFor,
  prefixOverlapsFor,
  allocateExtension
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  allocateExtension,
  checkExtensionFor,
  gatherHolders,
  nextFreeFor,
  poolAndOffices,
  prefixOverlapsFor
});
