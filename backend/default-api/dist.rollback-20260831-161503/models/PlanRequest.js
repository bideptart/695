"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
const PlanRequestAdminReply_1 = __importDefault(require("./PlanRequestAdminReply"));
/* =======================
   Model
======================= */
class PlanRequest extends sequelize_1.Model {
}
PlanRequest.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
        defaultValue: uuid_1.v4,
    },
    website_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    full_name: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: false,
    },
    email: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: false,
    },
    contact: {
        type: sequelize_1.DataTypes.STRING(15),
        allowNull: true,
    },
    message: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
    },
    created_at: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
    updated_at: {
        type: sequelize_1.DataTypes.DATE,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
}, {
    sequelize: database_1.sequelize,
    modelName: "PlanRequest",
    tableName: "plan_requests",
    timestamps: false, // 👈 disables createdAt & updatedAt
    underscored: true,
});
PlanRequest.sync(); // This creates the table if it doesn't exist (and does nothing if it already exists)
PlanRequest.hasMany(PlanRequestAdminReply_1.default, {
    foreignKey: "plan_request_uuid",
    sourceKey: "uuid",
    as: "admin_replies",
    constraints: false
});
exports.default = PlanRequest;
