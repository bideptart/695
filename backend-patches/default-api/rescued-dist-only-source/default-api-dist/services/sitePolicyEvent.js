"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildSitePolicyEvent = exports.toSitePolicySnapshot = exports.canonicalPolicyJson = exports.parsePolicyJson = exports.isSectionSettings = exports.isOfficePolicySection = exports.acceptedSitePolicyCorrelationId = exports.SITE_POLICY_AGGREGATE_TYPE = exports.SITE_POLICY_EVENT_TYPE = exports.OFFICE_POLICY_SECTIONS = void 0;
const policyRegistry_1 = require("./policyRegistry");
var policyRegistry_2 = require("./policyRegistry");
Object.defineProperty(exports, "OFFICE_POLICY_SECTIONS", { enumerable: true, get: function () { return policyRegistry_2.OFFICE_POLICY_SECTIONS; } });
exports.SITE_POLICY_EVENT_TYPE = "office.policy.updated.v1";
exports.SITE_POLICY_AGGREGATE_TYPE = "site_policy_section";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const acceptedSitePolicyCorrelationId = (value, fallback) => {
    const candidate = String(value !== null && value !== void 0 ? value : "").trim();
    return UUID.test(candidate) ? candidate : fallback;
};
exports.acceptedSitePolicyCorrelationId = acceptedSitePolicyCorrelationId;
const isOfficePolicySection = (value) => policyRegistry_1.OFFICE_POLICY_SECTIONS.indexOf(String(value || "")) !== -1;
exports.isOfficePolicySection = isOfficePolicySection;
const isPlainObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const isSectionSettings = (value) => value !== null && typeof value === "object";
exports.isSectionSettings = isSectionSettings;
const parsePolicyJson = (value) => {
    if (typeof value !== "string")
        return value;
    try {
        return JSON.parse(value);
    }
    catch (_a) {
        return value;
    }
};
exports.parsePolicyJson = parsePolicyJson;
const canonicalPolicyJson = (value) => {
    if (Array.isArray(value))
        return `[${value.map(exports.canonicalPolicyJson).join(",")}]`;
    if (isPlainObject(value)) {
        return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${(0, exports.canonicalPolicyJson)(value[key])}`).join(",")}}`;
    }
    return JSON.stringify(value === undefined ? null : value);
};
exports.canonicalPolicyJson = canonicalPolicyJson;
const toSitePolicySnapshot = (row) => {
    var _a;
    return ({
        uuid: String((row === null || row === void 0 ? void 0 : row.uuid) || ""),
        company_uuid: String((row === null || row === void 0 ? void 0 : row.company_uuid) || ""),
        site_uuid: String((row === null || row === void 0 ? void 0 : row.site_uuid) || ""),
        section: String((row === null || row === void 0 ? void 0 : row.section) || ""),
        settings: (0, exports.parsePolicyJson)(row === null || row === void 0 ? void 0 : row.settings),
        version: Number((row === null || row === void 0 ? void 0 : row.version) || 0),
        updated_at: (_a = row === null || row === void 0 ? void 0 : row.updated_at) !== null && _a !== void 0 ? _a : null,
    });
};
exports.toSitePolicySnapshot = toSitePolicySnapshot;
const buildSitePolicyEvent = (input) => {
    var _a, _b;
    return ({
        event_id: input.eventId,
        event_type: exports.SITE_POLICY_EVENT_TYPE,
        tenant_id: input.after.company_uuid,
        aggregate_type: exports.SITE_POLICY_AGGREGATE_TYPE,
        aggregate_id: input.after.uuid,
        aggregate_version: input.after.version,
        occurred_at: input.occurredAt,
        actor: { type: "user", id: (_a = input.actorId) !== null && _a !== void 0 ? _a : null, name: (_b = input.actorName) !== null && _b !== void 0 ? _b : null },
        correlation_id: input.correlationId,
        changed_fields: [input.after.section],
        data: Object.assign({}, input.after),
    });
};
exports.buildSitePolicyEvent = buildSitePolicyEvent;
