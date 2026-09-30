/* Pure central-identity contract. No database or Express imports: consumers,
 * tests and the write service can share one definition without drift. */

export const PROFILE_EVENT_TYPE = "identity.profile.updated.v1" as const;
export const PROFILE_AGGREGATE_TYPE = "user_profile" as const;

export const CENTRAL_PROFILE_FIELDS = [
    "first_name",
    "last_name",
    "job_title",
    "pronouns",
    "interface_language",
] as const;

export type CentralProfileField = (typeof CENTRAL_PROFILE_FIELDS)[number];

export interface CentralProfileSnapshot {
    uuid: string;
    first_name: string;
    last_name: string;
    job_title: string | null;
    pronouns: string | null;
    interface_language: string | null;
    profile_version: number;
}

export interface IdentityProfileEvent {
    event_id: string;
    event_type: typeof PROFILE_EVENT_TYPE;
    tenant_id: string;
    aggregate_type: typeof PROFILE_AGGREGATE_TYPE;
    aggregate_id: string;
    aggregate_version: number;
    occurred_at: string;
    actor: { type: "user" | "service" | "scim"; id: string | null };
    correlation_id: string;
    changed_fields: CentralProfileField[];
    data: CentralProfileSnapshot;
}

const nullable = (value: unknown): string | null => {
    if (value === null || value === undefined || value === "") return null;
    return String(value);
};

export const toProfileSnapshot = (row: Record<string, unknown>): CentralProfileSnapshot => ({
    uuid: String(row.uuid ?? ""),
    first_name: String(row.first_name ?? ""),
    last_name: String(row.last_name ?? ""),
    job_title: nullable(row.job_title),
    pronouns: nullable(row.pronouns),
    interface_language: nullable(row.interface_language),
    profile_version: Number(row.profile_version ?? 1),
});

export const changedProfileFields = (
    before: CentralProfileSnapshot,
    asked: Partial<Record<CentralProfileField, unknown>>,
): CentralProfileField[] =>
    CENTRAL_PROFILE_FIELDS.filter((field) => {
        if (!Object.prototype.hasOwnProperty.call(asked, field)) return false;
        const next = field === "first_name" || field === "last_name" ? String(asked[field] ?? "") : nullable(asked[field]);
        return before[field] !== next;
    });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const acceptedCorrelationId = (value: unknown, fallback: string): string => {
    const candidate = String(value ?? "").trim();
    return UUID.test(candidate) ? candidate : fallback;
};

export const buildIdentityProfileEvent = (input: {
    eventId: string;
    tenantId: string;
    actorType?: "user" | "service" | "scim";
    actorId?: string | null;
    correlationId: string;
    changedFields: CentralProfileField[];
    after: CentralProfileSnapshot;
    occurredAt: string;
}): IdentityProfileEvent => ({
    event_id: input.eventId,
    event_type: PROFILE_EVENT_TYPE,
    tenant_id: input.tenantId,
    aggregate_type: PROFILE_AGGREGATE_TYPE,
    aggregate_id: input.after.uuid,
    aggregate_version: input.after.profile_version,
    occurred_at: input.occurredAt,
    actor: { type: input.actorType ?? "user", id: input.actorId ?? null },
    correlation_id: input.correlationId,
    changed_fields: [...input.changedFields],
    data: { ...input.after },
});
