import { Model, DataTypes, Sequelize } from "sequelize";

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
export class VoicemailAction extends Model {
    public id!: number;
    public call_uuid!: string;
    public assigned_to!: string | null;
    public assigned_by!: string | null;
    public resolved!: boolean;
    public resolved_by!: string | null;
    public resolved_at!: Date | null;
    public note!: string | null;
    public updated_by!: string | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

export const initVoicemailActionModel = (sequelizeInstance: Sequelize) => {
    VoicemailAction.init(
        {
            id: {
                type: DataTypes.BIGINT.UNSIGNED,
                primaryKey: true,
                autoIncrement: true,
            },
            // The call's sip id (call_history.sipcall_id / xml_cdr_uuid). Unique
            // so one voicemail carries one workflow row and writes upsert.
            call_uuid: {
                type: DataTypes.STRING(40),
                allowNull: false,
                unique: true,
            },
            assigned_to: {
                type: DataTypes.STRING(36),
                allowNull: true,
            },
            assigned_by: {
                type: DataTypes.STRING(36),
                allowNull: true,
            },
            resolved: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: false,
            },
            resolved_by: {
                type: DataTypes.STRING(36),
                allowNull: true,
            },
            resolved_at: {
                type: DataTypes.DATE,
                allowNull: true,
            },
            note: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            updated_by: {
                type: DataTypes.STRING(36),
                allowNull: true,
            },
        },
        {
            sequelize: sequelizeInstance,
            tableName: "voicemail_actions",
            timestamps: true,
            createdAt: "created_at",
            updatedAt: "updated_at",
        },
    );

    return VoicemailAction;
};

export default VoicemailAction;
