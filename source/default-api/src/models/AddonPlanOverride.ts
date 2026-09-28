/* Whether one add-on is INCLUDED free, ADD_ON (its usual price) or
   NOT_AVAILABLE on one specific plan. No row for a pair means ADD_ON at the
   catalogue's own price - this table only ever holds exceptions, not every
   plan x add-on combination.

   Foundation only, same note as the migration that creates this table:
   nothing reads it yet. It exists so AdminAddonController can let a super-
   admin set these relationships now, ready for the purchase flow and the
   pricing page to act on them once that phase is built. */
import { DataTypes, Model } from "sequelize";
import { sequelize } from "../config/database";
import { v4 as uuidv4 } from "uuid";
import AddonCatalogueEntry from "./AddonCatalogueEntry";
import Plan from "./Plan";

class AddonPlanOverride extends Model {
    public id!: number;
    public uuid!: string;
    public addon_uuid!: string;
    public plan_uuid!: string;
    public state!: "INCLUDED" | "ADD_ON" | "NOT_AVAILABLE";
    public override_price!: number | null;
    public created_at!: Date;
    public updated_at!: Date;
}

AddonPlanOverride.init(
    {
        id: { type: DataTypes.INTEGER, autoIncrement: true, allowNull: false },
        uuid: { type: DataTypes.STRING(36), allowNull: false, primaryKey: true, defaultValue: uuidv4 },
        addon_uuid: { type: DataTypes.STRING(36), allowNull: false },
        plan_uuid: { type: DataTypes.STRING(36), allowNull: false },
        state: { type: DataTypes.ENUM("INCLUDED", "ADD_ON", "NOT_AVAILABLE"), allowNull: false, defaultValue: "ADD_ON" },
        override_price: { type: DataTypes.DECIMAL(10, 4), allowNull: true },
        created_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
        updated_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    },
    {
        sequelize,
        modelName: "AddonPlanOverride",
        tableName: "addon_plan_overrides",
        timestamps: true,
        underscored: true,
    },
);

AddonPlanOverride.belongsTo(AddonCatalogueEntry, { foreignKey: "addon_uuid", targetKey: "uuid", as: "addon" });
AddonCatalogueEntry.hasMany(AddonPlanOverride, { foreignKey: "addon_uuid", sourceKey: "uuid", as: "plan_overrides" });

AddonPlanOverride.belongsTo(Plan, { foreignKey: "plan_uuid", targetKey: "uuid", as: "plan" });
Plan.hasMany(AddonPlanOverride, { foreignKey: "plan_uuid", sourceKey: "uuid", as: "addon_overrides" });

export default AddonPlanOverride;
