import { Model, DataTypes, Optional } from "sequelize";
import { sequelize } from "../config/database";

export interface IWholesaleApiLog {
  id: number;
  user_uuid?: string;
  company_uuid?: string;
  action?: string;
  request_payload?: object;
  response_payload?: object;
  success?: boolean;
  error_message?: string;
  created_at?: Date;
  updated_at?: Date;
}

interface WholesaleApiLogCreationAttributes extends Optional<IWholesaleApiLog, "id"> { }

class WholesaleApiLog
  extends Model<IWholesaleApiLog, WholesaleApiLogCreationAttributes>
  implements IWholesaleApiLog {
  public id!: number;
  public user_uuid?: string;
  public company_uuid?: string;
  public action?: string;
  public request_payload?: object;
  public response_payload?: object;
  public success?: boolean;
  public error_message?: string;
  public readonly created_at!: Date;
  public readonly updated_at!: Date;
}

WholesaleApiLog.init(
  {
    id: {
      type: DataTypes.INTEGER.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    user_uuid: {
      type: DataTypes.CHAR(36),
      allowNull: true,
    },
    company_uuid: {
      type: DataTypes.CHAR(36),
      allowNull: true,
    },
    action: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    request_payload: {
      type: DataTypes.JSON,
      allowNull: true,
    },
    response_payload: {
      type: DataTypes.JSON,
      allowNull: true,
    },
    success: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    error_message: {
      type: DataTypes.TEXT,
      allowNull: true,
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
    tableName: "wholesale_api_logs",
    timestamps: true,
    createdAt: "created_at",
    updatedAt: "updated_at",
  }
);

export default WholesaleApiLog;
