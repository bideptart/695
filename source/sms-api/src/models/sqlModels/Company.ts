import { Model, DataTypes } from "sequelize";
import { sequelize } from "@/config/database_sql";
import { CompanyCreationAttributes, ICompany } from "./request/ICompany";
import { v4 } from "uuid";

class Company
  extends Model<ICompany, CompanyCreationAttributes>
  implements ICompany {
  public id!: number;
  public uuid!: string;
  public name!: string;
  public db_name!: string;
  public plan_uuid!: string;
  public plan_duration!: number;
  public plan_start_date!: string | null;
  public plan_expiration_date!: string | null;
  public plan_status!: "ACTIVE" | "EXPIRED" | "INACTIVE";
  public amount!: number;
  public address!: string | null;
  public city!: string | null;
  public state!: string | null;
  public country!: string | null;
  public postal_code!: string | null;
  public address_proofs!: string | null;
  public identity_proofs!: string | null;
  public licenses!: number;
  public call_duration!: number;
  public call_duration_used!: number;
  public toll_free_duration!: number;
  public toll_free_duration_used!: number;
  public sms!: number;
  public sms_used!: number;
  public allow_country!: any;
  public plan_features!: any;
  public purchase_plan_detail!: JSON | null;
  public stripe_token!: string | null;
  public payment_status!: number;
  public db_status!: number;
  public sms_active!: boolean;
  public call_active!: boolean;
  public ai_active!: boolean;
  public billing_active!: boolean;
  public email_verified!: boolean;
  public payment_verified!: boolean;
  public free_did!: boolean;
  public plan_features_temp!: JSON | null;
  public created_at!: Date;
  public updated_at!: Date;
  public deleted_at!: Date | null;
  public DiffDate!: Number;

  // You can add custom methods for your model here
}

// Initialize the model
Company.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: false,
      allowNull: false,
    },
    uuid: {
      type: DataTypes.STRING(36),
      allowNull: false,
      primaryKey: true,
      defaultValue: v4,
    },
    name: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    db_name: {
      type: DataTypes.STRING(60),
      allowNull: false,
    },
    plan_uuid: {
      type: DataTypes.STRING(36),
      allowNull: false,
    },
    plan_duration: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    plan_start_date: {
      type: DataTypes.DATEONLY,
      allowNull: true,
    },
    plan_expiration_date: {
      type: DataTypes.DATEONLY,
      allowNull: true,
    },
    plan_status: {
      type: DataTypes.ENUM("ACTIVE", "EXPIRED", "INACTIVE"),
      allowNull: true,
    },
    amount: {
      type: DataTypes.DECIMAL(15, 2),
      defaultValue: 0,
    },
    address: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    city: {
      type: DataTypes.STRING(35),
      allowNull: true,
    },
    state: {
      type: DataTypes.STRING(35),
      allowNull: true,
    },
    country: {
      type: DataTypes.STRING(35),
      allowNull: true,
    },
    postal_code: {
      type: DataTypes.STRING(10),
      allowNull: true,
    },
    address_proofs: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    identity_proofs: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    licenses: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    call_duration: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    call_duration_used: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    toll_free_duration: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    toll_free_duration_used: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    sms: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    sms_used: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    allow_country: {
      type: DataTypes.JSON,
      allowNull: true,
      get() {
        const value = this.getDataValue('allow_country');
        try {
          return value && typeof value === 'string' ? JSON.parse(value) : value;
        } catch (e) {
          return value;
        }
      }
    },
    purchase_plan_detail: {
      type: DataTypes.JSON,
      allowNull: true,
    },
    plan_features: {
      type: DataTypes.JSON,
      allowNull: true,
      get() {
        const value = this.getDataValue('plan_features');
        try {
          return value && typeof value === 'string' ? JSON.parse(value) : value;
        } catch (e) {
          return value;
        }
      }
    },
    stripe_token: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    payment_status: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    db_status: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    sms_active: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    call_active: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    ai_active: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    billing_active: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    email_verified: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    payment_verified: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    free_did: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    plan_features_temp: {
      type: DataTypes.JSON,
      allowNull: true,
      get() {
        const value = this.getDataValue('plan_features_temp');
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
    },
    deleted_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    sequelize, // Pass the Sequelize instance
    tableName: "companies",
    modelName: "Company",
    timestamps: true,
    paranoid: true,
    underscored: true,
  }
);

export default Company;
