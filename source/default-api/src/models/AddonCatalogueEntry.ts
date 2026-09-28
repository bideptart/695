/* The add-on price list, as a real table instead of the hard-coded array in
   AddonCatalogue.ts. A super-admin screen (Admin/AddonController) writes
   here; AddonCatalogue.ts's findAddon()/purchasableAddons() read it back
   through a short cache and re-shape each row into the AddonDefinition
   interface every existing caller (CompanyAddonController) already expects.

   Named AddonCatalogueEntry, not AddonCatalogue, so it does not collide with
   the helper module of that name in src/helpers - that file keeps its name
   and its pure-arithmetic exports; only where its data comes from changes. */
import { DataTypes, Model } from "sequelize";
import { sequelize } from "../config/database";
import { v4 as uuidv4 } from "uuid";

class AddonCatalogueEntry extends Model {
    public id!: number;
    public uuid!: string;
    public addon_key!: string;
    public name!: string;
    public price!: number;
    public setup_fee!: number;
    public per!: "seat" | "number" | "brand" | "device" | "account" | "GB";
    public max_qty!: number;
    public purchasable!: 0 | 1;
    public reason!: string | null;
    public entitlement_key!: string | null;
    public grants!: Record<string, number> | null;
    public status!: "A" | "D";
    public sort_order!: number;
    public created_at!: Date;
    public updated_at!: Date;
}

AddonCatalogueEntry.init(
    {
        id: { type: DataTypes.INTEGER, autoIncrement: true, allowNull: false },
        uuid: { type: DataTypes.STRING(36), allowNull: false, primaryKey: true, defaultValue: uuidv4 },
        addon_key: { type: DataTypes.STRING(40), allowNull: false, unique: true },
        name: { type: DataTypes.STRING(120), allowNull: false },
        price: { type: DataTypes.DECIMAL(10, 4), allowNull: false, defaultValue: 0 },
        setup_fee: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
        per: { type: DataTypes.ENUM("seat", "number", "brand", "device", "account", "GB"), allowNull: false, defaultValue: "seat" },
        max_qty: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        purchasable: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 1 },
        reason: { type: DataTypes.STRING(255), allowNull: true },
        entitlement_key: { type: DataTypes.STRING(160), allowNull: true },
        grants: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue("grants");
                try {
                    return value && typeof value === "string" ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },
        },
        /* Active by default - see the migration's own comment and
           20260917090000-plan-status-default-active.js for why this default
           matters more than it looks like it should. */
        status: { type: DataTypes.ENUM("A", "D"), allowNull: false, defaultValue: "A" },
        sort_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        created_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
        updated_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    },
    {
        sequelize,
        modelName: "AddonCatalogueEntry",
        tableName: "addon_catalogue",
        timestamps: true,
        underscored: true,
    },
);

export default AddonCatalogueEntry;
