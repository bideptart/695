import { Model, DataTypes } from "sequelize";
import { v4 } from "uuid";
import { IOmniChannel, OmniChannelAttributes } from "../request/IOmniChannel";
import { sequelize } from "@/config/database_sql";
class OmaniChannel extends Model<OmniChannelAttributes> implements IOmniChannel {
  public id!: number;
  public uuid!: string | null;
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
  public channel_members!: JSON;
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
    underscored: true
  }
);

export default OmaniChannel;
