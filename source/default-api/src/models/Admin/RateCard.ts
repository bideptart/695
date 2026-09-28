import { Model, DataTypes, Optional } from "sequelize";
import { sequelize } from "@config/database";
import { v4 } from "uuid";

interface RateCardAttributes {
    id?: number;
    uuid: string;
    name: string;
    service: "SMS" | "CALL" | "DID" | "FAX" | "MMS";
    type?: "Buy" | "Sell";
    total_rates: number;
    created_by?: string;
    created_at?: Date;
    updated_at?: Date;
}

interface RateCardCreationAttributes extends Optional<RateCardAttributes, "id"> { }

class RateCard extends Model<RateCardAttributes, RateCardCreationAttributes> implements RateCardAttributes {
    public id!: number;
    public uuid!: string;
    public name!: string;
    public service!: "SMS" | "CALL" | "DID" | "FAX" | "MMS";
    public type!: "Buy" | "Sell";
    public total_rates!: number;
    public created_by!: string;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

RateCard.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true,
        },
        uuid: {
            type: DataTypes.STRING(36),
            allowNull: false
        },
        name: {
            type: DataTypes.STRING(40),
            allowNull: false,
        },
        service: {
            type: DataTypes.ENUM("SMS", "CALL", "DID", "FAX", "MMS"),
            allowNull: false,
            defaultValue: "CALL",
        },
        type: {
            type: DataTypes.ENUM("Buy", "Sell"),
            allowNull: true,
            defaultValue: "Sell",
        },
        total_rates: {
            type: DataTypes.INTEGER,
            allowNull: false,
        },
        created_by: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        created_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        },
        updated_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        },
    },
    {
        sequelize,
        tableName: "ratecards",
        timestamps: false,
    }
);

export default RateCard;
