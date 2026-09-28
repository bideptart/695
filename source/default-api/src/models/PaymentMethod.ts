import { Sequelize, Model, DataTypes } from "sequelize";
import { sequelize } from "../config/database";
import {
  IPaymentMethodCreationAttributes,
  IPaymentMethod,
} from "../interfaces/IPaymentMethod";
import { v4 } from "uuid";

class PaymentMethod
  extends Model<IPaymentMethod, IPaymentMethodCreationAttributes>
  implements IPaymentMethod
{
  public id!: number;
  public uuid!: string;
  public user_uuid!: string;
  public stripe_payment_method_id!: string;
  public type!: string; //card
  public last4!: string;
  public card_brand!: string;
  public expiry_month!: string;
  public expiry_year!: string;
  public is_default!: boolean;
  public created_at!: Date;
  public updated_at!: Date;

  // You can add custom methods for your model here
}

// Initialize the model
PaymentMethod.init(
  {
    id: {
      type: DataTypes.INTEGER.UNSIGNED,
      autoIncrement: true,
      primaryKey: true,
    },
    uuid: { type: DataTypes.STRING(36), allowNull: false, defaultValue: v4 },
    user_uuid: {
      type: DataTypes.STRING(36),
      allowNull: false,
      references: {
        model: "users", // Assuming a 'users' table exists
        key: "uuid",
      },
    },
    stripe_payment_method_id: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    type: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    last4: {
      type: DataTypes.STRING(4),
      allowNull: false,
    },
    card_brand: {
      type: DataTypes.STRING(50),
      allowNull: false,
    },
    expiry_month: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    expiry_year: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    is_default: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
      allowNull: false,
    },
    created_at: "",
    updated_at: "",
  },
  {
    sequelize, // Pass the Sequelize instance
    tableName: "payment_methods",
    modelName: "PaymentMethod",
    timestamps: true,
    paranoid: false, // This option enables soft deletion, adding the `deleted_at` field
    underscored: true,
  }
);

export default PaymentMethod;
