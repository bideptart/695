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
    plan_status: "ACTIVE" | "EXPIRED" | "INACTIVE";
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
    sms: number;
    sms_used: number;
    allow_country: string | Object | null;
    purchase_plan_detail: JSON | null;
    plan_features: any;
    stripe_token: string | null;
    payment_status: number;
    db_status: number;
    sms_active: boolean;
    call_active: boolean;
    ai_active: boolean;
    billing_active: boolean;
    email_verified: boolean
    payment_verified: boolean
    free_did: boolean
    plan_features_temp: JSON | null;
    created_at: Date;
    updated_at: Date;
    deleted_at: Date | null;
}

// Define the optional attributes for creating records
export interface CompanyCreationAttributes extends Optional<ICompany, "id" | "uuid" | "plan_start_date" | "plan_expiration_date" | "plan_status" | "amount" | "address" | "city" | "state" | "country" | "postal_code" | "address_proofs" | "identity_proofs" | "call_duration" | "call_duration_used" | "toll_free_duration" | "toll_free_duration_used" | "sms" | "sms_used" | "allow_country" | "plan_features" | "stripe_token" | "payment_status" | 'db_status' | "sms_active" | "call_active" | "ai_active" | "billing_active" | "email_verified" | "payment_verified" | "free_did" | "created_at" | "updated_at" | "deleted_at"> { }
