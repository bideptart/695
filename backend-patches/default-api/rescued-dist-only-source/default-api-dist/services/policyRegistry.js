"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.officePolicySectionCatalog = exports.policyRegistryCatalog = exports.policyDefinitionFor = exports.POLICY_REGISTRY_KEYS = exports.validateOfficePolicySettings = exports.OFFICE_POLICY_CONTRACTS = exports.POLICY_REGISTRY = exports.OFFICE_POLICY_SECTIONS = exports.POLICY_PRECEDENCE = exports.POLICY_REGISTRY_VERSION = void 0;
const companyRuleFlags_1 = require("../helpers/companyRuleFlags");
exports.POLICY_REGISTRY_VERSION = 4;
exports.POLICY_PRECEDENCE = ["company", "office", "user"];
exports.OFFICE_POLICY_SECTIONS = [
    "voicemail_pin",
    "recording",
    "transcription",
    "ai_call_monitoring",
    "display_number",
    "operational_hours",
];
const definition = (key, scopes, officeSection, valueKind, consumers, deferredConsumers = []) => {
    const owners = {
        company: scopes.includes("company") ? "company_settings" : null,
        office: officeSection
            ? "site_policy_sections"
            : key === "regional"
                ? "sites.timezone"
                : null,
        user: scopes.includes("user")
            ? key === "role" ? "authorization" : "users.settings"
            : null,
    };
    return {
        key,
        user_path: (0, companyRuleFlags_1.ruleNodePath)(key),
        scopes,
        office_section: officeSection,
        value_kind: valueKind,
        // Company role policy may lock editing, but never assign a person's role.
        inherit_value: key !== "role",
        owners,
        // Missing policy is deliberately non-operative. It never invents a value
        // or locks a lower level merely because another section was configured.
        default_behavior: { apply: false, locked: false, unconfigured: "preserve_user" },
        consumers,
        deferred_consumers: deferredConsumers,
    };
};
/* The single product contract for settings governed by company/office/user policy.
   Storage-shape normalization remains in companyRuleFlags; eligibility, scope and
   consumer ownership live here so APIs and workers do not maintain separate lists. */
exports.POLICY_REGISTRY = {
    voicemail: definition("voicemail", exports.POLICY_PRECEDENCE, "voicemail_pin", "object", ["pbx"]),
    recording: definition("recording", exports.POLICY_PRECEDENCE, "recording", "object", ["pbx"]),
    transcription: definition("transcription", exports.POLICY_PRECEDENCE, "transcription", "boolean", ["pbx", "ai"], []),
    ai_call_monitoring: definition("ai_call_monitoring", exports.POLICY_PRECEDENCE, "ai_call_monitoring", "boolean", ["pbx", "ai"], []),
    display_number: definition("display_number", exports.POLICY_PRECEDENCE, "display_number", "object", ["pbx"]),
    business_hours: definition("business_hours", exports.POLICY_PRECEDENCE, "operational_hours", "schedule", ["pbx"]),
    /* An office schedule belongs to site_policy_sections, but the office clock
       belongs to sites.timezone. Do not accept a second regional/timezone owner
       inside operational_hours. */
    regional: definition("regional", ["company", "user"], null, "object", ["pbx"]),
    role: definition("role", ["company", "user"], null, "role", ["identity", "authorization"]),
};
const RULE_KEYS = ["apply", "locked", "override"];
const contract = (section, policyKeys, valueKeys) => ({
    section,
    schema_version: 1,
    owner: "site_policy_sections",
    policy_keys: policyKeys,
    allowed_root_keys: [...valueKeys, ...RULE_KEYS],
    default_behavior: { apply: false, locked: false, unconfigured: "preserve_user" },
});
/* These are the complete root-level shapes accepted by the office API. Nested
   objects keep their existing product schemas, while this boundary prevents a
   company-only fact (notably regional/timezone) or a private voicemail secret
   from acquiring a second office owner. */
