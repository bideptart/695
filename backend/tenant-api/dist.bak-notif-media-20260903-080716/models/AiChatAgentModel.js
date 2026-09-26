"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initAiChatAgentModel = exports.AiChatAgent = void 0;
const sequelize_1 = require("sequelize");
class AiChatAgent extends sequelize_1.Model {
}
exports.AiChatAgent = AiChatAgent;
const initAiChatAgentModel = (sequelizeInstance) => {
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
            allowNull: false,
        },
        agent_uuid: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        integration_uuid: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        widgetKey: {
            type: sequelize_1.DataTypes.STRING(100),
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
        company: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
            defaultValue: null,
        },
        role: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
            defaultValue: null,
        },
        description: {
            type: sequelize_1.DataTypes.STRING(255),
            allowNull: true,
            defaultValue: null,
        },
        status: {
            type: sequelize_1.DataTypes.ENUM("active", "inactive"),
            allowNull: false,
            defaultValue: "active",
        },
        systemPrompt: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        additionalSystemPrompt: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        firstMessage: {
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
            allowNull: true,
        },
        agentVoice: {
            type: sequelize_1.DataTypes.STRING(100),
            allowNull: true,
        },
        text_uuid: {
            type: sequelize_1.DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue("text_uuid");
                try {
                    return value && typeof value === "string"
                        ? JSON.parse(value)
                        : value;
                }
                catch (e) {
                    return value;
                }
            },
        },
        url_uuid: {
            type: sequelize_1.DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue("url_uuid");
                try {
                    return value && typeof value === "string"
                        ? JSON.parse(value)
                        : value;
                }
                catch (e) {
                    return value;
                }
            },
        },
        pdf_uuid: {
            type: sequelize_1.DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue("pdf_uuid");
                try {
                    return value && typeof value === "string"
                        ? JSON.parse(value)
                        : value;
                }
                catch (e) {
                    return value;
                }
            },
        },
        site_uuid: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: true,
        },
        did_uuid: {
            type: sequelize_1.DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue("did_uuid");
                try {
                    return value && typeof value === "string"
                        ? JSON.parse(value)
                        : value;
                }
                catch (e) {
                    return value;
                }
            },
        },
        useMessageExactly: {
            type: sequelize_1.DataTypes.BOOLEAN,
            defaultValue: false,
        },
        forward_call_actions: {
            type: sequelize_1.DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue("forward_call_actions");
                try {
                    return value && typeof value === "string"
                        ? JSON.parse(value)
                        : value;
                }
                catch (e) {
                    return value;
                }
            },
        },
        created_at: {
            type: sequelize_1.DataTypes.DATE,
            allowNull: false,
            defaultValue: sequelize_1.DataTypes.NOW,
        },
        updated_at: {
            type: sequelize_1.DataTypes.DATE,
            allowNull: false,
            defaultValue: sequelize_1.DataTypes.NOW,
        },
        deleted_at: {
            type: sequelize_1.DataTypes.DATE,
            allowNull: true,
            defaultValue: null,
        },
    }, {
        sequelize: sequelizeInstance,
        tableName: "ai_chat_agents_new",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
        paranoid: true,
        deletedAt: "deleted_at",
        indexes: [
            {
                name: "idx_ai_chat_agents_widget_key",
                fields: ["widgetKey"],
            },
        ],
    });
    return AiChatAgent;
};
exports.initAiChatAgentModel = initAiChatAgentModel;
exports.default = AiChatAgent;
//# sourceMappingURL=AiChatAgentModel.js.map