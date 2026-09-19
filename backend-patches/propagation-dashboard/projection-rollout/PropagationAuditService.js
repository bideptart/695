"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.expectedPropagationTargets = exports.PROPAGATION_EVENT_TYPES = exports.PROPAGATION_SYSTEMS = void 0;
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const propagationHealth_1 = require("./propagationHealth");
const ProjectionVerificationService_1 = __importDefault(require("./ProjectionVerificationService"));
exports.PROPAGATION_SYSTEMS = ["pbx", "video", "campaign", "ai", "billing"];
exports.PROPAGATION_EVENT_TYPES = [
    "identity.profile.updated.v1",
    "company.profile.updated.v1",
    "office.policy.updated.v1",
];
const SYSTEM_LABELS = {
    pbx: "PBX",
    video: "Video",
    campaign: "Campaigns",
    ai: "AI",
    billing: "Billing",
};
const parseJson = (value) => {
    if (typeof value !== "string")
        return value && typeof value === "object" ? value : {};
    try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === "object" ? parsed : {};
    }
    catch {
        return {};
    }
};
const safeText = (value, max = 300) => {
    const text = String(value ?? "").trim();
    return text ? text.slice(0, max) : null;
};
const expectedPropagationTargets = (eventType, payload) => {
    if (eventType === "identity.profile.updated.v1" || eventType === "company.profile.updated.v1") {
        return [...exports.PROPAGATION_SYSTEMS];
    }
    if (eventType === "office.policy.updated.v1") {
        const section = String(payload?.data?.section || "");
        return section === "transcription" || section === "ai_call_monitoring" ? ["pbx", "ai"] : ["pbx"];
    }
    return [];
};
exports.expectedPropagationTargets = expectedPropagationTargets;
const eventLabel = (eventType, payload) => {
    if (eventType === "identity.profile.updated.v1")
        return "User profile";
    if (eventType === "company.profile.updated.v1")
        return "Company profile";
    if (eventType === "office.policy.updated.v1") {
        const section = String(payload?.data?.section || "office rule").replace(/_/g, " ");
        return `Office ${section}`;
    }
    return eventType;
};
const subjectLabel = (eventType, payload, siteNames) => {
    const data = payload?.data || {};
    if (eventType === "identity.profile.updated.v1") {
        return [data.first_name, data.last_name].map((part) => String(part || "").trim()).filter(Boolean).join(" ") || "User profile";
    }
    if (eventType === "company.profile.updated.v1")
        return safeText(data.name, 120) || "Company profile";
    if (eventType === "office.policy.updated.v1") {
        const siteUuid = String(data.site_uuid || "");
        return siteNames.get(siteUuid) || "Office";
    }
    return "Central change";
};
const deliveryState = (status) => {
    if (status === "published")
        return "delivered";
    if (status === "dead_letter")
        return "failed";
    return "pending";
};
class PropagationAuditService {
}
_a = PropagationAuditService;
PropagationAuditService.dashboard = async (companyUuid, limit = 100) => {
    const safeLimit = (0, propagationHealth_1.safeDashboardLimit)(limit);
    const eventTypes = [...exports.PROPAGATION_EVENT_TYPES];
    const placeholders = eventTypes.map(() => "?").join(",");
    const [rawRows, configuredRows, siteRows] = await Promise.all([
        database_1.sequelize.query(`select o.id, o.event_id, o.event_type, o.aggregate_type, o.aggregate_id,
                        o.aggregate_version, o.correlation_id, o.payload, o.status outbox_status,
                        o.attempts outbox_attempts, o.created_at, o.published_at,
                        d.consumer_key, d.status delivery_status, d.attempts delivery_attempts,
                        d.delivered_at, d.response_code, d.last_error, d.updated_at delivery_updated_at
                   from (
                        select id, event_id, event_type, aggregate_type, aggregate_id,
                               aggregate_version, correlation_id, payload, status, attempts,
                               created_at, published_at
                          from domain_outbox
                         where tenant_id = ? and event_type in (${placeholders})
                         order by id desc
                         limit ${safeLimit}
                   ) o
                   left join domain_outbox_deliveries d on d.event_id = o.event_id
                  order by o.id desc, d.id`, { replacements: [companyUuid, ...eventTypes], type: sequelize_1.QueryTypes.SELECT }),
        database_1.sequelize.query(`select event_type, consumer_key, last_seen_at,
                        timestampdiff(second, last_seen_at, now()) heartbeat_age_seconds
                   from domain_outbox_consumer_registry
                  where event_type in (${placeholders})`, { replacements: eventTypes, type: sequelize_1.QueryTypes.SELECT }),
        database_1.sequelize.query(`select uuid, name from sites where company_uuid = ? and deleted_at is null`, { replacements: [companyUuid], type: sequelize_1.QueryTypes.SELECT }),
    ]);
    const siteNames = new Map(siteRows.map((row) => [String(row.uuid || ""), String(row.name || "Office")]));
    const configured = new Map();
    const registrations = new Map();
    configuredRows.forEach((row) => {
        const type = String(row.event_type || "");
        const key = String(row.consumer_key || "");
        const state = (0, propagationHealth_1.registrationState)(row.heartbeat_age_seconds);
        registrations.set(`${type}:${key}`, {
            event_type: type, state, last_seen_at: row.last_seen_at || null,
            heartbeat_age_seconds: row.heartbeat_age_seconds == null ? null : Number(row.heartbeat_age_seconds),
        });
        if (!configured.has(type))
            configured.set(type, new Set());
        if (state === "fresh")
            configured.get(type).add(key);
    });
    const grouped = new Map();
    rawRows.forEach((row) => {
        const id = String(row.event_id || "");
        if (!grouped.has(id))
            grouped.set(id, { row, deliveries: new Map() });
        if (row.consumer_key)
            grouped.get(id).deliveries.set(String(row.consumer_key), row);
    });
    const now = Date.now();
    const events = Array.from(grouped.values()).map(({ row, deliveries }) => {
        const payload = parseJson(row.payload);
        const expected = (0, exports.expectedPropagationTargets)(String(row.event_type || ""), payload);
        const createdAt = row.created_at ? new Date(row.created_at).getTime() : 0;
        const justCreated = createdAt > 0 && now - createdAt < 30000;
        const targets = exports.PROPAGATION_SYSTEMS.map((system) => {
            const delivery = deliveries.get(system);
            const deferred = propagationHealth_1.DEFERRED_PROPAGATION_SYSTEMS.includes(system) && expected.includes(system);
            const required = expected.includes(system) && !deferred;
            const registration = registrations.get(`${row.event_type}:${system}`);
            const evidence = {
                deferred,
                dispatcher_state: registration?.state || "unknown",
                dispatcher_last_seen_at: registration?.last_seen_at || null,
                runtime_verified: false,
            };
            if (delivery) {
                return {
                    ...evidence,
                    system,
                    label: SYSTEM_LABELS[system],
                    required,
                    state: deliveryState(String(delivery.delivery_status || "pending")),
                    attempts: Number(delivery.delivery_attempts || 0),
                    delivered_at: delivery.delivered_at || null,
                    response_code: delivery.response_code == null ? null : Number(delivery.response_code),
                    last_error: safeText(delivery.last_error),
                    updated_at: delivery.delivery_updated_at || null,
                };
            }
            return {
                ...evidence,
                system,
                label: SYSTEM_LABELS[system],
                required,
                state: required ? (justCreated || registration?.state === "fresh" ? "pending" : "not_connected") : "not_required",
                attempts: 0,
                delivered_at: null,
                response_code: null,
                last_error: null,
                updated_at: null,
            };
        });
        const requiredTargets = targets.filter((target) => target.required);
        const status = requiredTargets.some((target) => target.state === "failed")
            ? "failed"
            : requiredTargets.some((target) => target.state === "not_connected")
                ? "coverage_gap"
                : requiredTargets.some((target) => target.state === "pending")
                    ? "pending"
                    : "delivered";
        return {
            event_id: String(row.event_id || ""),
            event_type: String(row.event_type || ""),
            label: eventLabel(String(row.event_type || ""), payload),
            subject: subjectLabel(String(row.event_type || ""), payload, siteNames),
            aggregate_version: Number(row.aggregate_version || 0),
            correlation_id: String(row.correlation_id || ""),
            changed_fields: Array.isArray(payload?.changed_fields)
                ? payload.changed_fields.map((field) => String(field)).slice(0, 20)
                : [],
            actor: safeText(payload?.actor?.name, 120),
            occurred_at: payload?.occurred_at || row.created_at,
            status,
            targets,
        };
    });
    const systems = exports.PROPAGATION_SYSTEMS.map((system) => {
        const evidenceTypes = eventTypes.filter((type) => configured.get(type)?.has(system));
        const relevant = events.flatMap((event) => event.targets.filter((target) => target.system === system && target.required));
        return {
            key: system,
            label: SYSTEM_LABELS[system],
            deferred: propagationHealth_1.DEFERRED_PROPAGATION_SYSTEMS.includes(system),
            registrations: eventTypes.map((type) => registrations.get(`${type}:${system}`)).filter(Boolean),
            runtime_verified: false,
            connected_event_types: evidenceTypes,
            delivered: relevant.filter((target) => target.state === "delivered").length,
            pending: relevant.filter((target) => target.state === "pending").length,
            failed: relevant.filter((target) => target.state === "failed").length,
            coverage_gaps: relevant.filter((target) => target.state === "not_connected").length,
        };
    });
    const summary = {
        total: events.length,
        delivered: events.filter((event) => event.status === "delivered").length,
        pending: events.filter((event) => event.status === "pending").length,
        failed: events.filter((event) => event.status === "failed").length,
        coverage_gaps: events.filter((event) => event.status === "coverage_gap").length,
    };
    const coverage = [
        { event_type: "identity.profile.updated.v1", label: "User profile", expected: [...exports.PROPAGATION_SYSTEMS] },
        { event_type: "company.profile.updated.v1", label: "Company profile", expected: [...exports.PROPAGATION_SYSTEMS] },
        { event_type: "office.policy.updated.v1", label: "Office phone rules", expected: ["pbx"] },
        { event_type: "office.policy.updated.v1", label: "Office transcription and AI", expected: ["pbx", "ai"] },
    ].map((item) => ({
        ...item,
        deferred: item.expected.filter((system) => propagationHealth_1.DEFERRED_PROPAGATION_SYSTEMS.includes(system)),
        expected: item.expected.filter((system) => !propagationHealth_1.DEFERRED_PROPAGATION_SYSTEMS.includes(system)),
        connected: item.expected.filter((system) => configured.get(item.event_type)?.has(system)),
        missing: item.expected.filter((system) => !propagationHealth_1.DEFERRED_PROPAGATION_SYSTEMS.includes(system) && !configured.get(item.event_type)?.has(system)),
    }));
    return {
        generated_at: new Date().toISOString(), summary, systems, coverage, events,
        projection_verification: await ProjectionVerificationService_1.default.dashboard(companyUuid),
        evidence_contract: {
            connected: "dispatcher_heartbeat", heartbeat_max_age_seconds: propagationHealth_1.DISPATCHER_FRESH_SECONDS,
            delivered: "consumer_http_acknowledgement", runtime_verified: false,
            deferred_systems: [...propagationHealth_1.DEFERRED_PROPAGATION_SYSTEMS],
        },
    };
};
exports.default = PropagationAuditService;
