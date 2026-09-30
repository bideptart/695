"use strict";
/* The configuration-change log. See the migration header for why this is a
 * separate table from company_security_audit_logs, which records sign-in
 * decisions rather than administrative changes.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class CompanyAuditLog extends sequelize_1.Model {
}
CompanyAuditLog.init({
    id: { type: sequelize_1.DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
    uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false, unique: true },
    company_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false },
    actor_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    actor_role: { type: sequelize_1.DataTypes.STRING(20), allowNull: true },
    acting_for_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    action: { type: sequelize_1.DataTypes.STRING(60), allowNull: false },
    entity_type: { type: sequelize_1.DataTypes.STRING(40), allowNull: true },
    entity_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    summary: { type: sequelize_1.DataTypes.STRING(255), allowNull: true },
    changes: { type: sequelize_1.DataTypes.TEXT, allowNull: true },
    client_ip: { type: sequelize_1.DataTypes.STRING(45), allowNull: true },
    /*MCM_AUDIT_OUTCOME_V1: without these two, Sequelize silently drops the
       fields the service passes and every denial is stored as a success -
       the one outcome worse than recording nothing. */
    outcome: { type: sequelize_1.DataTypes.STRING(12), allowNull: false, defaultValue: "succeeded" },
    status_code: { type: sequelize_1.DataTypes.SMALLINT.UNSIGNED, allowNull: true },
    created_at: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
}, {
    sequelize: database_1.sequelize,
    tableName: "company_audit_logs",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: false,
});
exports.default = CompanyAuditLog;
