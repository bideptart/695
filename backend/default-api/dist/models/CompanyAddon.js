"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/* One add-on a company holds: which, how many, at what price, since when.
   Written only by the payment webhook after the charge is taken; cancelled by
   the company through CompanyAddonController (ends_at = end of the paid period). */
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
class CompanyAddon extends sequelize_1.Model {
}
CompanyAddon.init({
    id: { type: sequelize_1.DataTypes.INTEGER, autoIncrement: true, allowNull: false },
    uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false, primaryKey: true, defaultValue: uuid_1.v4 },
    company_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false },
    user_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    addon_id: { type: sequelize_1.DataTypes.STRING(40), allowNull: false },
    name: { type: sequelize_1.DataTypes.STRING(120), allowNull: false },
    qty: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    unit_price: { type: sequelize_1.DataTypes.DECIMAL(10, 4), allowNull: false, defaultValue: 0 },
    setup_fee: { type: sequelize_1.DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
    per: { type: sequelize_1.DataTypes.STRING(40), allowNull: false, defaultValue: "seat" },
    entitlement_key: { type: sequelize_1.DataTypes.STRING(160), allowNull: true },
    status: { type: sequelize_1.DataTypes.ENUM("ACTIVE", "CANCELLED", "ENDED"), allowNull: false, defaultValue: "ACTIVE" },
    starts_at: { type: sequelize_1.DataTypes.DATEONLY, allowNull: true },
    ends_at: { type: sequelize_1.DataTypes.DATEONLY, allowNull: true },
    charge_token: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    created_at: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    updated_at: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
}, {
    sequelize: database_1.sequelize,
    tableName: "company_addons",
    modelName: "CompanyAddon",
    underscored: true,
    timestamps: true,
});
exports.default = CompanyAddon;
