"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/* The add-on price list, as a real table instead of the hard-coded array in
   AddonCatalogue.ts. A super-admin screen (Admin/AddonController) writes
   here; AddonCatalogue.ts's findAddon()/purchasableAddons() read it back
   through a short cache and re-shape each row into the AddonDefinition
   interface every existing caller (CompanyAddonController) already expects.

   Named AddonCatalogueEntry, not AddonCatalogue, so it does not collide with
   the helper module of that name in src/helpers - that file keeps its name
   and its pure-arithmetic exports; only where its data comes from changes. */
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
class AddonCatalogueEntry extends sequelize_1.Model {
}
AddonCatalogueEntry.init({
    id: { type: sequelize_1.DataTypes.INTEGER, autoIncrement: true, allowNull: false },
    uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false, primaryKey: true, defaultValue: uuid_1.v4 },
    addon_key: { type: sequelize_1.DataTypes.STRING(40), allowNull: false, unique: true },
    name: { type: sequelize_1.DataTypes.STRING(120), allowNull: false },
    price: { type: sequelize_1.DataTypes.DECIMAL(10, 4), allowNull: false, defaultValue: 0 },
    setup_fee: { type: sequelize_1.DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
    per: { type: sequelize_1.DataTypes.ENUM("seat", "number", "brand", "device", "account", "GB"), allowNull: false, defaultValue: "seat" },
    max_qty: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    purchasable: { type: sequelize_1.DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
    reason: { type: sequelize_1.DataTypes.STRING(255), allowNull: true },
    entitlement_key: { type: sequelize_1.DataTypes.STRING(160), allowNull: true },
    grants: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue("grants");
            try {
                return value && typeof value === "string" ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
    },
    /* Active by default - see the migration's own comment and
       20260917090000-plan-status-default-active.js for why this default
       matters more than it looks like it should. */
    status: { type: sequelize_1.DataTypes.ENUM("A", "D"), allowNull: false, defaultValue: "A" },
    sort_order: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    created_at: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updated_at: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, {
    sequelize: database_1.sequelize,
    modelName: "AddonCatalogueEntry",
    tableName: "addon_catalogue",
    timestamps: true,
    underscored: true,
});
exports.default = AddonCatalogueEntry;
