import { Document, Types } from "mongoose";
export interface ICountry {
    country_name: string;
    country_prefix: string;
    country_code_iso2: string;
    country_code_iso3: string;
}
export interface ICompany extends Document {
    name: string;
    db_name: string;
    plan_uuid: Types.ObjectId;
    plan_duration: number;
    plan_start_date: Date | null;
    plan_expiration_date: Date | null;
    is_trial: boolean;
    plan_status: "ACTIVE" | "EXPIRED" | "INACTIVE";
    amount: number;
    licenses: number;
    business_info: Record<string, any>;
    call_duration: number;
    call_duration_used: number;
    toll_free_duration: number;
    toll_free_duration_used: number;
    sms: number;
    sms_used: number;
    allow_country: ICountry[];
    plan_features: Record<string, any> | null;
    stripe_token: string | null;
    email_verified: boolean;
    payment_verified: boolean;
    free_did: boolean;
    purchase_plan_detail: Record<string, any> | null;
    deleted_at: Date | null;
    created_at: Date;
    updated_at: Date;
}
