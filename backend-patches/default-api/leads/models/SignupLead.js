"use strict";
/* Sales-lead capture: one row per (email, plan_uuid) seen on /get-started. */
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class SignupLead extends sequelize_1.Model {
}
SignupLead.init({
    id: { type: sequelize_1.DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
    uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: false, unique: true },
    email: { type: sequelize_1.DataTypes.STRING(120), allowNull: false },
    first_name: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    last_name: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    plan_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
    path: { type: sequelize_1.DataTypes.STRING(20), allowNull: true },
    status: { type: sequelize_1.DataTypes.STRING(20), allowNull: false, defaultValue: "open" },
    created_at: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    updated_at: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    converted_at: { type: sequelize_1.DataTypes.DATE, allowNull: true },
}, {
    sequelize: database_1.sequelize,
    tableName: "signup_leads",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
    indexes: [
        { unique: true, fields: ["email", "plan_uuid"], name: "signup_leads_email_plan" },
    ],
});
exports.default = SignupLead;
