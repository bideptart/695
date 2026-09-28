import { Optional } from "sequelize";

export interface IPaymentMethod {
  id: number;
  uuid: string;
  user_uuid: string;
  stripe_payment_method_id: string;
  type: string;
  last4: string;
  card_brand: string;
  expiry_month: string;
  expiry_year: string;
  is_default: boolean;
  created_at: Date;
  updated_at: Date;
}

// Define the optional attributes for creating records
export interface IPaymentMethodCreationAttributes
  extends Optional<
    IPaymentMethod,
    "id" | "uuid" | "is_default" | "created_at" | "updated_at"
  > {}
