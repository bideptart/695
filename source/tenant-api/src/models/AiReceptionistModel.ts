import { AiAgentInterface, AiAgentInterfaceAttributes } from "@/models/modelInterfaces/AiReceptionistInterface";
import { DataTypes, Model, Sequelize } from "sequelize";

class AiAgent extends Model<AiAgentInterface, AiAgentInterfaceAttributes>
    implements AiAgentInterface {
    public id!: number;
    public uuid!: string;
    public company_uuid!: string;
    public agent_uuid!: string | null;
    public widgetKey!: string | null;
    public agentName!: string | null;
    public agentType!: string | null;
    public company!: string | null;
    public role!: string | null;
    public description!: string | null;
    public status!: "active" | "inactive";
    public systemPrompt!: string | null;
    public firstMessage!: string | null;
    public additionalSystemPrompt!: string | null;
    public language!: string | null;
    public agentVoice!: string | null;
    public useMessageExactly!: boolean;
    public text_uuid!: JSON | null;
    public url_uuid!: JSON | null;
    public pdf_uuid!: JSON | null;
    public site_uuid!: string;
    public did_uuid!: JSON | null;
    public forward_call_actions!: JSON | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
    public readonly deleted_at!: Date | null;
}

export const initAiAgentModel = (sequelizeInstance: Sequelize) => {
    AiAgent.init(
        {
            id: {
                type: DataTypes.INTEGER.UNSIGNED,
                autoIncrement: true,
                primaryKey: true,
            },
            uuid: {
                type: DataTypes.STRING(36),
                defaultValue: DataTypes.UUIDV4,
                allowNull: false,
                unique: true,
            },
            company_uuid: {
                type: DataTypes.STRING(36),
                allowNull: false,
            },
            agent_uuid: {
                type: DataTypes.STRING(36),
                allowNull: true,
            },
            widgetKey: {
                type: DataTypes.STRING(100),
                allowNull: true,
            },
            agentName: {
                type: DataTypes.STRING(100),
                allowNull: true,
            },
            agentType: {
                type: DataTypes.STRING(100),
                allowNull: true,
            },
            company: {
                type: DataTypes.STRING(100),
                allowNull: true,
                defaultValue: null,
            },
            role: {
                type: DataTypes.STRING(100),
                allowNull: true,
                defaultValue: null,
            },
            description: {
                type: DataTypes.STRING(255),
                allowNull: true,
                defaultValue: null,
            },
            status: {
                type: DataTypes.ENUM("active", "inactive"),
                allowNull: false,
                defaultValue: "active",
            },
            systemPrompt: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            additionalSystemPrompt: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            firstMessage: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            language: {
                type: DataTypes.STRING(20),
                allowNull: true,
            },
            agentVoice: {
                type: DataTypes.STRING(100),
                allowNull: true,
            },
            text_uuid: {
                type: DataTypes.JSON,
                allowNull: true,
                get() {
                    const value = this.getDataValue("text_uuid");
                    try {
                        return value && typeof value === "string" ? JSON.parse(value) : value;
                    } catch (e) {
                        return value;
                    }
                },
            },
            url_uuid: {
                type: DataTypes.JSON,
                allowNull: true,
                get() {
                    const value = this.getDataValue("url_uuid");
                    try {
                        return value && typeof value === "string" ? JSON.parse(value) : value;
                    } catch (e) {
                        return value;
                    }
                },
            },
            pdf_uuid: {
                type: DataTypes.JSON,
                allowNull: true,
                get() {
                    const value = this.getDataValue("pdf_uuid");
                    try {
                        return value && typeof value === "string" ? JSON.parse(value) : value;
                    } catch (e) {
                        return value;
                    }
                },
            },
            site_uuid: {
                type: DataTypes.STRING(36),
                allowNull: false,
            },
            did_uuid: {
                type: DataTypes.JSON,
                allowNull: true,
                get() {
                    const value = this.getDataValue("did_uuid");
                    try {
                        return value && typeof value === "string" ? JSON.parse(value) : value;
                    } catch (e) {
                        return value;
                    }
                },
            },
            useMessageExactly: {
                type: DataTypes.BOOLEAN,
                defaultValue: true,
            },
            forward_call_actions: {
                type: DataTypes.JSON,
                allowNull: true,
                get() {
                    const value = this.getDataValue("forward_call_actions");
                    try {
                        return value && typeof value === "string" ? JSON.parse(value) : value;
                    } catch (e) {
                        return value;
                    }
                },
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
            deleted_at: {
                type: DataTypes.DATE,
                allowNull: true,
                defaultValue: null,
            },
        },
        {
            sequelize: sequelizeInstance,
            tableName: "ai_receptionists",
            timestamps: true,
            createdAt: "created_at",
            updatedAt: "updated_at",
            paranoid: true,
            deletedAt: "deleted_at",
            indexes: [
                {
                    name: "idx_ai_receptionists_widget_key",
                    fields: ["widgetKey"],
                },
            ],
        },
    );

    return AiAgent;
};

export default AiAgent;