exports.OFFICE_POLICY_CONTRACTS = {
    voicemail_pin: contract("voicemail_pin", ["voicemail"], ["voicemail_to_text"]),
    recording: contract("recording", ["recording"], ["automatic", "on_demand"]),
    transcription: contract("transcription", ["transcription"], ["enabled"]),
    ai_call_monitoring: contract("ai_call_monitoring", ["ai_call_monitoring"], ["enabled"]),
    display_number: contract("display_number", ["display_number"], ["incoming", "masking", "show_number_if_blocked"]),
    operational_hours: contract("operational_hours", ["business_hours"], ["type", "value", "holidays", "closed_hour_action"]),
};
const isPlainObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const jsonShapeErrors = (value, path, depth, errors) => {
    if (errors.length >= 20)
        return;
    if (depth > 12) {
        errors.push(`${path} is nested too deeply`);
        return;
    }
    if (value === null || typeof value === "boolean" || typeof value === "string")
        return;
    if (typeof value === "number") {
        if (!Number.isFinite(value))
            errors.push(`${path} must contain a finite number`);
        return;
    }
    if (Array.isArray(value)) {
        if (value.length > 1000)
            errors.push(`${path} contains too many items`);
        value.slice(0, 1000).forEach((item, index) => jsonShapeErrors(item, `${path}[${index}]`, depth + 1, errors));
        return;
    }
    if (!isPlainObject(value)) {
        errors.push(`${path} must contain JSON values only`);
        return;
    }
    const keys = Object.keys(value);
    if (keys.length > 200)
        errors.push(`${path} contains too many fields`);
    keys.slice(0, 200).forEach((key) => {
        if (["__proto__", "prototype", "constructor"].includes(key)) {
            errors.push(`${path}.${key} is not allowed`);
            return;
        }
        jsonShapeErrors(value[key], `${path}.${key}`, depth + 1, errors);
    });
};
const validateOfficePolicySettings = (section, settings) => {
    if (!isPlainObject(settings))
        return ["settings must be a JSON object"];
    const contractDefinition = exports.OFFICE_POLICY_CONTRACTS[section];
    const allowed = new Set(contractDefinition.allowed_root_keys);
    const errors = Object.keys(settings)
        .filter((key) => !allowed.has(key))
        .map((key) => `${section}.${key} is not owned by this office policy section`);
    RULE_KEYS.forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(settings, key) && typeof settings[key] !== "boolean") {
            errors.push(`${section}.${key} must be boolean`);
        }
    });
    if ((section === "transcription" || section === "ai_call_monitoring") &&
        Object.prototype.hasOwnProperty.call(settings, "enabled") &&
        typeof settings.enabled !== "boolean") {
        errors.push(`${section}.enabled must be boolean`);
    }
    if (section === "voicemail_pin" && Object.prototype.hasOwnProperty.call(settings, "voicemail_to_text")) {
        const value = settings.voicemail_to_text;
        if (typeof value !== "boolean" && !["YES", "NO"].includes(String(value).trim().toUpperCase())) {
            errors.push("voicemail_pin.voicemail_to_text must be YES, NO or boolean");
        }
    }
    jsonShapeErrors(settings, section, 0, errors);
    try {
        if (Buffer.byteLength(JSON.stringify(settings), "utf8") > 65536) {
            errors.push(`${section} exceeds the 64 KiB policy limit`);
        }
    }
    catch (_a) {
        errors.push(`${section} must be valid JSON`);
    }
    return Array.from(new Set(errors)).slice(0, 20);
};
exports.validateOfficePolicySettings = validateOfficePolicySettings;
exports.POLICY_REGISTRY_KEYS = Object.keys(exports.POLICY_REGISTRY);
const policyDefinitionFor = (key) => exports.POLICY_REGISTRY[key];
exports.policyDefinitionFor = policyDefinitionFor;
const policyRegistryCatalog = () => exports.POLICY_REGISTRY_KEYS.map((key) => (Object.assign(Object.assign({}, exports.POLICY_REGISTRY[key]), { scopes: [...exports.POLICY_REGISTRY[key].scopes], owners: Object.assign({}, exports.POLICY_REGISTRY[key].owners), default_behavior: Object.assign({}, exports.POLICY_REGISTRY[key].default_behavior), consumers: [...exports.POLICY_REGISTRY[key].consumers], deferred_consumers: [...exports.POLICY_REGISTRY[key].deferred_consumers] })));
exports.policyRegistryCatalog = policyRegistryCatalog;
const officePolicySectionCatalog = () => exports.OFFICE_POLICY_SECTIONS.map((section) => (Object.assign(Object.assign({}, exports.OFFICE_POLICY_CONTRACTS[section]), { policy_keys: [...exports.OFFICE_POLICY_CONTRACTS[section].policy_keys], allowed_root_keys: [...exports.OFFICE_POLICY_CONTRACTS[section].allowed_root_keys], default_behavior: Object.assign({}, exports.OFFICE_POLICY_CONTRACTS[section].default_behavior) })));
exports.officePolicySectionCatalog = officePolicySectionCatalog;
