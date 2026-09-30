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
  describeStarterOffer: () => describeStarterOffer,
  offerStarterOnRoleChange: () => offerStarterOnRoleChange,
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
var KEY_LABELS = {
  recording: "call recording",
  transcription: "automatic transcription",
  ai_call_monitoring: "AI call monitoring",
  display_number: "the number people show",
  operational_hours: "opening hours",
  voicemail_pin: "the voicemail rule",
  international_calling: "international dialling"
};
var labelFor = (key) => KEY_LABELS[key] || String(key).replace(/_/g, " ");
var offerStarterOnRoleChange = ({
  currentSettings,
  map,
  roleId,
  templates
}) => {
  const template = templateForRole(map, roleId, templates);
  const starter = settingsFromTemplate(template);
  const current = currentSettings && typeof currentSettings === "object" && !Array.isArray(currentSettings) ? currentSettings : {};
  if (!template || !starter) return { template, adds: [], keeps: [], settings: null };
  const adds = [];
  const keeps = [];
  Object.keys(starter).forEach((key) => {
    const change = { key, label: labelFor(key), to: starter[key] };
    const held = current[key];
    if (held === void 0 || held === null) adds.push(change);
    else keeps.push(change);
  });
  if (adds.length === 0) return { template, adds, keeps, settings: null };
  const settings = { ...current };
  adds.forEach((change) => {
    settings[change.key] = change.to;
  });
  return { template, adds, keeps, settings };
};
var describeStarterOffer = (offer) => {
  if (!offer.template) return "";
  const name = offer.template.name || "unnamed";
  if (offer.adds.length === 0) {
    return `This role starts with the "${name}" template, and this person already has a setting of their own for everything in it. Nothing would change.`;
  }
  const names = offer.adds.map((change) => change.label);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const kept = offer.keeps.length > 0 ? ` ${offer.keeps.length} setting${offer.keeps.length === 1 ? "" : "s"} they chose themselves would be left alone.` : "";
  return `This role starts with the "${name}" template. It would set ${list} for this person.${kept}`;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ROLE_TEMPLATES_KEY,
  describeStarter,
  describeStarterOffer,
  offerStarterOnRoleChange,
  readRoleTemplates,
  setRoleTemplate,
  settingsFromTemplate,
  templateForRole,
  withStarterSettings
});
