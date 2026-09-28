import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { IOmniChannel, OmniChannelAttributes } from "../interfaces/IOmniChannel";
import { v4 } from "uuid";
class OmaniChannel extends Model<OmniChannelAttributes> implements IOmniChannel {
    public id!: number;
    public uuid!: string | null;
    public tenant_uuid!: string;
    public company_uuid!: string | null;
    public site_uuid!: string | null;
    public user_uuid!: string | null;
    public created_by!: string;
    public name!: string | null;
    public username!: string | null;
    public omni_number!: string | null;
    public type!: string | null;
    public number_app_id!: string | null;
    public token!: string | null;
    public channel!: string | null;
    public business_id!: string | null;
    public waba_id!: string | null;
    public phone_number_id!: string | null;
    public page_id!: string | null;
    public page_name!: string | null;
    public page_access_token!: string | null;
    public instagram_id!: string | null;
    public phone_number!: string | null;
    public display_phone_number!: string | null;
    public verified_name!: string | null;
    public access_token!: string | null;
    public system_user_token!: string | null;
    public waba_subscribed!: boolean | null;
    public phone_registered!: boolean | null;
    public phone_register_status!: string;
    public subscribed!: boolean | null;
    public permissions!: Record<string, boolean> | null;
    public status!: number;
    public error_code!: string | null;
    public error_message!: string | null;
    public channel_members!: JSON | null;
    public created_at!: Date;
    public updated_at!: Date;
}

OmaniChannel.init(
    {
        id: {
            type: DataTypes.INTEGER.UNSIGNED,
            autoIncrement: true,
        },
        uuid: {
            type: DataTypes.STRING(36),
            unique: true,
            allowNull: true,
            primaryKey: true,
            defaultValue: v4,
        },
        tenant_uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
        },
        company_uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
        },
        site_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        user_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        name: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        number_app_id: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        username: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        token: {
            type: DataTypes.STRING(500),
            allowNull: true,
        },
        channel: {
            type: DataTypes.STRING(100),
            allowNull: true,
            defaultValue: "whatsapp"
        },
        business_id: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        waba_id: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        phone_number_id: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        page_id: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        page_name: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        page_access_token: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        instagram_id: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        phone_number: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        display_phone_number: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        verified_name: {
            type: DataTypes.STRING(255),
            allowNull: true,
        },
        access_token: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        system_user_token: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        waba_subscribed: {
            type: DataTypes.BOOLEAN,
            allowNull: true,
            defaultValue: false,
        },
        phone_registered: {
            type: DataTypes.BOOLEAN,
            allowNull: true,
            defaultValue: false,
        },
        phone_register_status: {
            type: DataTypes.STRING(30),
            allowNull: false,
            defaultValue: "PARTIAL",
        },
        subscribed: {
            type: DataTypes.BOOLEAN,
            allowNull: true,
            defaultValue: false,
        },
        permissions: {
            type: DataTypes.JSON,
            allowNull: true,
            defaultValue: {},
        },
        status: {
            type: DataTypes.TINYINT,
            allowNull: false,
            defaultValue: 0,
        },
        error_code: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        error_message: {
            type: DataTypes.TEXT,
            allowNull: true,
        },
        created_by: {
            type: DataTypes.STRING(36),
            allowNull: false,
        },
        omni_number: {
            type: DataTypes.STRING(100),
            allowNull: false,
        },
        type: {
            type: DataTypes.STRING(20),
            allowNull: false,
        },
        channel_members: {
            type: DataTypes.JSON,
            allowNull: true,
            get() {
                const value = this.getDataValue('channel_members');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },
        },
        created_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        },
        updated_at: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: DataTypes.NOW,
        }
    },
    {
        sequelize,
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
    }
);

export default OmaniChannel;
