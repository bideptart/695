// @ts-nocheck
import { DataTypes, Model, Sequelize } from "sequelize";
import { AiChatAgentAttributes, AiChatAgentInterfaceAttributes } from "./modelInterfaces/AiChatAgentInterface";



export class AiChatAgent extends Model<AiChatAgentAttributes, AiChatAgentInterfaceAttributes>
    implements AiChatAgentAttributes {

    public id!: number;
    public uuid!: string;
    public company_uuid!: string | null;
    public agent_uuid!: string | null;
    public did_uuid!: string | null;
    public agentName!: string | null;
    public agentType!: string | null;
    public firstMessage!: string | null;
    public systemPrompt!: string | null;
    public widgetHeaderColor!: string | null;
    public widgetBubbleBackground!: string | null;
    public widgetBubbleTextColor!: string | null;
    public widgetIconColor!: string | null;
    public widgetSendButtonColor!: string | null;
    public widgetLoaderColor!: string | null;
    public language!: string;
    public useMessageExactly!: boolean;
    public additionalSystemPrompt!: string | null;
    public agentVoice!: string | null;
    public temperature!: string | null;
    public detailsToCollect!: object | null;
    public agentAudioRecording!: boolean;
    public agentTranscript!: boolean;
    public idleReminder!: number | null;
    public max_duration!: string | null;
    public ingestionIds!: object | null;

    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

export const initAiChatAgentModel = (sequelize: Sequelize) => {
    AiChatAgent.init(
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
                allowNull: true,
            },
            agent_uuid: {
                type: DataTypes.STRING(36),
                allowNull: true,
            },
            did_uuid: {
                type: DataTypes.STRING(36),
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
            firstMessage: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            systemPrompt: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            widgetHeaderColor: {
                type: DataTypes.STRING(100),
                allowNull: true,
            },
            widgetBubbleBackground: {
                type: DataTypes.STRING(50),
                allowNull: true,
            },
            widgetBubbleTextColor: {
                type: DataTypes.STRING(50),
                allowNull: true,
            },
            widgetIconColor: {
                type: DataTypes.STRING(50),
                allowNull: true,
            },
            widgetSendButtonColor: {
                type: DataTypes.STRING(50),
                allowNull: true,
            },
            widgetLoaderColor: {
                type: DataTypes.STRING(50),
                allowNull: true,
            },
            language: {
                type: DataTypes.STRING(20),
                allowNull: false,
            },
            useMessageExactly: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: false,
            },
            additionalSystemPrompt: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            agentVoice: {
                type: DataTypes.STRING(100),
                allowNull: true,
            },
            temperature: {
                type: DataTypes.STRING(50),
                allowNull: true,
            },
            detailsToCollect: {
                type: DataTypes.JSON,
                allowNull: true,
            },
            agentAudioRecording: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: false,
            },
            agentTranscript: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: false,
            },
            idleReminder: {
                type: DataTypes.INTEGER.UNSIGNED,
                allowNull: true,
            },
            max_duration: {
                type: DataTypes.STRING(100),
                allowNull: true,
            },
            ingestionIds: {
                type: DataTypes.JSON,
                allowNull: true,
            },
            created_at: {
                type: DataTypes.DATE,
                defaultValue: DataTypes.NOW,
            },
            updated_at: {
                type: DataTypes.DATE,
                defaultValue: DataTypes.NOW,
            },
        },
        {
            sequelize,
            tableName: "ai_chat_agents",
            timestamps: true,
            createdAt: "created_at",
            updatedAt: "updated_at",
        }
    );

    return AiChatAgent;
};
