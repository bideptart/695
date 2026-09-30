"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class WholesaleApiLog extends sequelize_1.Model {
}
WholesaleApiLog.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
    },
    user_uuid: {
        type: sequelize_1.DataTypes.CHAR(36),
        allowNull: true,
    },
    company_uuid: {
        type: sequelize_1.DataTypes.CHAR(36),
        allowNull: true,
    },
    action: {
        type: sequelize_1.DataTypes.STRING,
        allowNull: true,
    },
    request_payload: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    response_payload: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
    },
    success: {
        type: sequelize_1.DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
    },
    error_message: {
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
    tableName: "wholesale_api_logs",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
});
exports.default = WholesaleApiLog;
