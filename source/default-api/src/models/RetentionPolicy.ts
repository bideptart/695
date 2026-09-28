/* A company's retention rules. See the migration header for the shape and the
 * reasoning; see RetentionPolicyService for how a rule is chosen for a given
 * piece of data.
 *
 * Nothing in this change deletes anything. The model and the service can say
 * what a policy WOULD affect; no purge job reads them yet, on purpose.
 */

import { Model, DataTypes } from "sequelize";
import { sequelize } from "@/config/database";
import {
    IRetentionPolicyAttributes,
    RetentionPolicyAttributes,
    RetentionScopeType,
    RetentionDataType,
    RetentionAction,
} from "./request/IRetentionPolicyAttributes";

class RetentionPolicy
    extends Model<IRetentionPolicyAttributes, RetentionPolicyAttributes>
    implements IRetentionPolicyAttributes
{
    public id!: number;
    public uuid!: string;
    public company_uuid!: string;
    public scope_type!: RetentionScopeType;
    public scope_uuid!: string | null;
    public data_type!: RetentionDataType;
    public retain_days!: number | null;
    public access_days!: number | null;
    public action!: RetentionAction;
    public legal_hold!: boolean;
    public legal_hold_reason!: string | null;
    public legal_hold_set_by!: string | null;
    public legal_hold_set_at!: Date | null;
    public updated_by!: string | null;
    public created_at!: Date;
    public updated_at!: Date;
}

RetentionPolicy.init(
    {
        id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
        uuid: { type: DataTypes.STRING(36), allowNull: false, unique: true },
        company_uuid: { type: DataTypes.STRING(36), allowNull: false },
        scope_type: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "company" },
        scope_uuid: { type: DataTypes.STRING(36), allowNull: true },
        data_type: { type: DataTypes.STRING(30), allowNull: false },
        retain_days: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
        access_days: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
        action: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "delete" },
        legal_hold: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        legal_hold_reason: { type: DataTypes.STRING(255), allowNull: true },
        legal_hold_set_by: { type: DataTypes.STRING(36), allowNull: true },
        legal_hold_set_at: { type: DataTypes.DATE, allowNull: true },
        updated_by: { type: DataTypes.STRING(36), allowNull: true },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
        updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    {
        sequelize,
        tableName: "retention_policies",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    },
);

export default RetentionPolicy;
