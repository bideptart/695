/* One add-on a company holds: which, how many, at what price, since when.
   Written only by the payment webhook after the charge is taken; cancelled by
   the company through CompanyAddonController (ends_at = end of the paid period). */
import { DataTypes, Model } from "sequelize";
import { sequelize } from "../config/database";
import { v4 as uuidv4 } from "uuid";

class CompanyAddon extends Model {
    public id!: number;
    public uuid!: string;
    public company_uuid!: string;
    public user_uuid!: string | null;
    public addon_id!: string;
    public name!: string;
    public qty!: number;
    public unit_price!: number;
    public setup_fee!: number;
    public per!: string;
    public entitlement_key!: string | null;
    public status!: "ACTIVE" | "CANCELLED" | "ENDED";
    public starts_at!: string | null;
    public ends_at!: string | null;
    public charge_token!: string | null;
    public created_at!: Date;
    public updated_at!: Date;
}

CompanyAddon.init(
    {
        id: { type: DataTypes.INTEGER, autoIncrement: true, allowNull: false },
        uuid: { type: DataTypes.STRING(36), allowNull: false, primaryKey: true, defaultValue: uuidv4 },
        company_uuid: { type: DataTypes.STRING(36), allowNull: false },
        user_uuid: { type: DataTypes.STRING(36), allowNull: true },
        addon_id: { type: DataTypes.STRING(40), allowNull: false },
        name: { type: DataTypes.STRING(120), allowNull: false },
        qty: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
        unit_price: { type: DataTypes.DECIMAL(10, 4), allowNull: false, defaultValue: 0 },
        setup_fee: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
        per: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "seat" },
        entitlement_key: { type: DataTypes.STRING(160), allowNull: true },
        status: { type: DataTypes.ENUM("ACTIVE", "CANCELLED", "ENDED"), allowNull: false, defaultValue: "ACTIVE" },
        starts_at: { type: DataTypes.DATEONLY, allowNull: true },
        ends_at: { type: DataTypes.DATEONLY, allowNull: true },
        charge_token: { type: DataTypes.STRING(80), allowNull: true },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
        updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    {
        sequelize,
        tableName: "company_addons",
        modelName: "CompanyAddon",
        underscored: true,
        timestamps: true,
    },
);

export default CompanyAddon;
