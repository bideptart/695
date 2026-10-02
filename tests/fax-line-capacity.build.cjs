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
  capacityNote: () => capacityNote,
  capacitySummary: () => capacitySummary,
  faxCapacity: () => faxCapacity
});
module.exports = __toCommonJS(fax_line_capacity_exports);
var FAX_ADDON_KEY = "fax";
var known = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
var faxCapacity = (licence) => {
  const held = known(licence?.held);
  const consumed = known(licence?.consumed);
  const spare = known(licence?.spare);
  if (held === null || spare === null) return { state: "unknown", held, consumed, spare: null };
  if (spare > 0) return { state: "spare", held, consumed, spare };
  if (held === 0) return { state: "unlicensed", held, consumed, spare: 0 };
  return { state: "none", held, consumed, spare: 0 };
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
var capacitySummary = (capacity, loading = false) => {
  if (capacity.state === "unknown") return loading ? "Checking\u2026" : "Could not be read just now";
  const parts = [`${capacity.held} held`];
  if (capacity.consumed !== null) parts.push(`${capacity.consumed} in use`);
  parts.push(`${capacity.spare} spare`);
  return parts.join(" \xB7 ");
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  FAX_ADDON_KEY,
  capacityNote,
  capacitySummary,
  faxCapacity
});
