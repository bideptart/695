import { Optional } from "sequelize";

export interface IBilling {
    id: number;
    uuid: string | null;
    bill_no: string | null;
    user_uuid: string | null;
    company_uuid: string | null;
    plan_uuid?: string;
    did_uuid: string | null;
    type: string | null;
    mode: string | null;
    desc: string | null;
    amount: number;
    total_amount: number;
    total_license: number;
    start_date: Date | null;
    renewal_date: Date | null;
    balance?: number;
    ip_address?: string;
    paid_date: Date | null;
    promo_applied: string | null;
    promo_discount?: number;
    refund_amount?: number;
    refund_date: Date | null;
    reason: string | null;
    last_four_digit: string | null;
    brand: string | null;
    charge_token: string | null;
    payment_method_id: string | null;
    response_text: string | null;
    card_id: string | null;
    status: string;
    purchase_detail: string | object | null;
    user_agent: string | null;
    tax_calculation_id?: string;
    tax_amount?: number;
    tax_percentage?: number;
    tax_country?: string;
    tax_state?: string;
    tax_postal_code?: string;
    tax_inclusive?: boolean;
    tax_detail?: object | null;
    created_at?: Date;
    updated_at?: Date;
}

// Define the optional attributes for creating records
export interface BillingCreationAttributes extends Optional<IBilling, "id" | "created_at" | "total_license" | "updated_at"> { }