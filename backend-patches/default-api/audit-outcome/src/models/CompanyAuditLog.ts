/* The configuration-change log. See the migration header for why this is a
 * separate table from company_security_audit_logs, which records sign-in
 * decisions rather than administrative changes.
 */

import { Model, DataTypes } from "sequelize";
import { sequelize } from "@/config/database";
import {
    ICompanyAuditLogAttributes,
    CompanyAuditLogAttributes,
} from "./request/ICompanyAuditLogAttributes";

class CompanyAuditLog
    extends Model<ICompanyAuditLogAttributes, CompanyAuditLogAttributes>
    implements ICompanyAuditLogAttributes
{
    public id!: number;
    public uuid!: string;
    public company_uuid!: string;
    public actor_uuid!: string | null;
    public actor_role!: string | null;
    public acting_for_uuid!: string | null;
    public action!: string;
    public entity_type!: string | null;
    public entity_uuid!: string | null;
    public summary!: string | null;
    public changes!: string | null;
    public client_ip!: string | null;
    /*MCM_AUDIT_OUTCOME_V1*/
    public outcome!: string;
    public status_code!: number | null;
    public created_at!: Date;
}

CompanyAuditLog.init(
    {
        id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
        uuid: { type: DataTypes.STRING(36), allowNull: false, unique: true },
        company_uuid: { type: DataTypes.STRING(36), allowNull: false },
        actor_uuid: { type: DataTypes.STRING(36), allowNull: true },
        actor_role: { type: DataTypes.STRING(20), allowNull: true },
        acting_for_uuid: { type: DataTypes.STRING(36), allowNull: true },
        action: { type: DataTypes.STRING(60), allowNull: false },
        entity_type: { type: DataTypes.STRING(40), allowNull: true },
        entity_uuid: { type: DataTypes.STRING(36), allowNull: true },
        summary: { type: DataTypes.STRING(255), allowNull: true },
        changes: { type: DataTypes.TEXT, allowNull: true },
        client_ip: { type: DataTypes.STRING(45), allowNull: true },
        /*MCM_AUDIT_OUTCOME_V1: without these two, Sequelize silently drops the
           fields the service passes and every denial is stored as a success -
           the one outcome worse than recording nothing. */
        outcome: { type: DataTypes.STRING(12), allowNull: false, defaultValue: "succeeded" },
        status_code: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: true },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    {
        sequelize,
        tableName: "company_audit_logs",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: false,
    },
);

export default CompanyAuditLog;
