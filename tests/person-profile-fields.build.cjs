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

// src/lib/person-profile-fields.ts
var person_profile_fields_exports = {};
__export(person_profile_fields_exports, {
  PROFILE_FIELDS_KEY: () => PROFILE_FIELDS_KEY,
  asObject: () => asObject,
  buildPersonProfileFieldsPayload: () => buildPersonProfileFieldsPayload,
  missingRequired: () => missingRequired,
  readFieldDefinitions: () => readFieldDefinitions,
  readFieldValues: () => readFieldValues
});
module.exports = __toCommonJS(person_profile_fields_exports);
var PROFILE_FIELDS_KEY = "company_profile_fields";
var VALID_TYPES = ["text", "number", "date", "choice"];
var asObject = (value) => {
  if (!value) return {};
  if (typeof value === "object") return value;
  try {
    return JSON.parse(String(value) || "{}");
  } catch {
    return {};
  }
};
var hasKeys = (value) => Object.keys(value || {}).length > 0;
var readFieldDefinitions = (companySettings) => {
  const stored = asObject(companySettings)?.[PROFILE_FIELDS_KEY]?.fields;
  if (!Array.isArray(stored)) return [];
  return stored.filter((entry) => entry && typeof entry === "object").filter((entry) => typeof entry?.id === "string" && entry.id.trim()).map((entry) => ({
    id: String(entry.id),
    label: `${entry?.label ?? ""}`,
    type: VALID_TYPES.includes(entry?.type) ? entry.type : "text",
    required: Boolean(entry?.required),
    choices: Array.isArray(entry?.choices) ? entry.choices.map((c) => `${c ?? ""}`) : []
  }));
};
var readFieldValues = (person) => {
  const stored = asObject(asObject(person)?.settings)?.[PROFILE_FIELDS_KEY]?.values;
  if (!stored || typeof stored !== "object") return {};
  return Object.entries(stored).reduce((acc, [key, value]) => {
    if (value === null || value === void 0) return acc;
    acc[key] = `${value}`;
    return acc;
  }, {});
};
var missingRequired = (definitions, values) => definitions.filter((field) => field.required && !`${values?.[field.id] ?? ""}`.trim());
var buildPersonProfileFieldsPayload = ({
  person,
  values
}) => {
  const stored = person?.user_info || person || {};
  const forwarding = asObject(person?.call_forwarding ?? stored?.call_forwarding);
  const greetings = asObject(person?.greetings ?? stored?.greetings);
  const settings = asObject(person?.settings ?? stored?.settings);
  const nextSettings = {
    ...settings,
    [PROFILE_FIELDS_KEY]: {
      ...asObject(settings?.[PROFILE_FIELDS_KEY]),
      values: { ...readFieldValues(person), ...values }
    }
  };
  const roleId = stored?.custom_role_uuid || stored?.role_uuid;
  const roleField = stored?.custom_role_uuid ? "custom_role_uuid" : "role_uuid";
  const siteUuid = stored?.site_uuid || "";
  return {
    first_name: stored?.first_name,
    last_name: stored?.last_name,
    job_title: stored?.job_title,
    ...stored?.profile ? { profile: stored.profile } : {},
    ...stored?.caller_id ? { caller_id: stored.caller_id } : {},
    ...siteUuid ? { site_uuid: siteUuid } : {},
    ...roleId ? { [roleField]: roleId } : {},
    ...hasKeys(forwarding) ? { call_forwarding: forwarding } : {},
    ...hasKeys(greetings) ? { greetings } : {},
    settings: nextSettings,
    uuid: person?.uuid ?? stored?.uuid
  };
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  PROFILE_FIELDS_KEY,
  asObject,
  buildPersonProfileFieldsPayload,
  missingRequired,
  readFieldDefinitions,
  readFieldValues
});
