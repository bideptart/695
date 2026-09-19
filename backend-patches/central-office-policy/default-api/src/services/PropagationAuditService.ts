import { QueryTypes } from "sequelize";
import { sequelize } from "../config/database";
import { DISPATCHER_FRESH_SECONDS, DEFERRED_PROPAGATION_SYSTEMS, registrationState, safeDashboardLimit } from "./propagationHealth";
import ProjectionVerificationService from "./ProjectionVerificationService";

export const PROPAGATION_SYSTEMS = ["pbx", "video", "campaign", "ai", "billing"] as const;
export type PropagationSystem = (typeof PROPAGATION_SYSTEMS)[number];

export const PROPAGATION_EVENT_TYPES = [
    "identity.profile.updated.v1",
    "company.profile.updated.v1",
    "office.policy.updated.v1",
] as const;

const SYSTEM_LABELS: Record<PropagationSystem, string> = {
    pbx: "PBX",
    video: "Video",
    campaign: "Campaigns",
    ai: "AI",
    billing: "Billing",
};

const parseJson = (value: any): any => {
    if (typeof value !== "string") return value && typeof value === "object" ? value : {};
    try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
        return {};
    }
};

const safeText = (value: any, max = 300): string | null => {
    const text = String(value ?? "").trim();
    return text ? text.slice(0, max) : null;
};

export const expectedPropagationTargets = (eventType: string, payload: any): PropagationSystem[] => {
    if (eventType === "identity.profile.updated.v1" || eventType === "company.profile.updated.v1") {
        return [...PROPAGATION_SYSTEMS];
    }
    if (eventType === "office.policy.updated.v1") {
        const section = String(payload?.data?.section || "");
        return section === "transcription" || section === "ai_call_monitoring" ? ["pbx", "ai"] : ["pbx"];
    }
    return [];
};

const eventLabel = (eventType: string, payload: any): string => {
    if (eventType === "identity.profile.updated.v1") return "User profile";
    if (eventType === "company.profile.updated.v1") return "Company profile";
    if (eventType === "office.policy.updated.v1") {
        const section = String(payload?.data?.section || "office rule").replace(/_/g, " ");
        return `Office ${section}`;
    }
    return eventType;
};

const subjectLabel = (eventType: string, payload: any, siteNames: Map<string, string>): string => {
    const data = payload?.data || {};
    if (eventType === "identity.profile.updated.v1") {
        return [data.first_name, data.last_name].map((part) => String(part || "").trim()).filter(Boolean).join(" ") || "User profile";
    }
    if (eventType === "company.profile.updated.v1") return safeText(data.name, 120) || "Company profile";
    if (eventType === "office.policy.updated.v1") {
        const siteUuid = String(data.site_uuid || "");
        return siteNames.get(siteUuid) || "Office";
    }
    return "Central change";
};

const deliveryState = (status: string): "delivered" | "pending" | "failed" => {
    if (status === "published") return "delivered";
    if (status === "dead_letter") return "failed";
    return "pending";
};

