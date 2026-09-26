"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class DeviceSecurity extends sequelize_1.Model {
}
DeviceSecurity.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.UUID,
        defaultValue: sequelize_1.DataTypes.UUIDV4,
        allowNull: false,
        primaryKey: true,
    },
    company_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    user_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    extension: {
        type: sequelize_1.DataTypes.INTEGER,
        allowNull: true,
    },
    ip_address: {
        type: sequelize_1.DataTypes.STRING(11),
        allowNull: true,
    },
    user_agent: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    version: {
        type: sequelize_1.DataTypes.STRING(6),
        allowNull: true,
    },
    token: {
        type: sequelize_1.DataTypes.STRING(40),
        allowNull: true,
    },
    device_id: {
        type: sequelize_1.DataTypes.STRING(40),
        allowNull: true,
    },
    device_token: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    device_type: {
        type: sequelize_1.DataTypes.ENUM("A", "I", "W", "D"),
        allowNull: false,
        defaultValue: "W",
    },
    device_token_voip: {
        type: sequelize_1.DataTypes.TEXT,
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
    tableName: "devices_securities",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
});
exports.default = DeviceSecurity;
