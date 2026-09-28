import { Document, Types } from "mongoose";

export interface IDidNumber extends Document {
  user_uuid: string;
  company_uuid: string;
  site_uuid?: string | null;
  did_number: string | null;
  did_country?: string | null;
  did_country_prefix?: string | null;
  did_country_iso?: string | null;
  did_city?: string | null;
  did_city_prefix?: string | null;
  did_name?: string | null;
  duration_type?: any | null;
  buy_date?: Date | null;
  renewal_date?: Date | null;
  monthly_cost: number;
  purchased_by: string;
  setup_cost: number;
  type: "FREE" | "PAID";
  did_type: "N" | "L" | "T" | "M" | "S";
  status: "ACTIVE" | "PENDING" | "EXPIRED" | "INACTIVE" | "RELEASE";
  forward_call_actions?: any | null;
  features?: any | null;
  needs_registration?: boolean;
  did_order_id?: string | null;
  did_provider:"TELNYX" | "NUSO"| "DIDWW";
  response?: any | null;
  created_at: Date;
  updated_at: Date;
  deleted_at?: Date | null;
  is_added_or_uploaded: boolean
}