export default class PropagationAuditService {
    static dashboard = async (companyUuid: string, limit: unknown = 100): Promise<any> => {
        const safeLimit = safeDashboardLimit(limit);
        const eventTypes = [...PROPAGATION_EVENT_TYPES];
        const placeholders = eventTypes.map(() => "?").join(",");

        const [rawRows, configuredRows, siteRows]: [any[], any[], any[]] = await Promise.all([
            sequelize.query(
                `select o.id, o.event_id, o.event_type, o.aggregate_type, o.aggregate_id,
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
                  order by o.id desc, d.id`,
                { replacements: [companyUuid, ...eventTypes], type: QueryTypes.SELECT },
            ),
            sequelize.query(
                `select event_type, consumer_key, last_seen_at,
                        timestampdiff(second, last_seen_at, now()) heartbeat_age_seconds
                   from domain_outbox_consumer_registry
                  where event_type in (${placeholders})`,
                { replacements: eventTypes, type: QueryTypes.SELECT },
            ),
            sequelize.query(
                `select uuid, name from sites where company_uuid = ? and deleted_at is null`,
                { replacements: [companyUuid], type: QueryTypes.SELECT },
            ),
        ]);

        const siteNames = new Map(siteRows.map((row) => [String(row.uuid || ""), String(row.name || "Office")]));
        const configured = new Map<string, Set<string>>();
        const registrations = new Map<string, any>();
        configuredRows.forEach((row) => {
            const type = String(row.event_type || "");
            const key = String(row.consumer_key || "");
            const state = registrationState(row.heartbeat_age_seconds);
            registrations.set(`${type}:${key}`, {
                event_type: type, state, last_seen_at: row.last_seen_at || null,
                heartbeat_age_seconds: row.heartbeat_age_seconds == null ? null : Number(row.heartbeat_age_seconds),
            });
            if (!configured.has(type)) configured.set(type, new Set());
            if (state === "fresh") configured.get(type)!.add(key);
        });

        const grouped = new Map<string, any>();
        rawRows.forEach((row) => {
            const id = String(row.event_id || "");
            if (!grouped.has(id)) grouped.set(id, { row, deliveries: new Map<string, any>() });
            if (row.consumer_key) grouped.get(id).deliveries.set(String(row.consumer_key), row);
        });

        const now = Date.now();
        const events = Array.from(grouped.values()).map(({ row, deliveries }) => {
            const payload = parseJson(row.payload);
            const expected = expectedPropagationTargets(String(row.event_type || ""), payload);
            const createdAt = row.created_at ? new Date(row.created_at).getTime() : 0;
            const justCreated = createdAt > 0 && now - createdAt < 30_000;
            const targets = PROPAGATION_SYSTEMS.map((system) => {
                const delivery = deliveries.get(system);
                const deferred = (DEFERRED_PROPAGATION_SYSTEMS as readonly string[]).includes(system) && expected.includes(system);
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
                    ? payload.changed_fields.map((field: any) => String(field)).slice(0, 20)
                    : [],
                actor: safeText(payload?.actor?.name, 120),
                occurred_at: payload?.occurred_at || row.created_at,
                status,
                targets,
            };
        });

        const systems = PROPAGATION_SYSTEMS.map((system) => {
            const evidenceTypes = eventTypes.filter((type) => configured.get(type)?.has(system));
            const relevant = events.flatMap((event) => event.targets.filter((target: any) => target.system === system && target.required));
            return {
                key: system,
                label: SYSTEM_LABELS[system],
                deferred: (DEFERRED_PROPAGATION_SYSTEMS as readonly string[]).includes(system),
                registrations: eventTypes.map((type) => registrations.get(`${type}:${system}`)).filter(Boolean),
                runtime_verified: false,
                connected_event_types: evidenceTypes,
                delivered: relevant.filter((target: any) => target.state === "delivered").length,
                pending: relevant.filter((target: any) => target.state === "pending").length,
                failed: relevant.filter((target: any) => target.state === "failed").length,
                coverage_gaps: relevant.filter((target: any) => target.state === "not_connected").length,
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
            { event_type: "identity.profile.updated.v1", label: "User profile", expected: [...PROPAGATION_SYSTEMS] },
            { event_type: "company.profile.updated.v1", label: "Company profile", expected: [...PROPAGATION_SYSTEMS] },
            { event_type: "office.policy.updated.v1", label: "Office phone rules", expected: ["pbx"] },
            { event_type: "office.policy.updated.v1", label: "Office transcription and AI", expected: ["pbx", "ai"] },
        ].map((item) => ({
            ...item,
            deferred: item.expected.filter((system) => (DEFERRED_PROPAGATION_SYSTEMS as readonly string[]).includes(system)),
            expected: item.expected.filter((system) => !(DEFERRED_PROPAGATION_SYSTEMS as readonly string[]).includes(system)),
            connected: item.expected.filter((system) => configured.get(item.event_type)?.has(system)),
            missing: item.expected.filter((system) => !(DEFERRED_PROPAGATION_SYSTEMS as readonly string[]).includes(system) && !configured.get(item.event_type)?.has(system)),
        }));

        return {
            generated_at: new Date().toISOString(), summary, systems, coverage, events,
            projection_verification: await ProjectionVerificationService.dashboard(companyUuid),
            evidence_contract: {
                connected: "dispatcher_heartbeat", heartbeat_max_age_seconds: DISPATCHER_FRESH_SECONDS,
                delivered: "consumer_http_acknowledgement", runtime_verified: false,
                deferred_systems: [...DEFERRED_PROPAGATION_SYSTEMS],
            },
        };
    };
}
