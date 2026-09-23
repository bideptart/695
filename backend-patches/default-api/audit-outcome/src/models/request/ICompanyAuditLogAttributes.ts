/* One recorded administrative action.
 *
 * `actor_uuid` is who really sent the request; `acting_for_uuid` is who they
 * were acting as, when they were acting as somebody. Keeping them apart is the
 * whole point - an audit log that lets impersonation overwrite the actor is a
 * log that lies in exactly the case you most need it.
 */

export interface ICompanyAuditLogAttributes {
    id?: number;
    uuid: string;
    company_uuid: string;
    actor_uuid: string | null;
    /** Resolved system role at the time, so a later role change cannot rewrite history. */
    actor_role: string | null;
    acting_for_uuid: string | null;
    /** Dotted key, e.g. "retention.policy.upsert". */
    action: string;
    entity_type: string | null;
    entity_uuid: string | null;
    summary: string | null;
    /** JSON string of { field: { from, to } }, or null. */
    changes: string | null;
    client_ip: string | null;
    /*MCM_AUDIT_OUTCOME_V1*/
    /** "succeeded" | "denied" | "rejected" | "failed". A string, not an enum,
     *  so a new outcome word never needs a migration before the trail can
     *  record it; the allowed set lives in helpers/auditOutcome.ts where it is
     *  tested. NOT NULL, defaulting to "succeeded" - which is what every row
     *  written before 20 Sep 2026 meant, the trail having recorded 2xx only. */
    outcome?: string;
    /** The HTTP status the response finished with. Null on every row written
     *  before this column existed, because NULL says "not recorded" and 200
     *  would be a lie. */
    status_code?: number | null;
    created_at?: Date;
}

export type CompanyAuditLogAttributes = Omit<
    ICompanyAuditLogAttributes,
    "id" | "created_at"
>;
