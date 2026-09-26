"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class AISettings extends sequelize_1.Model {
    static find(arg0) {
        throw new Error("Method not implemented.");
    }
}
AISettings.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
    },
    company_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    agentId: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    created_by_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    name: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    type: {
        type: sequelize_1.DataTypes.ENUM("AI_ASSISTANT", "AI_BOT"),
        allowNull: true,
    },
    created_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
}, {
    sequelize: database_1.sequelize,
    tableName: "ai_settings",
    timestamps: false, // since only created_at exists, not updated_at
});
exports.default = AISettings;
