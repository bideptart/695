"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
const RoleFeature_1 = __importDefault(require("./RoleFeature"));
class Role extends sequelize_1.Model {
}
// Initialize the model
Role.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: false,
        allowNull: false,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        defaultValue: uuid_1.v4,
        primaryKey: true,
        unique: true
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
    display: {
        type: sequelize_1.DataTypes.BOOLEAN,
        defaultValue: true,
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
    }
}, {
    sequelize: database_1.sequelize,
    tableName: "roles",
    modelName: "Role",
    timestamps: true,
    underscored: true,
});
Role.hasOne(RoleFeature_1.default, { foreignKey: "role_uuid", as: "plan_role_feature", constraints: false });
RoleFeature_1.default.belongsTo(Role, { foreignKey: "role_uuid", targetKey: "uuid", as: "role", constraints: false });
exports.default = Role;
