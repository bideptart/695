"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
class AdminNotification extends sequelize_1.Model {
}
AdminNotification.init({
    id: {
        type: sequelize_1.DataTypes.BIGINT,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
        defaultValue: sequelize_1.DataTypes.UUIDV4,
    },
    title: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    description: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    role: {
        type: sequelize_1.DataTypes.ENUM("GLOBAL", "ADMIN", "SUB-ADMIN", "MANAGER", "AGENT"),
        allowNull: true,
        defaultValue: "GLOBAL",
    },
    version: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    status: {
        type: sequelize_1.DataTypes.ENUM("DRAFT", "PUBLISHED"),
        allowNull: true,
        defaultValue: "DRAFT",
    },
    publish_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: true,
    },
    dispatched_at: {
        type: sequelize_1.DataTypes.DATE,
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
}, {
    sequelize: database_1.sequelize,
    modelName: "AdminNotification",
    tableName: "admin_notifications",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
    underscored: true,
    charset: "utf8mb4",
    collate: "utf8mb4_unicode_ci",
    indexes: [{ name: "uuid", fields: ["uuid"] }],
});
exports.default = AdminNotification;
