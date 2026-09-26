"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
class AIUser extends sequelize_1.Model {
}
AIUser.init({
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
    ai_user_id: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    api_key: {
        type: sequelize_1.DataTypes.STRING(255),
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
    tableName: "ai_users",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at"
});
// AIUser.belongsTo(User, {
//     foreignKey: "user_uuid",
//     as: "user",
//     constraints: false,
// });
exports.default = AIUser;
