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
var defaultOffice_exports = {};
__export(defaultOffice_exports, {
  checkClearDefault: () => checkClearDefault,
  checkDeleteOffice: () => checkDeleteOffice,
  defaultOffice: () => defaultOffice,
  isDefaultOffice: () => isDefaultOffice,
  planDefaultChange: () => planDefaultChange,
  proposeDefaults: () => proposeDefaults,
  resolveOffice: () => resolveOffice,
  shouldBecomeDefault: () => shouldBecomeDefault,
  tooManyDefaults: () => tooManyDefaults
});
module.exports = __toCommonJS(defaultOffice_exports);
const isDefaultOffice = (office) => {
  const value = office?.is_default;
  if (value === true || value === 1) return true;
  const text = String(value ?? "").trim().toLowerCase();
  return text === "1" || text === "true" || text === "y" || text === "yes";
};
const live = (offices) => offices.filter((office) => !office.deleted_at);
const defaultOffice = (offices) => live(offices).find(isDefaultOffice);
const shouldBecomeDefault = (existing) => !defaultOffice(existing);
const checkDeleteOffice = (uuid, offices, successorUuid) => {
  const remaining = live(offices).filter((office) => office.uuid !== uuid);
  const target = live(offices).find((office) => office.uuid === uuid);
  if (!target) return { ok: false, code: "NOT_FOUND", message: "That location no longer exists." };
  if (!isDefaultOffice(target)) return { ok: true };
  if (!remaining.length) {
    return {
      ok: false,
      code: "LAST_OFFICE",
      message: "This is the only location. A company always has one, because numbers, people and phones that belong to no location fall back to it."
    };
  }
  if (!successorUuid) {
    return {
      ok: false,
      code: "NO_SUCCESSOR",
      message: `${target.name} is the default location. Choose which location takes over before deleting it.`
    };
  }
  if (!remaining.some((office) => office.uuid === successorUuid)) {
    return { ok: false, code: "NOT_FOUND", message: "The location you chose to take over does not exist." };
  }
  return { ok: true };
};
const checkClearDefault = (uuid, offices, successorUuid) => {
  const target = live(offices).find((office) => office.uuid === uuid);
  if (!target) return { ok: false, code: "NOT_FOUND", message: "That location no longer exists." };
  if (!isDefaultOffice(target)) return { ok: true };
  if (!successorUuid || successorUuid === uuid) {
    return {
      ok: false,
      code: "NO_SUCCESSOR",
      message: "Choose the location that becomes the default instead."
    };
  }
  if (!live(offices).some((office) => office.uuid === successorUuid)) {
    return { ok: false, code: "NOT_FOUND", message: "The location you chose does not exist." };
  }
  return { ok: true };
};
const planDefaultChange = (offices, newDefaultUuid) => ({
  clear: live(offices).filter((office) => isDefaultOffice(office) && office.uuid !== newDefaultUuid).map((office) => office.uuid),
  set: live(offices).some((office) => office.uuid === newDefaultUuid) ? newDefaultUuid : null
});
const resolveOffice = (ownSiteUuid, offices) => {
  const own = ownSiteUuid ? live(offices).find((office) => office.uuid === ownSiteUuid) : void 0;
  if (own) return own;
  return defaultOffice(offices) || null;
};
const proposeDefaults = (byCompany) => byCompany.filter((entry) => live(entry.offices).length > 0 && !defaultOffice(entry.offices)).map((entry) => {
  const oldest = live(entry.offices).slice().sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")))[0];
  return {
    company_uuid: entry.company_uuid,
    propose_uuid: oldest.uuid,
    propose_name: oldest.name,
    office_count: live(entry.offices).length
  };
});
const tooManyDefaults = (byCompany) => byCompany.map((entry) => ({ company_uuid: entry.company_uuid, offices: live(entry.offices).filter(isDefaultOffice) })).filter((entry) => entry.offices.length > 1);
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  checkClearDefault,
  checkDeleteOffice,
  defaultOffice,
  isDefaultOffice,
  planDefaultChange,
  proposeDefaults,
  resolveOffice,
  shouldBecomeDefault,
  tooManyDefaults
});
