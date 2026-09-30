"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database"); // Adjust based on your setup
const Plan_1 = __importDefault(require("./Plan"));
class RequestPlan extends sequelize_1.Model {
}
RequestPlan.init({
    uuid: {
        type: sequelize_1.DataTypes.UUID,
        defaultValue: sequelize_1.DataTypes.UUIDV4, // Automatically generates a UUID
        primaryKey: true,
        allowNull: false,
    },
    company_uuid: {
        type: sequelize_1.DataTypes.UUID,
        allowNull: false,
    },
    plan_uuid: {
        type: sequelize_1.DataTypes.UUID,
        allowNull: true,
        references: {
            model: "Plan", // Table name, ensure this matches DB name
            key: "uuid",
        },
    },
    type: {
        type: sequelize_1.DataTypes.ENUM("IMMEDIATE", "REQUESTED"),
        defaultValue: "REQUESTED",
        allowNull: false,
    },
    duration: {
        type: sequelize_1.DataTypes.ENUM("1", "3", "12"),
        defaultValue: "1",
        allowNull: true,
    },
    status: {
        type: sequelize_1.DataTypes.ENUM("P", "E", "A", "C"),
        defaultValue: "P",
    },
    action_type: {
        type: sequelize_1.DataTypes.ENUM("UPGRADE", "DOWNGRADE", "CANCEL"),
        defaultValue: "UPGRADE",
        allowNull: false,
    },
    next_billing_date: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: true,
    },
    description: {
        type: sequelize_1.DataTypes.STRING(150),
        allowNull: true,
    },
    created_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
    deleted_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: true,
    },
}, {
    sequelize: database_1.sequelize,
    modelName: "RequestPlan",
    tableName: "request_plans",
    timestamps: false, // Since we are manually handling `created_at`
    paranoid: true, // Enables soft deletes (doesn't remove records, just sets deleted_at)
    underscored: true, // Uses snake_case column names
});
RequestPlan.hasOne(Plan_1.default, {
    foreignKey: "uuid", // Same foreign key as in hasOne
    sourceKey: "plan_uuid", // Corresponds to sourceKey in User
    as: "plan", // Alias for the reverse association
});
exports.default = RequestPlan;
