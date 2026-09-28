import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { ITier, ITierCreationAttributes } from "@/interfaces/ITier";

class Tier extends Model<ITier, ITierCreationAttributes> implements ITier {
    public id!: number;
    public queue!: string;
    public agent!: string;
    public state!: string;
    public level!: number;
    public position!: number;


}

// Initialize the model
Tier.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true,
            allowNull: false,
        },
        queue: {
            type: DataTypes.STRING(100),
            allowNull: false
        },
        agent: {
            type: DataTypes.STRING(100),
            allowNull: false
        },
        state: {
            type: DataTypes.STRING(20),
            allowNull: false,
        },
        level: {
            type: DataTypes.TINYINT,
            allowNull: false,
            defaultValue: 0,
        },
        position: {
            type: DataTypes.TINYINT,
            allowNull: false,
            defaultValue: 0,
        }
    },
    {
        sequelize,
        tableName: "tiers",
        modelName: "Tier",
        timestamps: false,
        underscored: true,
    }
);

export default Tier;