import { Optional } from "sequelize";

export interface IPaymentWebhookAttributes {
    id?: number;
    provider: string;
    event_id: string;
    response?: string | null;
    created_at?: Date;
    updated_at?: Date;
}

export interface PaymentWebhookCreationAttributes
    extends Optional<IPaymentWebhookAttributes, "id" | "response" | "created_at" | "updated_at"> { }
