import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { v4 } from "uuid";
import Company from "./Company";
import User from "./User";
import { CardCreationAttributes, ICard } from "@/interfaces/ICard";

class Card extends Model<ICard, CardCreationAttributes> implements ICard {
    public id!: number;
    public uuid!: string | null;
    public user_uuid!: string | null;
    public amount!: number | null;
    public company_uuid!: string | null;
    public card_id!: string | null;
    public payment_method_id!: string;
    public last4!: string | null;
    public exp_month!: string | null;
    public exp_year!: string | null;
    public brand!: string | null;
    public is_primary!: number;
    public last_used!: Date | null;
    public created_at!: Date;
    public updated_at!: Date;
}

// Initialize the model
Card.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            allowNull: false,
        },
        uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
            primaryKey: true,
            defaultValue: v4,
        },
        user_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        company_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        card_id: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        payment_method_id: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        amount: {
            type: DataTypes.DECIMAL(10, 3),
            allowNull: true,
        },
        last4: {
            type: DataTypes.SMALLINT,
            allowNull: true,
        },
        exp_month: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        exp_year: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        brand: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        is_primary: {
            type: DataTypes.TINYINT,
            allowNull: false,
            defaultValue: 0,  // Default to secondary
        },
        last_used: {
            type: DataTypes.DATE,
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
        }
    },
    {
        sequelize,
        tableName: "cards",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    },
);

export default Card;