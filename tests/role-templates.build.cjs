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

// src/lib/role-templates.ts
var role_templates_exports = {};
__export(role_templates_exports, {
  ROLE_TEMPLATES_KEY: () => ROLE_TEMPLATES_KEY,
  describeStarter: () => describeStarter,
  readRoleTemplates: () => readRoleTemplates,
  setRoleTemplate: () => setRoleTemplate,
  settingsFromTemplate: () => settingsFromTemplate,
  templateForRole: () => templateForRole,
  withStarterSettings: () => withStarterSettings
});
module.exports = __toCommonJS(role_templates_exports);
var ROLE_TEMPLATES_KEY = "role_starter_templates";
var readRoleTemplates = (stored) => {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
  const out = {};
  Object.entries(stored).forEach(([role, template]) => {
    const r = String(role || "").trim();
    const t = String(template ?? "").trim();
    if (r && t) out[r] = t;
  });
  return out;
};
var setRoleTemplate = (map, roleId, templateUuid) => {
  const next = { ...map };
  const r = String(roleId || "").trim();
  if (!r) return next;
  const t = String(templateUuid ?? "").trim();
  if (t) next[r] = t;
  else delete next[r];
  return next;
};
var templateForRole = (map, roleId, templates) => {
  const r = String(roleId || "").trim();
  if (!r) return null;
  const wanted = map[r];
  if (!wanted) return null;
  return templates.find((t) => t && String(t.uuid) === wanted) || null;
};
var settingsFromTemplate = (template) => {
  if (!template) return null;
  let value = template.settings;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { role: _role, ...rest } = value;
  void _role;
  return Object.keys(rest).length ? rest : null;
};
var withStarterSettings = (rows, map, templates) => (rows || []).map((row) => {
  if (row.settings && typeof row.settings === "object") return row;
  const roleId = row.role?.value || row.custom_role_uuid || row.role_uuid || "";
  const template = templateForRole(map, roleId, templates);
  const settings = settingsFromTemplate(template);
  if (!template || !settings) return row;
  return { ...row, settings, starter_template_uuid: template.uuid };
});
var describeStarter = (map, roleId, templates) => {
  const template = templateForRole(map, roleId, templates);
  return template ? `Starts with the "${template.name || "unnamed"}" template.` : "";
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ROLE_TEMPLATES_KEY,
  describeStarter,
  readRoleTemplates,
  setRoleTemplate,
  settingsFromTemplate,
  templateForRole,
  withStarterSettings
});
