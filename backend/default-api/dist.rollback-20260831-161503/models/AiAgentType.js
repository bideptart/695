"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class AiAgentType extends sequelize_1.Model {
}
AiAgentType.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        allowNull: false,
        primaryKey: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
        defaultValue: sequelize_1.DataTypes.UUIDV4,
    },
    label: {
        type: sequelize_1.DataTypes.STRING(266),
        allowNull: true,
    },
    value: {
        type: sequelize_1.DataTypes.STRING(266),
        allowNull: true,
    },
    welcome_greeting: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    systemPrompt: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    voicePrompt: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    chatPrompt: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    active: {
        type: sequelize_1.DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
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
}, {
    sequelize: database_1.sequelize,
    tableName: "ai_agent_types",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
});
exports.default = AiAgentType;
