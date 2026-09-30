/**
 * Reads and writes the per-voicemail workflow row (assignee / resolved / note).
 *
 * The table is created on first use — `sync()` with neither `force` nor `alter`
 * issues a plain CREATE TABLE IF NOT EXISTS and touches nothing that already
 * exists — so a tenant that has never assigned a voicemail gets the table on
 * its first assignment, with no migration run. Every call is scoped to the
 * tenant's own database by `tenantDbName`, so one tenant can never read or write
 * another's voicemail state.
 */
export declare class VoicemailActionRepository {
    private static ensured;
    private static model;
    static get(tenantDbName: string, callUuid: string): Promise<import("../models/VoicemailActionModel").VoicemailAction>;
    /** Assignee / resolved / note for many voicemails at once, as a map keyed by
     *  call_uuid, so the inbox can badge a page of rows in one query. */
    static map(tenantDbName: string, callUuids: string[]): Promise<Record<string, any>>;
    /**
     * Create or update the workflow row for one voicemail. Only the fields the
     * caller sent are changed, so marking a message resolved does not wipe its
     * assignee, and re-assigning does not clear a note. `resolved_by` /
     * `resolved_at` are stamped from the actor and the clock, never trusted from
     * the body.
     */
    static upsert(tenantDbName: string, callUuid: string, actorUuid: string, changes: {
        assigned_to?: string | null;
        resolved?: boolean;
        note?: string | null;
    }): Promise<import("../models/VoicemailActionModel").VoicemailAction>;
}
export default VoicemailActionRepository;
