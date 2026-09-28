import { sequelize } from "@/config/database_sql";
import { Model, DataTypes } from "sequelize";
import { v4 } from "uuid";
import { AiSettingAttributes, IAiSetting } from "./request/IAiSetting";

class AISetting extends Model<IAiSetting, AiSettingAttributes> implements IAiSetting {
    
    public id!: number;
    public uuid!: string | null;
    public company_uuid!: string | null;
    public agentId!: string | null;
    public created_by_uuid!: string | null;
    public name!: string | null;
    public type!: 'AI_ASSISTANT' | 'AI_BOT';
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

// Initialize the model
AISetting.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: false,
            allowNull: false,
        },
        uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
            primaryKey: true,
            defaultValue: v4,
        },
        agentId: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        created_by_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        name: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        type: {
            type: DataTypes.ENUM("AI_ASSISTANT", "AI_BOT"),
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
        tableName: "ai_settings",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    }
);


export default AISetting;