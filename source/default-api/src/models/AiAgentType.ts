import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { AiAgentTypeCreationAttributes, IAiAgentType } from "@/interfaces/IAgentType";

class AiAgentType extends Model<IAiAgentType, AiAgentTypeCreationAttributes> implements IAiAgentType {
    public id!: number;
    public uuid!: string | null;
    public label!: string | null;
    public value!: string | null;
    public welcome_greeting!: string | null;
    public systemPrompt!: string | null;
    public voicePrompt?: string | null;
    public chatPrompt?: string | null;
    public active!: boolean;
    public created_at!: Date;
    public updated_at!: Date;
}

AiAgentType.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
            allowNull: false,
            primaryKey: true,
        },
        uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
            defaultValue: DataTypes.UUIDV4,
        },
        label: {
            type: DataTypes.STRING(266),
            allowNull: true,
        },
        value: {
            type: DataTypes.STRING(266),
            allowNull: true,
        },
        welcome_greeting: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        systemPrompt: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        voicePrompt: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        chatPrompt: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        active: {
            type: DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: true,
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
        tableName: "ai_agent_types",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    },
);

export default AiAgentType;
