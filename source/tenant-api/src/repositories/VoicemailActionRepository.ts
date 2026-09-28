import getSequelizeInstance from "@/config/database";
import { initVoicemailActionModel } from "@/models/VoicemailActionModel";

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
export class VoicemailActionRepository {
    // Which tenants have had their table ensured this process. `sync()` is cheap
    // but not free (a SHOW/CREATE round trip); running it on every request is
    // needless load, so we do it once per tenant per process and skip it after.
    private static ensured = new Set<string>();

    private static async model(tenantDbName: string) {
        const sequelize = getSequelizeInstance(tenantDbName);
        const model = initVoicemailActionModel(sequelize);
        if (!VoicemailActionRepository.ensured.has(tenantDbName)) {
            // Idempotent: creates the table only if it is missing (CREATE TABLE
            // IF NOT EXISTS), never alters an existing one. Once per tenant.
            await model.sync();
            VoicemailActionRepository.ensured.add(tenantDbName);
        }
        return model;
    }

    static async get(tenantDbName: string, callUuid: string) {
        const model = await this.model(tenantDbName);
        return model.findOne({ where: { call_uuid: callUuid } });
    }

    /** Assignee / resolved / note for many voicemails at once, as a map keyed by
     *  call_uuid, so the inbox can badge a page of rows in one query. */
    static async map(tenantDbName: string, callUuids: string[]) {
        const model = await this.model(tenantDbName);
        const rows = await model.findAll({ where: { call_uuid: callUuids } });
        const out: Record<string, any> = {};
        for (const row of rows) {
            out[(row as any).call_uuid] = row;
        }
        return out;
    }

    /**
     * Create or update the workflow row for one voicemail. Only the fields the
     * caller sent are changed, so marking a message resolved does not wipe its
     * assignee, and re-assigning does not clear a note. `resolved_by` /
     * `resolved_at` are stamped from the actor and the clock, never trusted from
     * the body.
     */
    static async upsert(
        tenantDbName: string,
        callUuid: string,
        actorUuid: string,
        changes: { assigned_to?: string | null; resolved?: boolean; note?: string | null },
    ) {
        const model = await this.model(tenantDbName);
        const existing = await model.findOne({ where: { call_uuid: callUuid } });

        const patch: any = { updated_by: actorUuid };
        if (Object.prototype.hasOwnProperty.call(changes, "assigned_to")) {
            patch.assigned_to = changes.assigned_to || null;
            patch.assigned_by = changes.assigned_to ? actorUuid : null;
        }
        if (Object.prototype.hasOwnProperty.call(changes, "note")) {
            patch.note = changes.note ?? null;
        }
        if (Object.prototype.hasOwnProperty.call(changes, "resolved")) {
            patch.resolved = !!changes.resolved;
            patch.resolved_by = changes.resolved ? actorUuid : null;
            patch.resolved_at = changes.resolved ? new Date() : null;
        }

        if (existing) {
            await existing.update(patch);
            return existing;
        }
        return model.create({ call_uuid: callUuid, ...patch });
    }
}

export default VoicemailActionRepository;
