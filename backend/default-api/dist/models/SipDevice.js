"use strict";
/* sip_devices: one row per physical desk phone (Yealink, Poly).
 *
 * Main database, beside `users`, because the switch's directory lookup joins
 * users to companies there and will look this table up the same way. NOT a
 * tenant table: tenant migrations are never re-applied to existing tenants.
 *
 * The table is created on first use by SipDeviceService.ensureTable (same
 * pattern as user_invites) and by migrations/20260907160000-create-sip-devices-table.js.
 */
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class SipDevice extends sequelize_1.Model {
}
SipDevice.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false, defaultValue: sequelize_1.DataTypes.UUIDV4, unique: true },
    company_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false },
    user_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    site_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    mac_address: { type: sequelize_1.DataTypes.STRING(12), allowNull: false },
    serial_number: { type: sequelize_1.DataTypes.STRING(64), allowNull: true },
    supplied_by: { type: sequelize_1.DataTypes.STRING(12), allowNull: false, defaultValue: "customer" },
    vendor: { type: sequelize_1.DataTypes.STRING(20), allowNull: false },
    model: { type: sequelize_1.DataTypes.STRING(40), allowNull: false },
    label: { type: sequelize_1.DataTypes.STRING(100), allowNull: true },
    sip_username: { type: sequelize_1.DataTypes.STRING(40), allowNull: true },
    sip_password: { type: sequelize_1.DataTypes.STRING(64), allowNull: false },
    prov_username: { type: sequelize_1.DataTypes.STRING(40), allowNull: false },
    prov_password: { type: sequelize_1.DataTypes.STRING(64), allowNull: false },
    status: { type: sequelize_1.DataTypes.STRING(20), allowNull: false, defaultValue: "pending" },
    last_seen_at: { type: sequelize_1.DataTypes.DATE, allowNull: true },
    last_user_agent: { type: sequelize_1.DataTypes.STRING(120), allowNull: true },
    last_ip: { type: sequelize_1.DataTypes.STRING(45), allowNull: true },
    provisioned_at: { type: sequelize_1.DataTypes.DATE, allowNull: true },
    rps_pushed_at: { type: sequelize_1.DataTypes.DATE, allowNull: true },
    rps_error: { type: sequelize_1.DataTypes.STRING(255), allowNull: true },
    created_by: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    created_at: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    updated_at: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    deleted_at: { type: sequelize_1.DataTypes.DATE, allowNull: true },
}, {
    sequelize: database_1.sequelize,
    tableName: "sip_devices",
    modelName: "SipDevice",
    timestamps: true,
    /* Removing a phone is a hard delete: mac_address is unique and the
       same handset must be addable again straight away. */
    paranoid: false,
    underscored: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
    deletedAt: "deleted_at",
    defaultScope: { attributes: { exclude: ["sip_password", "prov_password"] } },
    scopes: { withSecrets: { attributes: { include: ["sip_password", "prov_password"] } } },
});
exports.default = SipDevice;
