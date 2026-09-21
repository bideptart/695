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

// src/lib/fax-offer.ts
var fax_offer_exports = {};
__export(fax_offer_exports, {
  FAX_COUNTRY_ISO: () => FAX_COUNTRY_ISO,
  FAX_COUNTRY_LABEL: () => FAX_COUNTRY_LABEL,
  FAX_NUMBER_TYPE: () => FAX_NUMBER_TYPE,
  FAX_NUMBER_TYPE_LABEL: () => FAX_NUMBER_TYPE_LABEL,
  offeredFaxCountries: () => offeredFaxCountries,
  offeredFaxTypes: () => offeredFaxTypes
});
module.exports = __toCommonJS(fax_offer_exports);
var FAX_COUNTRY_ISO = "US";
var FAX_COUNTRY_LABEL = "United States";
var FAX_NUMBER_TYPE = "local";
var FAX_NUMBER_TYPE_LABEL = "Local";
var offeredFaxCountries = (options) => (options || []).filter(
  (option) => String(option?.value || "").toUpperCase() === FAX_COUNTRY_ISO && Boolean(option?.fax_number_types?.local)
);
var offeredFaxTypes = (location) => location?.fax_number_types?.local ? [{ name: FAX_NUMBER_TYPE_LABEL, id: FAX_NUMBER_TYPE }] : [];
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  FAX_COUNTRY_ISO,
  FAX_COUNTRY_LABEL,
  FAX_NUMBER_TYPE,
  FAX_NUMBER_TYPE_LABEL,
  offeredFaxCountries,
  offeredFaxTypes
});
