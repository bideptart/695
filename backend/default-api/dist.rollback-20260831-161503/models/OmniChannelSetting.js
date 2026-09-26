"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
class OmniChannelSetting extends sequelize_1.Model {
}
// Initialize the model
OmniChannelSetting.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
        defaultValue: uuid_1.v4
    },
    company_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true
    },
    site_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true
    },
    user_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    channel_setting: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
        get() {
            const value = this.getDataValue('channel_setting');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
        set(value) {
            this.setDataValue('channel_setting', JSON.stringify(value));
        },
        defaultValue: JSON.stringify({})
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
    tableName: "omni_channel_setting",
    modelName: "omniChannelSetting",
    timestamps: true,
    underscored: true,
    createdAt: 'created_at', // Map the camelCase createdAt to snake_case
    updatedAt: 'updated_at', // Map the camelCase updatedAt to snake_case
});
// OmniChannelSetting.belongsTo(Company, {
//     foreignKey: 'company_uuid',
//     targetKey: 'uuid', // Matches the sourceKey in Company.hasMany
//     as: 'company',
// });
exports.default = OmniChannelSetting;
