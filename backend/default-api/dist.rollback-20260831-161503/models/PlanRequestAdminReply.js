"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
class PlanRequestAdminReply extends sequelize_1.Model {
}
PlanRequestAdminReply.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
        defaultValue: uuid_1.v4,
    },
    plan_request_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
    },
    reply: {
        type: sequelize_1.DataTypes.TEXT("long"),
        allowNull: false,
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
    tableName: "plan_requests_admin_replies",
    modelName: "PlanRequestAdminReply",
    timestamps: false, // 👈 disables createdAt & updatedAt
    underscored: true,
});
PlanRequestAdminReply.sync(); // This creates the table if it doesn't exist (and does nothing if it already exists)
exports.default = PlanRequestAdminReply;
