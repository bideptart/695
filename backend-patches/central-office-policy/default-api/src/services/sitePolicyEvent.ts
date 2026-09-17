export const SITE_POLICY_EVENT_TYPE = "office.policy.updated.v1" as const;
export const SITE_POLICY_AGGREGATE_TYPE = "site_policy_section" as const;

export const OFFICE_POLICY_SECTIONS = [
    "voicemail_pin",
    "recording",
    "transcription",
    "ai_call_monitoring",
    "display_number",
    "operational_hours",
] as const;

export type OfficePolicySection = (typeof OFFICE_POLICY_SECTIONS)[number];

export interface SitePolicySnapshot {
    uuid: string;
    company_uuid: string;
    site_uuid: string;
    section: OfficePolicySection;
    settings: any;
    version: number;
    updated_at: string | Date | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const acceptedSitePolicyCorrelationId = (value: unknown, fallback: string): string => {
    const candidate = String(value ?? "").trim();
    return UUID.test(candidate) ? candidate : fallback;
};

export const isOfficePolicySection = (value: unknown): value is OfficePolicySection =>
    OFFICE_POLICY_SECTIONS.indexOf(String(value || "") as OfficePolicySection) !== -1;

const isPlainObject = (value: any): boolean =>
    !!value && typeof value === "object" && !Array.isArray(value);

export const isSectionSettings = (value: unknown): boolean =>
    value !== null && typeof value === "object";

export const parsePolicyJson = (value: any): any => {
    if (typeof value !== "string") return value;
    try {
        return JSON.parse(value);
    } catch {
        return value;
    }
};

export const canonicalPolicyJson = (value: any): string => {
    if (Array.isArray(value)) return `[${value.map(canonicalPolicyJson).join(",")}]`;
    if (isPlainObject(value)) {
        return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalPolicyJson(value[key])}`).join(",")}}`;
    }
    return JSON.stringify(value === undefined ? null : value);
};

export const toSitePolicySnapshot = (row: any): SitePolicySnapshot => ({
    uuid: String(row?.uuid || ""),
    company_uuid: String(row?.company_uuid || ""),
    site_uuid: String(row?.site_uuid || ""),
    section: String(row?.section || "") as OfficePolicySection,
    settings: parsePolicyJson(row?.settings),
    version: Number(row?.version || 0),
    updated_at: row?.updated_at ?? null,
});

export const buildSitePolicyEvent = (input: {
    eventId: string;
    correlationId: string;
    actorId?: string | null;
    actorName?: string | null;
    before: SitePolicySnapshot | null;
    after: SitePolicySnapshot;
    occurredAt: string;
}) => ({
    event_id: input.eventId,
    event_type: SITE_POLICY_EVENT_TYPE,
    tenant_id: input.after.company_uuid,
    aggregate_type: SITE_POLICY_AGGREGATE_TYPE,
    aggregate_id: input.after.uuid,
    aggregate_version: input.after.version,
    occurred_at: input.occurredAt,
    actor: { type: "user", id: input.actorId ?? null, name: input.actorName ?? null },
    correlation_id: input.correlationId,
    changed_fields: [input.after.section],
    data: { ...input.after },
});
