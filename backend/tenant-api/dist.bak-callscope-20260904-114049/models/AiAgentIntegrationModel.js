"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initAiAgentIntegrationModel = exports.AiAgentIntegration = void 0;
const sequelize_1 = require("sequelize");
class AiAgentIntegration extends sequelize_1.Model {
}
exports.AiAgentIntegration = AiAgentIntegration;
const initAiAgentIntegrationModel = (sequelizeInstance) => {
    AiAgentIntegration.init({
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
            allowNull: false,
        },
        domain: {
            type: sequelize_1.DataTypes.STRING(255),
            allowNull: false,
        },
        type: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: false,
            defaultValue: "custom",
        },
        status: {
            type: sequelize_1.DataTypes.ENUM("active", "inactive"),
            allowNull: false,
            defaultValue: "active",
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
        tableName: "ai_agent_integrations",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
        paranoid: true,
        deletedAt: "deleted_at",
    });
    return AiAgentIntegration;
};
exports.initAiAgentIntegrationModel = initAiAgentIntegrationModel;
exports.default = AiAgentIntegration;
//# sourceMappingURL=AiAgentIntegrationModel.js.map