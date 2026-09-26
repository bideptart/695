"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database"); // Adjust path based on your project structure
class Admin extends sequelize_1.Model {
}
Admin.init({
    adminID: {
        type: sequelize_1.DataTypes.TINYINT.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    name: {
        type: sequelize_1.DataTypes.STRING(10),
        allowNull: true,
    },
    first_name: {
        type: sequelize_1.DataTypes.STRING(40),
        allowNull: true,
    },
    last_name: {
        type: sequelize_1.DataTypes.STRING(40),
        allowNull: true,
    },
    email: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    phone: {
        type: sequelize_1.DataTypes.STRING(15),
        allowNull: true,
    },
    password: {
        type: sequelize_1.DataTypes.STRING(65),
        allowNull: true,
    },
    profile: {
        type: sequelize_1.DataTypes.STRING(40),
        allowNull: true,
    },
    department: {
        type: sequelize_1.DataTypes.STRING(30),
        allowNull: true,
    },
    role: {
        type: sequelize_1.DataTypes.ENUM("AD", "SA"),
        allowNull: false,
        defaultValue: "SA",
    },
    access_permissions: {
        type: sequelize_1.DataTypes.JSON,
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
    tableName: "admins",
    timestamps: false, // MySQL already handles timestamps
});
exports.default = Admin;
