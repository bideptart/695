/* Pure central company-profile contract. The companies row is the owner;
 * consumers apply only a newer aggregate_version. */

export const COMPANY_PROFILE_EVENT_TYPE = "company.profile.updated.v1" as const;
export const COMPANY_PROFILE_AGGREGATE_TYPE = "company_profile" as const;

export const CENTRAL_COMPANY_PROFILE_FIELDS = [
    "name",
    "address",
    "city",
    "state",
    "country",
    "postal_code",
] as const;

export type CentralCompanyProfileField = (typeof CENTRAL_COMPANY_PROFILE_FIELDS)[number];

export interface CentralCompanyProfileSnapshot {
    uuid: string;
    name: string;
    address: string | null;
    city: string | null;
    state: string | null;
    country: string | null;
    postal_code: string | null;
    company_profile_version: number;
}

export interface CompanyProfileEvent {
    event_id: string;
    event_type: typeof COMPANY_PROFILE_EVENT_TYPE;
    tenant_id: string;
    aggregate_type: typeof COMPANY_PROFILE_AGGREGATE_TYPE;
    aggregate_id: string;
    aggregate_version: number;
    occurred_at: string;
    actor: { type: "user" | "service"; id: string | null };
    correlation_id: string;
    changed_fields: CentralCompanyProfileField[];
    data: CentralCompanyProfileSnapshot;
}

const nullable = (value: unknown): string | null => {
    if (value === null || value === undefined || value === "") return null;
    return String(value);
};

export const toCompanyProfileSnapshot = (
    row: Record<string, unknown>,
): CentralCompanyProfileSnapshot => ({
    uuid: String(row.uuid ?? ""),
    name: String(row.name ?? ""),
    address: nullable(row.address),
    city: nullable(row.city),
    state: nullable(row.state),
    country: nullable(row.country),
    postal_code: nullable(row.postal_code),
    company_profile_version: Number(row.company_profile_version ?? 1),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const acceptedCompanyCorrelationId = (value: unknown, fallback: string): string => {
    const candidate = String(value ?? "").trim();
    return UUID.test(candidate) ? candidate : fallback;
};

export const buildCompanyProfileEvent = (input: {
    eventId: string;
    tenantId: string;
    actorType?: "user" | "service";
    actorId?: string | null;
    correlationId: string;
    changedFields: CentralCompanyProfileField[];
    after: CentralCompanyProfileSnapshot;
    occurredAt: string;
}): CompanyProfileEvent => ({
    event_id: input.eventId,
    event_type: COMPANY_PROFILE_EVENT_TYPE,
    tenant_id: input.tenantId,
    aggregate_type: COMPANY_PROFILE_AGGREGATE_TYPE,
    aggregate_id: input.after.uuid,
    aggregate_version: input.after.company_profile_version,
    occurred_at: input.occurredAt,
    actor: { type: input.actorType ?? "user", id: input.actorId ?? null },
    correlation_id: input.correlationId,
    changed_fields: [...input.changedFields],
    data: { ...input.after },
});
