import { PolicyField, ruleNodePath } from "../helpers/companyRuleFlags";

export const POLICY_REGISTRY_VERSION = 4 as const;
export const POLICY_PRECEDENCE = ["company", "office", "user"] as const;

export const OFFICE_POLICY_SECTIONS = [
    "voicemail_pin",
    "recording",
    "transcription",
    "ai_call_monitoring",
    "display_number",
    "operational_hours",
] as const;

export type PolicyScope = (typeof POLICY_PRECEDENCE)[number];
export type OfficePolicySection = (typeof OFFICE_POLICY_SECTIONS)[number];
export type PolicyValueKind = "object" | "boolean" | "schedule" | "role";
export type PolicyOwner =
    | "company_settings"
    | "site_policy_sections"
    | "sites.timezone"
    | "users.settings"
    | "authorization";

export interface PolicyOwners {
    company: PolicyOwner | null;
    office: PolicyOwner | null;
    user: PolicyOwner | null;
}

export interface PolicyDefaultBehavior {
    apply: false;
    locked: false;
    unconfigured: "preserve_user";
}

export interface PolicyDefinition {
    key: PolicyField;
    user_path: string;
    scopes: readonly PolicyScope[];
    office_section: OfficePolicySection | null;
    value_kind: PolicyValueKind;
    inherit_value: boolean;
    owners: PolicyOwners;
    default_behavior: PolicyDefaultBehavior;
    consumers: readonly string[];
    deferred_consumers: readonly string[];
}

export interface OfficePolicySectionContract {
    section: OfficePolicySection;
    schema_version: 1;
    owner: "site_policy_sections";
    policy_keys: readonly PolicyField[];
    allowed_root_keys: readonly string[];
    default_behavior: PolicyDefaultBehavior;
}

