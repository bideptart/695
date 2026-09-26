"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initAiChatAgentModel = exports.AiChatAgent = void 0;
// @ts-nocheck
const sequelize_1 = require("sequelize");
class AiChatAgent extends sequelize_1.Model {
}
exports.AiChatAgent = AiChatAgent;
const initAiChatAgentModel = (sequelize) => {
    AiChatAgent.init({
        id: {
            type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
        },
        uuid: {
            type: sequelize_1.DataTypes.STRING(36),
            defaultValue: sequelize_1.DataTypes.UUIDV4,
            allowNull: false,
            unique: true,
        },
        company_uuid: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        agent_uuid: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        did_uuid: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        agentName: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
        },
        agentType: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
        },
        firstMessage: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        systemPrompt: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        widgetHeaderColor: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
        },
        widgetBubbleBackground: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: true,
        },
        widgetBubbleTextColor: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: true,
        },
        widgetIconColor: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: true,
        },
        widgetSendButtonColor: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: true,
        },
        widgetLoaderColor: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: true,
        },
        language: {
            type: sequelize_1.DataTypes.STRING(20),
            allowNull: false,
        },
        useMessageExactly: {
            type: sequelize_1.DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
        },
        additionalSystemPrompt: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        agentVoice: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
        },
        temperature: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: true,
        },
        detailsToCollect: {
            type: sequelize_1.DataTypes.JSON,
            allowNull: true,
        },
        agentAudioRecording: {
            type: sequelize_1.DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
        },
        agentTranscript: {
            type: sequelize_1.DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false,
        },
        idleReminder: {
            type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
            allowNull: true,
        },
        max_duration: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
        },
        ingestionIds: {
            type: sequelize_1.DataTypes.JSON,
            allowNull: true,
        },
        created_at: {
            type: sequelize_1.DataTypes.DATE,
            defaultValue: sequelize_1.DataTypes.NOW,
        },
        updated_at: {
            type: sequelize_1.DataTypes.DATE,
            defaultValue: sequelize_1.DataTypes.NOW,
        },
    }, {
        sequelize,
        tableName: "ai_chat_agents",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
    });
    return AiChatAgent;
};
exports.initAiChatAgentModel = initAiChatAgentModel;
//# sourceMappingURL=AiChatAgentModelOld.js.map