import { Model, DataTypes, Optional } from "sequelize";
import { sequelize } from "../config/database"; // Adjust based on your setup
import Plan from "./Plan";
interface RequestPlanAttributes {
  uuid: string;
  company_uuid: string;
  plan_uuid: string;
  type: 'IMMEDIATE' | 'REQUESTED';
  duration: "1" | "3" | "12";
  status: "P" | "E" | "A" | "C";
  action_type: "UPGRADE" | "DOWNGRADE" | "CANCEL";
  next_billing_date: Date;
  description?: string;
  created_at: Date;
  deleted_at?: Date | null;
}

// Optional fields for creation
interface RequestPlanCreationAttributes
  extends Optional<
    RequestPlanAttributes,
    "uuid" | "created_at" | "deleted_at"
  > { }

class RequestPlan
  extends Model<RequestPlanAttributes, RequestPlanCreationAttributes>
  implements RequestPlanAttributes {
  public uuid!: string;
  public company_uuid!: string;
  public plan_uuid!: string;
  public type!: 'IMMEDIATE' | 'REQUESTED';
  public duration!: "1" | "3" | "12";
  public status!: "P" | "E" | "A" | "C";
  public action_type!: "UPGRADE" | "DOWNGRADE" | "CANCEL";
  public next_billing_date!: Date;
  public description?: string;
  public created_at!: Date;
  public deleted_at?: Date | null;
}

RequestPlan.init(
  {
    uuid: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4, // Automatically generates a UUID
      primaryKey: true,
      allowNull: false,
    },
    company_uuid: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    plan_uuid: {
      type: DataTypes.UUID,
      allowNull: true,
      references: {
        model: "Plan", // Table name, ensure this matches DB name
        key: "uuid",
      },
    },
    type: {
      type: DataTypes.ENUM("IMMEDIATE", "REQUESTED"),
      defaultValue: "REQUESTED",
      allowNull: false,
    },
    duration: {
      type: DataTypes.ENUM("1", "3", "12"),
      defaultValue: "1",
      allowNull: true,
    },
    status: {
      type: DataTypes.ENUM("P", "E", "A", "C"),
      defaultValue: "P",
    },
    action_type: {
      type: DataTypes.ENUM("UPGRADE", "DOWNGRADE", "CANCEL"),
      defaultValue: "UPGRADE",
      allowNull: false,
    },
    next_billing_date: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    description: {
      type: DataTypes.STRING(150),
      allowNull: true,
    },
    created_at: {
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
    sequelize,
    modelName: "RequestPlan",
    tableName: "request_plans",
    timestamps: false, // Since we are manually handling `created_at`
    paranoid: true, // Enables soft deletes (doesn't remove records, just sets deleted_at)
    underscored: true, // Uses snake_case column names
  }
);

RequestPlan.hasOne(Plan, {
  foreignKey: "uuid", // Same foreign key as in hasOne
  sourceKey: "plan_uuid", // Corresponds to sourceKey in User
  as: "plan", // Alias for the reverse association
});
export default RequestPlan;
