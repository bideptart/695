import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { v4 } from "uuid";
import { IOmniChannelSettingAttributes, OmniChannelSettingAttributes } from "./request/IOmniChannelSettingAttributes";

class OmniChannelSetting extends Model<IOmniChannelSettingAttributes, OmniChannelSettingAttributes> implements IOmniChannelSettingAttributes {
    public id!: number;
    public uuid!: string;
    public company_uuid!: string;
    public site_uuid!: string;
    public user_uuid!: string;
    public channel_setting!: string;
    public created_at!: Date;
    public updated_at!: Date;
}

// Initialize the model
OmniChannelSetting.init(
    {
        id: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true,
            allowNull: false,
        },
        uuid: {
            type: DataTypes.STRING(36),
            allowNull: false,
            defaultValue: v4
        },
        company_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true
        },
        site_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true
        },
        user_uuid: {
            type: DataTypes.STRING(36),
            allowNull: true,
        },
        channel_setting: {
            type: DataTypes.TEXT,
            allowNull: true,
            get() {
                const value = this.getDataValue('channel_setting');
                try {
                    return value && typeof value === 'string' ? JSON.parse(value) : value;
                } catch (e) {
                    return value;
                }
            },
            set(value: any) {
                this.setDataValue('channel_setting', JSON.stringify(value));
            },
            defaultValue: JSON.stringify({})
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
        },
    },
    {
        sequelize,
        tableName: "omni_channel_setting",
        modelName: "omniChannelSetting",
        timestamps: true,
        underscored: true,
        createdAt: 'created_at',  // Map the camelCase createdAt to snake_case
        updatedAt: 'updated_at',  // Map the camelCase updatedAt to snake_case
    }
);

// OmniChannelSetting.belongsTo(Company, {
//     foreignKey: 'company_uuid',
//     targetKey: 'uuid', // Matches the sourceKey in Company.hasMany
//     as: 'company',
// });

export default OmniChannelSetting;