import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { IDid, IDidCreationAttributes } from "../interfaces/IDID";
import { v4 } from "uuid";
import { IVerificationTokenAttributes, VerificationTokenAttributes } from "./request/IVerificationTokenAttributes";

class VerificationToken extends Model<IVerificationTokenAttributes, VerificationTokenAttributes> implements IVerificationTokenAttributes {
  public id!: number;
  public email!: string | null;
  public token!: string | null;
  public created_at!: Date;
  public updated_at!: Date;
}

VerificationToken.init(
  {
    id: {
      type: DataTypes.INTEGER.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    email: {
      type: DataTypes.STRING(36),
      allowNull: true,
    },
    token: {
      type: DataTypes.TEXT,
      allowNull: false,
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
    modelName: "VerificationToken",
    tableName: "verify_token",
    timestamps: true,
    underscored: true
  }
);


export default VerificationToken;
