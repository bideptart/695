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
var extensionPool_exports = {};
__export(extensionPool_exports, {
  EMERGENCY_CODES: () => EMERGENCY_CODES,
  FEATURE_CODES: () => FEATURE_CODES,
  MAX_EXTENSION_LENGTH: () => MAX_EXTENSION_LENGTH,
  MIN_EXTENSION_LENGTH: () => MIN_EXTENSION_LENGTH,
  checkExtension: () => checkExtension,
  duplicateExtensions: () => duplicateExtensions,
  findHolder: () => findHolder,
  findPrefixOverlaps: () => findPrefixOverlaps,
  hasExtensionShape: () => hasExtensionShape,
  hasPool: () => hasPool,
  isInPool: () => isInPool,
  isReservedExtension: () => isReservedExtension,
  nextFreeExtension: () => nextFreeExtension,
  normaliseExtension: () => normaliseExtension,
  officeRange: () => officeRange,
  reservedInUse: () => reservedInUse
});
module.exports = __toCommonJS(extensionPool_exports);
const EMERGENCY_CODES = ["911", "112", "999", "988", "000", "0"];
const FEATURE_CODES = ["*97"];
const MIN_EXTENSION_LENGTH = 3;
const MAX_EXTENSION_LENGTH = 6;
const HOLDER_WORD = {
  person: "the person",
  room: "the room phone",
  department: "the department",
  contact_centre: "the contact centre"
};
const normaliseExtension = (value) => String(value ?? "").trim();
const hasExtensionShape = (value) => {
  const text = normaliseExtension(value);
  if (!/^[0-9]+$/.test(text)) return false;
  return text.length >= MIN_EXTENSION_LENGTH && text.length <= MAX_EXTENSION_LENGTH;
};
const isReservedExtension = (value) => {
  const text = normaliseExtension(value);
  if (!text) return false;
  if (FEATURE_CODES.includes(text)) return true;
  return EMERGENCY_CODES.some((code) => text === code || text.startsWith(code));
};
const hasPool = (pool) => !!pool && hasExtensionShape(pool.start) && hasExtensionShape(pool.end) && Number(pool.start) <= Number(pool.end);
const isInPool = (value, pool) => {
  if (!hasPool(pool)) return true;
  const n = Number(normaliseExtension(value));
  return n >= Number(pool.start) && n <= Number(pool.end);
};
const officeRange = (office, pool) => {
  const start = normaliseExtension(office.range_start);
  const end = normaliseExtension(office.range_end);
  if (hasExtensionShape(start) && hasExtensionShape(end) && Number(start) <= Number(end)) {
    return { start, end };
  }
  const prefix = normaliseExtension(office.prefix);
  if (!prefix || !/^[0-9]+$/.test(prefix)) return null;
  const width = hasPool(pool) ? String(pool.start).length : MIN_EXTENSION_LENGTH + 1;
  const tail = width - prefix.length;
  if (tail <= 0) return null;
  return { start: prefix + "0".repeat(tail), end: prefix + "9".repeat(tail) };
};
const findPrefixOverlaps = (offices, pool) => {
  const ranged = offices.map((office) => ({ office, range: officeRange(office, pool) })).filter((entry) => entry.range);
  const out = [];
  for (let i = 0; i < ranged.length; i += 1) {
    for (let j = i + 1; j < ranged.length; j += 1) {
      const a = ranged[i];
      const b = ranged[j];
      if (a.office.site_uuid === b.office.site_uuid) continue;
      if (Number(a.range.start) > Number(b.range.end)) continue;
      if (Number(b.range.start) > Number(a.range.end)) continue;
      out.push({
        a: a.office,
        b: b.office,
        message: `${a.office.name} (${a.range.start}\u2013${a.range.end}) overlaps ${b.office.name} (${b.range.start}\u2013${b.range.end}).`
      });
    }
  }
  return out;
};
const findHolder = (extension, holders, ignoreUuid) => {
  const wanted = normaliseExtension(extension);
  if (!wanted) return void 0;
  return holders.find(
    (holder) => normaliseExtension(holder.extension) === wanted && (!ignoreUuid || holder.uuid !== ignoreUuid)
  );
};
const checkExtension = (input) => {
  const extension = normaliseExtension(input.extension);
  if (!hasExtensionShape(extension)) {
    return {
      ok: false,
      code: "SHAPE",
      message: `An extension is ${MIN_EXTENSION_LENGTH} to ${MAX_EXTENSION_LENGTH} digits, numbers only.`
    };
  }
  if (isReservedExtension(extension)) {
    return {
      ok: false,
      code: "RESERVED",
      message: `${extension} cannot be used. It clashes with an emergency or service number the phone system answers itself.`
    };
  }
  if (!isInPool(extension, input.pool)) {
    return {
      ok: false,
      code: "OUTSIDE_POOL",
      message: `${extension} is outside this company's extension range (${input.pool.start}\u2013${input.pool.end}).`
    };
  }
  const office = (input.offices || []).find((entry) => entry.site_uuid === input.site_uuid);
  if (office) {
    const range = officeRange(office, input.pool);
    if (range && (Number(extension) < Number(range.start) || Number(extension) > Number(range.end))) {
      return {
        ok: false,
        code: "OUTSIDE_OFFICE_RANGE",
        message: `${extension} is outside ${office.name}'s range (${range.start}\u2013${range.end}).`
      };
    }
  }
  const holder = findHolder(extension, input.holders, input.ignore_uuid);
  if (holder) {
    return {
      ok: false,
      code: "IN_USE",
      holder,
      message: `${extension} is already used by ${HOLDER_WORD[holder.kind]} ${holder.name}.`
    };
  }
  return { ok: true };
};
const nextFreeExtension = (input) => {
  const office = (input.offices || []).find((entry) => entry.site_uuid === input.site_uuid);
  const range = office ? officeRange(office, input.pool) : null;
  const from = range ? range.start : hasPool(input.pool) ? input.pool.start : null;
  const to = range ? range.end : hasPool(input.pool) ? input.pool.end : null;
  if (!from || !to) return null;
  const width = String(from).length;
  const taken = new Set(input.holders.map((holder) => normaliseExtension(holder.extension)));
  for (let n = Number(from); n <= Number(to); n += 1) {
    const candidate = String(n).padStart(width, "0");
    if (taken.has(candidate)) continue;
    if (isReservedExtension(candidate)) continue;
    return candidate;
  }
  return null;
};
const duplicateExtensions = (holders) => {
  const byExtension = /* @__PURE__ */ new Map();
  holders.forEach((holder) => {
    const extension = normaliseExtension(holder.extension);
    if (!extension) return;
    const list = byExtension.get(extension) || [];
    list.push(holder);
    byExtension.set(extension, list);
  });
  return Array.from(byExtension.entries()).filter(([, list]) => list.length > 1).map(([extension, list]) => ({ extension, holders: list })).sort((a, b) => a.extension.localeCompare(b.extension));
};
const reservedInUse = (holders) => holders.filter((holder) => isReservedExtension(holder.extension));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  EMERGENCY_CODES,
  FEATURE_CODES,
  MAX_EXTENSION_LENGTH,
  MIN_EXTENSION_LENGTH,
  checkExtension,
  duplicateExtensions,
  findHolder,
  findPrefixOverlaps,
  hasExtensionShape,
  hasPool,
  isInPool,
  isReservedExtension,
  nextFreeExtension,
  normaliseExtension,
  officeRange,
  reservedInUse
});
