"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
class OmaniChannel extends sequelize_1.Model {
}
OmaniChannel.init({
    id: {
        type: sequelize_1.DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
    },
    uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        unique: true,
        allowNull: true,
        primaryKey: true,
        defaultValue: uuid_1.v4,
    },
    tenant_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
    },
    company_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
    },
    site_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    user_uuid: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: true,
    },
    name: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    number_app_id: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    username: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    token: {
        type: sequelize_1.DataTypes.STRING(500),
        allowNull: true,
    },
    channel: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
        defaultValue: "whatsapp"
    },
    business_id: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    waba_id: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    phone_number_id: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    page_id: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    page_name: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    page_access_token: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    instagram_id: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    phone_number: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    display_phone_number: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    verified_name: {
        type: sequelize_1.DataTypes.STRING(255),
        allowNull: true,
    },
    access_token: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    system_user_token: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    waba_subscribed: {
        type: sequelize_1.DataTypes.BOOLEAN,
        allowNull: true,
        defaultValue: false,
    },
    phone_registered: {
        type: sequelize_1.DataTypes.BOOLEAN,
        allowNull: true,
        defaultValue: false,
    },
    phone_register_status: {
        type: sequelize_1.DataTypes.STRING(30),
        allowNull: false,
        defaultValue: "PARTIAL",
    },
    subscribed: {
        type: sequelize_1.DataTypes.BOOLEAN,
        allowNull: true,
        defaultValue: false,
    },
    permissions: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        defaultValue: {},
    },
    status: {
        type: sequelize_1.DataTypes.TINYINT,
        allowNull: false,
        defaultValue: 0,
    },
    error_code: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: true,
    },
    error_message: {
        type: sequelize_1.DataTypes.TEXT,
        allowNull: true,
    },
    created_by: {
        type: sequelize_1.DataTypes.STRING(36),
        allowNull: false,
    },
    omni_number: {
        type: sequelize_1.DataTypes.STRING(100),
        allowNull: false,
    },
    type: {
        type: sequelize_1.DataTypes.STRING(20),
        allowNull: false,
    },
    channel_members: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: true,
        get() {
            const value = this.getDataValue('channel_members');
            try {
                return value && typeof value === 'string' ? JSON.parse(value) : value;
            }
            catch (e) {
                return value;
            }
        },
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
    modelName: "OmaniChannel",
    tableName: "omni_channels",
    timestamps: true,
    underscored: true,
    indexes: [
        {
            name: "omni_channels_tenant_channel_instagram_unique",
            unique: true,
            fields: ["tenant_uuid", "channel", "instagram_id"],
        },
        {
            name: "omni_channels_tenant_channel_page_unique",
            unique: true,
            fields: ["tenant_uuid", "channel", "page_id"],
        },
        {
            name: "omni_channels_tenant_channel_phone_unique",
            unique: true,
            fields: ["tenant_uuid", "channel", "phone_number_id"],
        },
    ],
});
exports.default = OmaniChannel;
