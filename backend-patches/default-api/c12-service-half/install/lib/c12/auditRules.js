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
var auditRules_exports = {};
__export(auditRules_exports, {
  C12_RULES: () => C12_RULES,
  C12_USER_RULES: () => C12_USER_RULES
});
module.exports = __toCommonJS(auditRules_exports);
const P = (s) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
const C12_RULES = [
  { method: "PUT", path: P("/extension/:user_uuid"), action: "c12.extension.set", entity_type: "user", summary: (r) => `Set an extension to ${r.body?.extension || ""}`.trim() },
  { method: "POST", path: P("/extension/pool"), action: "c12.extension.pool", entity_type: "company", summary: "Changed the company's extension range" },
  { method: "POST", path: P("/office/:site_uuid/extension-range"), action: "c12.office.range", entity_type: "site", summary: "Changed a location's extension range" },
  { method: "POST", path: P("/office/:site_uuid/make-default"), action: "c12.office.default", entity_type: "site", summary: "Made a location the default" },
  { method: "DELETE", path: P("/office/:site_uuid"), action: "c12.office.delete", entity_type: "site", summary: "Deleted a location" },
  { method: "POST", path: P("/company/caller-id-name"), action: "c12.caller_id_name.company", entity_type: "company", summary: (r) => `Set the company caller ID name to ${r.body?.name || "nothing"}` },
  { method: "POST", path: P("/number/:uuid/caller-id-name"), action: "c12.caller_id_name.number", entity_type: "did_number", summary: (r) => `Set a number's caller ID name to ${r.body?.name || "nothing"}` },
  { method: "POST", path: P("/contact-centre/check-roster"), action: "c12.licence.join", entity_type: "queue", summary: "Checked contact-centre licences for a roster" }
];
const C12_USER_RULES = [
  { method: "PUT", path: P("/:uuid/manager"), action: "people.manager", entity_type: "user", summary: (r) => r.body?.manager_uuid ? "Changed who somebody reports to" : "Cleared who somebody reports to" }
];
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  C12_RULES,
  C12_USER_RULES
});
