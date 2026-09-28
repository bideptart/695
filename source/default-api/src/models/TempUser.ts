import { DataTypes, Model, Sequelize, Optional } from "sequelize";
import { v4 } from "uuid";
import { sequelize } from "../config/database";

// Define TypeScript interface for the table
interface TempUserAttributes {
  id: number;
  uuid: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  company_name: string;
  company_address: string;
  city: string;
  state: string;
  country: string;
  postal_code: string;
  plan_uuid: string;
  created_at: Date;
}

// For creating new records, all fields are required
// Except those defined as optional in the DB
interface TempUserCreationAttributes
  extends Optional<TempUserAttributes, "id" | "uuid" | "created_at"> {}

// Extend the Sequelize Model with TypeScript typing
class TempUser
  extends Model<TempUserAttributes, TempUserCreationAttributes>
  implements TempUserAttributes
{
  public id!: number;
  public uuid!: string;
  public first_name!: string;
  public last_name!: string;
  public email!: string;
  public phone!: string;
  public company_name!: string;
  public company_address!: string;
  public city!: string;
  public state!: string;
  public country!: string;
  public postal_code!: string;
  public plan_uuid!: string;
  public created_at!: Date;
}

TempUser.init(
  {
    id: {
      type: DataTypes.INTEGER.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    uuid: {
      type: DataTypes.STRING(36),
      defaultValue: v4,
      unique: true,
    },
    first_name: {
      type: DataTypes.STRING(20),
      allowNull: false,
    },
    last_name: {
      type: DataTypes.STRING(20),
      allowNull: false,
    },
    email: {
      type: DataTypes.STRING(60),
      allowNull: false,
    },
    phone: {
      type: DataTypes.STRING(15),
      allowNull: false,
    },
    company_name: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    company_address: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    city: {
      type: DataTypes.STRING(35),
      allowNull: false,
    },
    state: {
      type: DataTypes.STRING(35),
      allowNull: false,
    },
    country: {
      type: DataTypes.STRING(35),
      allowNull: false,
    },
    postal_code: {
      type: DataTypes.STRING(10),
      allowNull: false,
    },
    plan_uuid: {
      type: DataTypes.STRING(36),
      allowNull: false,
    },
    created_at: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    sequelize,
    modelName: "TempUser",
    tableName: "temp_users", // Replace with the actual table name
    timestamps: false, // No createdAt or updatedAt columns
  }
);

export default TempUser;
