import { Model, Sequelize } from "sequelize";
/**
 * What a team did with a voicemail — who owns it, whether it is dealt with, and
 * any note left on it.
 *
 * A voicemail is just a row in `call_history` (`is_voicemail = 1`); that table
 * says a message was left, never what happened next. Established phone systems
 * let a team assign a voicemail to a person, mark it resolved, and leave a note
 * ("called back, left message"), so a shared mailbox does not have ten people
 * listening to the same message or nobody listening at all.
 *
 * This state lives in its own table rather than as new columns on `call_history`
 * on purpose: `call_history` is written by the CDR ingester on every call and
 * carries no per-tenant migration path, so bolting workflow columns onto it is
 * both invasive and unreliable across the tenants. A separate table is created
 * on first use (see the repository's `ensureTable`), so it needs no migration
 * run — the first assignment in a tenant creates it.
 *
 * One row per voicemail, keyed by the call's sip id, so an assignment updates in
 * place rather than stacking history. If a resolution audit trail is wanted
 * later it becomes a second table; this one stays the current state.
 */
export declare class VoicemailAction extends Model {
    id: number;
    call_uuid: string;
    assigned_to: string | null;
    assigned_by: string | null;
    resolved: boolean;
    resolved_by: string | null;
    resolved_at: Date | null;
    note: string | null;
    updated_by: string | null;
    readonly created_at: Date;
    readonly updated_at: Date;
}
export declare const initVoicemailActionModel: (sequelizeInstance: Sequelize) => typeof VoicemailAction;
export default VoicemailAction;
