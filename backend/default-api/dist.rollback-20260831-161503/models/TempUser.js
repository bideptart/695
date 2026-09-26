"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const uuid_1 = require("uuid");
const database_1 = require("../config/database");
// Extend the Sequelize Model with TypeScript typing
class TempUser extends sequelize_1.Model {
}
TempUser.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        defaultValue: uuid_1.v4,
        unique: true,
    },
    first_name: {
        type: sequelize_1.DataTypes.STRING(20),
        allowNull: false,
    },
    last_name: {
        type: sequelize_1.DataTypes.STRING(20),
        allowNull: false,
    },
    email: {
        type: sequelize_1.DataTypes.STRING(60),
        allowNull: false,
    },
    phone: {
        type: sequelize_1.DataTypes.STRING(15),
        allowNull: false,
    },
    company_name: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: false,
    },
    company_address: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: false,
    },
    city: {
        type: sequelize_1.DataTypes.STRING(35),
        allowNull: false,
    },
    state: {
        type: sequelize_1.DataTypes.STRING(35),
        allowNull: false,
    },
    country: {
        type: sequelize_1.DataTypes.STRING(35),
        allowNull: false,
    },
    postal_code: {
        type: sequelize_1.DataTypes.STRING(10),
        allowNull: false,
    },
    plan_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
    },
    created_at: {
        type: sequelize_1.DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize_1.DataTypes.NOW,
    },
}, {
    sequelize: database_1.sequelize,
    modelName: "TempUser",
    tableName: "temp_users", // Replace with the actual table name
    timestamps: false, // No createdAt or updatedAt columns
});
exports.default = TempUser;
