import { Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import { v4 } from "uuid";
import { CompanyLicenseCreationAttributes, ICompanyLicense } from "@/interfaces/ICompanyLicense";
import Company from "./Company";
import User from "./User";

class CompanyLicense
  extends Model<ICompanyLicense, CompanyLicenseCreationAttributes>
  implements ICompanyLicense {
  [x: string]: any;
  public id!: number;
  public uuid!: string;
  public user_uuid!: string;
  public company_uuid!: string;
  public is_license_revoked!: boolean;
  public created_at!: Date;
  public updated_at!: Date;
  // You can add custom methods for your model here
}

// Initialize the model
CompanyLicense.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      allowNull: false,
    },
    uuid: {
      type: DataTypes.STRING(36),
      allowNull: false,
      primaryKey: true,
      defaultValue: v4,
    },
    user_uuid: {
      type: DataTypes.STRING(36),
      allowNull: true,
    },
    company_uuid: {
      type: DataTypes.STRING(36),
      allowNull: false,
    },
    is_license_revoked: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: 0,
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
    sequelize, // Pass the Sequelize instance
    tableName: "company_licenses",
    modelName: "CompanyLicense",
    underscored: true,
    timestamps: true,
  }
);


export default CompanyLicense;
