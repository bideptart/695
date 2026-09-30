"use strict";
/* A company's retention rules. See the migration header for the shape and the
 * reasoning; see RetentionPolicyService for how a rule is chosen for a given
 * piece of data.
 *
 * Nothing in this change deletes anything. The model and the service can say
 * what a policy WOULD affect; no purge job reads them yet, on purpose.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class RetentionPolicy extends sequelize_1.Model {
}
RetentionPolicy.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false, unique: true },
    company_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false },
    scope_type: { type: sequelize_1.DataTypes.STRING(20), allowNull: false, defaultValue: "company" },
    scope_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    data_type: { type: sequelize_1.DataTypes.STRING(30), allowNull: false },
    retain_days: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: true },
    access_days: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: true },
    action: { type: sequelize_1.DataTypes.STRING(20), allowNull: false, defaultValue: "delete" },
    legal_hold: { type: sequelize_1.DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    legal_hold_reason: { type: sequelize_1.DataTypes.STRING(255), allowNull: true },
    legal_hold_set_by: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    legal_hold_set_at: { type: sequelize_1.DataTypes.DATE, allowNull: true },
    updated_by: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    created_at: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    updated_at: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
}, {
    sequelize: database_1.sequelize,
    tableName: "retention_policies",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
});
exports.default = RetentionPolicy;
