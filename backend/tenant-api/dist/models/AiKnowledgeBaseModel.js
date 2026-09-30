"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initAiKnowledgeBaseModel = exports.AiKnowledgeBase = void 0;
const sequelize_1 = require("sequelize");
class AiKnowledgeBase extends sequelize_1.Model {
}
exports.AiKnowledgeBase = AiKnowledgeBase;
const initAiKnowledgeBaseModel = (sequelizeInstance) => {
    AiKnowledgeBase.init({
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
        name: {
            type: sequelize_1.DataTypes.STRING(255),
            allowNull: false,
        },
        source_type: {
            type: sequelize_1.DataTypes.ENUM("text", "url", "pdf", "website"),
            allowNull: false,
        },
        source_url: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
        file_name: {
            type: sequelize_1.DataTypes.STRING(255),
            allowNull: true,
        },
        raw_text: {
            type: sequelize_1.DataTypes.TEXT("long"),
            allowNull: true,
        },
        metadata: {
            type: sequelize_1.DataTypes.JSON,
            allowNull: true,
        },
        status: {
            type: sequelize_1.DataTypes.ENUM("processing", "ready", "failed"),
            allowNull: false,
            defaultValue: "ready",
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
        tableName: "ai_knowledge_bases",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
        paranoid: true,
        deletedAt: "deleted_at",
    });
    return AiKnowledgeBase;
};
exports.initAiKnowledgeBaseModel = initAiKnowledgeBaseModel;
exports.default = AiKnowledgeBase;
//# sourceMappingURL=AiKnowledgeBaseModel.js.map