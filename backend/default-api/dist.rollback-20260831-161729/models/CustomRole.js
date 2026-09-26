"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
class CustomRole extends sequelize_1.Model {
}
// Initialize the model
CustomRole.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: false,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        defaultValue: uuid_1.v4,
        primaryKey: true,
        unique: true
    },
    role_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false
    },
    company_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false
    },
    name: {
        type: sequelize_1.DataTypes.STRING(50),
        allowNull: false,
    },
    permission: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('permission');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
    },
    description: {
        type: sequelize_1.DataTypes.STRING(255),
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
    }
}, {
    sequelize: database_1.sequelize,
    tableName: "custom_roles",
    modelName: "CustomRole",
    underscored: true,
});
exports.default = CustomRole;
