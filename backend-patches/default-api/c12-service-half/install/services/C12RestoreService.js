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
var C12RestoreService_exports = {};
__export(C12RestoreService_exports, {
  EXTENSION_TAKEN_SINCE_REMOVAL: () => EXTENSION_TAKEN_SINCE_REMOVAL,
  NO_FREE_EXTENSION: () => NO_FREE_EXTENSION,
  applyMove: () => applyMove,
  default: () => C12RestoreService_default,
  planRestore: () => planRestore,
  restoreOptions: () => restoreOptions
});
module.exports = __toCommonJS(C12RestoreService_exports);
var import_sequelize = require("sequelize");
var import_User = __toESM(require("../models/User"));
var import_extensionPool = require("../lib/c12/extensionPool");
var import_C12ExtensionService = require("./C12ExtensionService");
const EXTENSION_TAKEN_SINCE_REMOVAL = "EXTENSION_TAKEN_SINCE_REMOVAL";
const NO_FREE_EXTENSION = "NO_FREE_EXTENSION";
const TRUE_SHAPES = ["1", "true", "yes", "y", "on", "next-free", "next_free"];
const restoreOptions = (req) => {
  const raw = req?.body?.use_next_free_extension ?? req?.body?.extension ?? null;
  if (raw === true) return { use_next_free_extension: true };
  return { use_next_free_extension: TRUE_SHAPES.includes(String(raw ?? "").trim().toLowerCase()) };
};
const holderWord = (kind) => {
  if (kind === "person") return "the person";
  if (kind === "room") return "the room phone";
  if (kind === "department") return "the department";
  if (kind === "contact_centre") return "the contact centre";
  return "";
};
const fullName = (row) => `${row?.first_name ?? ""} ${row?.last_name ?? ""}`.trim() || String(row?.uuid ?? "");
async function planRestore(company_uuid, uuid, options) {
  const row = await import_User.default.findOne({
    where: { uuid, company_uuid },
    attributes: ["uuid", "first_name", "last_name", "extension", "site_uuid", "deleted_at"],
    paranoid: false,
    raw: true
  });
  if (!row || !row.deleted_at) return {};
  const extension = (0, import_extensionPool.normaliseExtension)(row.extension);
  if (!extension) return {};
  const gathered = await (0, import_C12ExtensionService.gatherHolders)(company_uuid);
  const holder = (0, import_extensionPool.findHolder)(extension, gathered.holders, uuid);
  if (!holder) return {};
  const free = await (0, import_C12ExtensionService.nextFreeFor)(company_uuid, row.site_uuid ?? null);
  const next = free.extension;
  if (options?.use_next_free_extension) {
    if (!next) {
      return {
        refusal: {
          ok: false,
          status: 409,
          code: NO_FREE_EXTENSION,
          message: `Extension ${extension} now belongs to ${holderWord(holder.kind)} ${holder.name}, and this office has no free extension left to move them to. Free a number first.`,
          data: {
            code: NO_FREE_EXTENSION,
            holder: { kind: holder.kind, name: holder.name, extension },
            person: { uuid, name: fullName(row), extension },
            next_free_extension: null,
            retry: null
          }
        }
      };
    }
    return { move: { from: extension, to: next } };
  }
  return {
    refusal: {
      ok: false,
      status: 409,
      code: EXTENSION_TAKEN_SINCE_REMOVAL,
      message: `Extension ${extension} now belongs to ${holderWord(holder.kind)} ${holder.name}. ` + (next ? `Restore ${fullName(row)} on ${next}, the next free extension, or free ${extension} first.` : `Free ${extension} first \u2014 this office has no free extension to offer instead.`),
      data: {
        code: EXTENSION_TAKEN_SINCE_REMOVAL,
        holder: { kind: holder.kind, name: holder.name, extension },
        person: { uuid, name: fullName(row), extension },
        next_free_extension: next,
        retry: next ? { use_next_free_extension: true } : null
      }
    }
  };
}
async function applyMove(company_uuid, uuid, move, transaction) {
  await import_User.default.update(
    { extension: move.to },
    {
      where: { uuid, company_uuid, deleted_at: { [import_sequelize.Op.ne]: null } },
      paranoid: false,
      transaction
    }
  );
}
var C12RestoreService_default = { planRestore, applyMove, restoreOptions, EXTENSION_TAKEN_SINCE_REMOVAL, NO_FREE_EXTENSION };
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  EXTENSION_TAKEN_SINCE_REMOVAL,
  NO_FREE_EXTENSION,
  applyMove,
  planRestore,
  restoreOptions
});
