"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initVoicemailActionModel = exports.VoicemailAction = void 0;
const sequelize_1 = require("sequelize");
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
class VoicemailAction extends sequelize_1.Model {
}
exports.VoicemailAction = VoicemailAction;
const initVoicemailActionModel = (sequelizeInstance) => {
    VoicemailAction.init({
        id: {
            type: sequelize_1.DataTypes.BIGINT.UNSIGNED,
            primaryKey: true,
            autoIncrement: true,
        },
        // The call's sip id (call_history.sipcall_id / xml_cdr_uuid). Unique
        // so one voicemail carries one workflow row and writes upsert.
        call_uuid: {
            type: sequelize_1.DataTypes.STRING(40),
            allowNull: false,
            unique: true,
        },
        assigned_to: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        assigned_by: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        resolved: {
            type: sequelize_1.DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
        },
        resolved_by: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        resolved_at: {
            type: sequelize_1.DataTypes.DATE,
            allowNull: true,
        },
        note: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        updated_by: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
    }, {
        sequelize: sequelizeInstance,
        tableName: "voicemail_actions",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    });
    return VoicemailAction;
};
exports.initVoicemailActionModel = initVoicemailActionModel;
exports.default = VoicemailAction;
//# sourceMappingURL=VoicemailActionModel.js.map