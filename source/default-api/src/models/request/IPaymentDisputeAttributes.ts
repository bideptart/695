import { Optional } from "sequelize";

export interface IPaymentDisputeAttributes {
    id?: number;
    provider: string;
    dispute_id: string;
    company_uuid?: string | null;
    user_uuid?: string | null;
    billing_uuid?: string | null;
    payment_intent_id?: string | null;
    charge_id?: string | null;
    customer_id?: string | null;
    event_id: string;
    event_type: string;
    status: string;
    reason?: string | null;
    case_type?: string | null;
    amount?: number;
    currency?: string | null;
    due_by?: Date | null;
    closed_at?: Date | null;
    funds_withdrawn_at?: Date | null;
    funds_reinstated_at?: Date | null;
    raw_response?: string | null;
    created_at?: Date;
    updated_at?: Date;
}

export interface PaymentDisputeCreationAttributes
    extends Optional<
        IPaymentDisputeAttributes,
        | "id"
        | "company_uuid"
        | "user_uuid"
        | "billing_uuid"
        | "payment_intent_id"
        | "charge_id"
        | "customer_id"
        | "reason"
        | "case_type"
        | "amount"
        | "currency"
        | "due_by"
        | "closed_at"
        | "funds_withdrawn_at"
        | "funds_reinstated_at"
        | "raw_response"
        | "created_at"
        | "updated_at"
    > { }
