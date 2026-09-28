import { Optional } from "sequelize";

export interface ICompany {
    id: number;
    uuid: string;
    name: string;
    db_name: string;
    plan_uuid: string;
    plan_duration: number;
    plan_start_date: string | null;
    plan_expiration_date: string | null;
    plan_status: "ACTIVE" | "EXPIRED" | "INACTIVE" | "CANCEL";
    is_trial: "Y" | "N";
    amount: number | null;
    address: string | null;
    city: string | null;
    state: string | null;
    country: string | null;
    postal_code: string | null;
    address_proofs: string | null;
    identity_proofs: string | null;
    licenses: number;
    call_duration: number;
    call_duration_used: number;
    toll_free_duration: number;
    toll_free_duration_used: number;
    extra_storage_space: number;
    extra_storage_renew_at: string | null;
    used_storage: number;
    credits: number;
    ai_message_free_reply: number | null;
    ai_call_free_minutes: number | null;
    free_sms: number | null; // plan-sms-allowance
    free_mms: number | null;
    allow_country: string | Object | null;
    allow_sms_countries: string | Object | null;
    allow_fax_countries: string | Object | null;
    allow_did_countries: string | Object | null;
    purchase_plan_detail: JSON | null;
    plan_features: any;
    stripe_token: string | null;
    payment_status: number;
    db_status: number;
    email_verified: boolean
    payment_verified: boolean
    free_did: boolean
    plan_features_temp: JSON | null;
    created_at: Date;
    updated_at: Date;
    deleted_at: Date | null;
    website_uuid: string;
}

// Define the optional attributes for creating records
export interface CompanyCreationAttributes extends Optional<ICompany, "id" | "is_trial" | "uuid" | "plan_start_date" | "plan_expiration_date" | "plan_status" | "amount" | "address" | "city" | "state" | "country" | "postal_code" | "address_proofs" | "identity_proofs" | "call_duration" | "call_duration_used" | "toll_free_duration" | "toll_free_duration_used" | "extra_storage_space" | "extra_storage_renew_at" | "used_storage" | "credits" | "ai_message_free_reply" | "ai_call_free_minutes" | "allow_country" | "allow_sms_countries" | "allow_fax_countries" | "allow_did_countries" | "plan_features" | "stripe_token" | "payment_status" | 'db_status' | "email_verified" | "payment_verified" | "free_did" | "created_at" | "updated_at" | "deleted_at" | "website_uuid"> { }
