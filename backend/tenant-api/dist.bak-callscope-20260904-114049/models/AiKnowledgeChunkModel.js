"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initAiKnowledgeChunkModel = exports.AiKnowledgeChunk = void 0;
const sequelize_1 = require("sequelize");
class AiKnowledgeChunk extends sequelize_1.Model {
}
exports.AiKnowledgeChunk = AiKnowledgeChunk;
const initAiKnowledgeChunkModel = (sequelizeInstance) => {
    AiKnowledgeChunk.init({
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
        knowledge_base_uuid: {
            type: sequelize_1.DataTypes.STRING(36),
            allowNull: false,
        },
        chunk_index: {
            type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
            allowNull: false,
        },
        content: {
            type: sequelize_1.DataTypes.TEXT("long"),
            allowNull: false,
        },
        metadata: {
            type: sequelize_1.DataTypes.JSON,
            allowNull: true,
        },
        token_count: {
            type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
            allowNull: true,
        },
        embedding_status: {
            type: sequelize_1.DataTypes.ENUM("pending", "indexed", "failed"),
            allowNull: false,
            defaultValue: "pending",
        },
        vector_key: {
            type: sequelize_1.DataTypes.STRING(255),
            allowNull: true,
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
        tableName: "ai_knowledge_chunks",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
        paranoid: true,
        deletedAt: "deleted_at",
    });
    return AiKnowledgeChunk;
};
exports.initAiKnowledgeChunkModel = initAiKnowledgeChunkModel;
exports.default = AiKnowledgeChunk;
//# sourceMappingURL=AiKnowledgeChunkModel.js.map