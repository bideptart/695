"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/* Whether one add-on is INCLUDED free, ADD_ON (its usual price) or
   NOT_AVAILABLE on one specific plan. No row for a pair means ADD_ON at the
   catalogue's own price - this table only ever holds exceptions, not every
   plan x add-on combination.

   Foundation only, same note as the migration that creates this table:
   nothing reads it yet. It exists so AdminAddonController can let a super-
   admin set these relationships now, ready for the purchase flow and the
   pricing page to act on them once that phase is built. */
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
const AddonCatalogueEntry_1 = __importDefault(require("./AddonCatalogueEntry"));
const Plan_1 = __importDefault(require("./Plan"));
class AddonPlanOverride extends sequelize_1.Model {
}
AddonPlanOverride.init({
    id: { type: sequelize_1.DataTypes.INTEGER, autoIncrement: true, allowNull: false },
    uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false, primaryKey: true, defaultValue: uuid_1.v4 },
    addon_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false },
    plan_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false },
    state: { type: sequelize_1.DataTypes.ENUM("INCLUDED", "ADD_ON", "NOT_AVAILABLE"), allowNull: false, defaultValue: "ADD_ON" },
    override_price: { type: sequelize_1.DataTypes.DECIMAL(10, 4), allowNull: true },
    created_at: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
    updated_at: { type: sequelize_1.DataTypes.DATE, defaultValue: sequelize_1.DataTypes.NOW },
}, {
    sequelize: database_1.sequelize,
    modelName: "AddonPlanOverride",
    tableName: "addon_plan_overrides",
    timestamps: true,
    underscored: true,
});
AddonPlanOverride.belongsTo(AddonCatalogueEntry_1.default, { foreignKey: "addon_uuid", targetKey: "uuid", as: "addon" });
AddonCatalogueEntry_1.default.hasMany(AddonPlanOverride, { foreignKey: "addon_uuid", sourceKey: "uuid", as: "plan_overrides" });
AddonPlanOverride.belongsTo(Plan_1.default, { foreignKey: "plan_uuid", targetKey: "uuid", as: "plan" });
Plan_1.default.hasMany(AddonPlanOverride, { foreignKey: "plan_uuid", sourceKey: "uuid", as: "addon_overrides" });
exports.default = AddonPlanOverride;