const definition = (
    key: PolicyField,
    scopes: readonly PolicyScope[],
    officeSection: OfficePolicySection | null,
    valueKind: PolicyValueKind,
    consumers: readonly string[],
    deferredConsumers: readonly string[] = [],
): PolicyDefinition => {
    const owners: PolicyOwners = {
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
        user_path: ruleNodePath(key),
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
export const POLICY_REGISTRY: Record<PolicyField, PolicyDefinition> = {
    voicemail: definition("voicemail", POLICY_PRECEDENCE, "voicemail_pin", "object", ["pbx"]),
    recording: definition("recording", POLICY_PRECEDENCE, "recording", "object", ["pbx"]),
    transcription: definition(
        "transcription",
        POLICY_PRECEDENCE,
        "transcription",
        "boolean",
        ["pbx", "ai"],
        [],
    ),
    ai_call_monitoring: definition(
        "ai_call_monitoring",
        POLICY_PRECEDENCE,
        "ai_call_monitoring",
        "boolean",
        ["pbx", "ai"],
        [],
    ),
    display_number: definition("display_number", POLICY_PRECEDENCE, "display_number", "object", ["pbx"]),
    business_hours: definition("business_hours", POLICY_PRECEDENCE, "operational_hours", "schedule", ["pbx"]),
    /* An office schedule belongs to site_policy_sections, but the office clock
       belongs to sites.timezone. Do not accept a second regional/timezone owner
       inside operational_hours. */
    regional: definition("regional", ["company", "user"], null, "object", ["pbx"]),
    role: definition("role", ["company", "user"], null, "role", ["identity", "authorization"]),
};

const RULE_KEYS = ["apply", "locked", "override"] as const;
const contract = (
    section: OfficePolicySection,
    policyKeys: readonly PolicyField[],
    valueKeys: readonly string[],
): OfficePolicySectionContract => ({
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
export const OFFICE_POLICY_CONTRACTS: Record<OfficePolicySection, OfficePolicySectionContract> = {
    voicemail_pin: contract("voicemail_pin", ["voicemail"], ["voicemail_to_text"]),
    recording: contract("recording", ["recording"], ["automatic", "on_demand"]),
    transcription: contract("transcription", ["transcription"], ["enabled"]),
    ai_call_monitoring: contract("ai_call_monitoring", ["ai_call_monitoring"], ["enabled"]),
    display_number: contract(
        "display_number",
        ["display_number"],
        ["incoming", "masking", "show_number_if_blocked"],
    ),
    operational_hours: contract(
        "operational_hours",
        ["business_hours"],
        ["type", "value", "holidays", "closed_hour_action"],
    ),
};

const isPlainObject = (value: unknown): value is Record<string, any> =>
    !!value && typeof value === "object" && !Array.isArray(value);

const jsonShapeErrors = (
    value: any,
    path: string,
    depth: number,
    errors: string[],
): void => {
    if (errors.length >= 20) return;
    if (depth > 12) {
        errors.push(`${path} is nested too deeply`);
        return;
    }
    if (value === null || typeof value === "boolean" || typeof value === "string") return;
    if (typeof value === "number") {
        if (!Number.isFinite(value)) errors.push(`${path} must contain a finite number`);
        return;
    }
    if (Array.isArray(value)) {
        if (value.length > 1000) errors.push(`${path} contains too many items`);
        value.slice(0, 1000).forEach((item, index) => jsonShapeErrors(item, `${path}[${index}]`, depth + 1, errors));
        return;
    }
    if (!isPlainObject(value)) {
        errors.push(`${path} must contain JSON values only`);
        return;
    }
    const keys = Object.keys(value);
    if (keys.length > 200) errors.push(`${path} contains too many fields`);
    keys.slice(0, 200).forEach((key) => {
        if (["__proto__", "prototype", "constructor"].includes(key)) {
            errors.push(`${path}.${key} is not allowed`);
            return;
        }
        jsonShapeErrors(value[key], `${path}.${key}`, depth + 1, errors);
    });
};

export const validateOfficePolicySettings = (
    section: OfficePolicySection,
    settings: unknown,
): string[] => {
    if (!isPlainObject(settings)) return ["settings must be a JSON object"];
    const contractDefinition = OFFICE_POLICY_CONTRACTS[section];
    const allowed = new Set(contractDefinition.allowed_root_keys);
    const errors = Object.keys(settings)
        .filter((key) => !allowed.has(key))
        .map((key) => `${section}.${key} is not owned by this office policy section`);

    RULE_KEYS.forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(settings, key) && typeof settings[key] !== "boolean") {
            errors.push(`${section}.${key} must be boolean`);
        }
    });
    if (
        (section === "transcription" || section === "ai_call_monitoring") &&
        Object.prototype.hasOwnProperty.call(settings, "enabled") &&
        typeof settings.enabled !== "boolean"
    ) {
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
        if (Buffer.byteLength(JSON.stringify(settings), "utf8") > 65_536) {
            errors.push(`${section} exceeds the 64 KiB policy limit`);
        }
    } catch {
        errors.push(`${section} must be valid JSON`);
    }
    return Array.from(new Set(errors)).slice(0, 20);
};

export const POLICY_REGISTRY_KEYS = Object.keys(POLICY_REGISTRY) as PolicyField[];

export const policyDefinitionFor = (key: PolicyField): PolicyDefinition => POLICY_REGISTRY[key];

export const policyRegistryCatalog = (): PolicyDefinition[] =>
    POLICY_REGISTRY_KEYS.map((key) => ({
        ...POLICY_REGISTRY[key],
        scopes: [...POLICY_REGISTRY[key].scopes],
        owners: { ...POLICY_REGISTRY[key].owners },
        default_behavior: { ...POLICY_REGISTRY[key].default_behavior },
        consumers: [...POLICY_REGISTRY[key].consumers],
        deferred_consumers: [...POLICY_REGISTRY[key].deferred_consumers],
    }));

export const officePolicySectionCatalog = (): OfficePolicySectionContract[] =>
    OFFICE_POLICY_SECTIONS.map((section) => ({
        ...OFFICE_POLICY_CONTRACTS[section],
        policy_keys: [...OFFICE_POLICY_CONTRACTS[section].policy_keys],
        allowed_root_keys: [...OFFICE_POLICY_CONTRACTS[section].allowed_root_keys],
        default_behavior: { ...OFFICE_POLICY_CONTRACTS[section].default_behavior },
    }));
