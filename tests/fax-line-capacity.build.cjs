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

// src/lib/fax-line-capacity.ts
var fax_line_capacity_exports = {};
__export(fax_line_capacity_exports, {
  FAX_ADDON_KEY: () => FAX_ADDON_KEY,
  addingSpendsNewLicence: () => addingSpendsNewLicence,
  capacityNote: () => capacityNote,
  faxCapacity: () => faxCapacity
});
module.exports = __toCommonJS(fax_line_capacity_exports);

// src/lib/billing-money.ts
var knownNumber = (value) => {
  if (value === null || value === void 0 || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
};

// src/lib/addon-purchase.ts
var heldQty = (rows, addonId) => (Array.isArray(rows) ? rows : []).filter((r) => r?.addon_id === addonId && (r?.status === "ACTIVE" || r?.status === "CANCELLED")).reduce((n, r) => n + (knownNumber(r?.qty) ?? 0), 0);

// src/lib/fax-line-capacity.ts
var FAX_ADDON_KEY = "fax";
var countFaxNumbers = (numbers) => {
  if (!Array.isArray(numbers)) return null;
  return numbers.filter((row) => Boolean(row?.is_fax_enabled)).length;
};
var faxCapacity = (heldAddons, numbers) => {
  const consumed = countFaxNumbers(numbers);
  const held = Array.isArray(heldAddons) ? heldQty(heldAddons, FAX_ADDON_KEY) : null;
  if (held === null || consumed === null) {
    return { state: "unknown", held, consumed, spare: null };
  }
  const spare = Math.max(0, held - consumed);
  if (held === 0) return { state: "unlicensed", held, consumed, spare: 0 };
  return { state: spare > 0 ? "spare" : "none", held, consumed, spare };
};
var capacityNote = (capacity) => {
  switch (capacity.state) {
    case "unknown":
      return "Checking your fax licences\u2026";
    case "spare":
      return capacity.spare === 1 ? "1 fax licence spare. This uses it \u2014 nothing extra to buy." : `${capacity.spare} fax licences spare. This uses one \u2014 nothing extra to buy.`;
    case "none":
      return "All your fax licences are in use. Adding this line buys another.";
    case "unlicensed":
    default:
      return "Adding this line buys your first fax licence.";
  }
};
var addingSpendsNewLicence = (capacity) => capacity.state === "unknown" ? null : capacity.state !== "spare";
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  FAX_ADDON_KEY,
  addingSpendsNewLicence,
  capacityNote,
  faxCapacity
});
