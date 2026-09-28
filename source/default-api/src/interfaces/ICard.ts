import { Optional } from "sequelize";

export interface ICard {
    id?: number;
    uuid?: string | null;
    user_uuid?: string | null;
    company_uuid: string | null;
    card_id: string | null;
    payment_method_id?: string;
    amount?: number | null;
    last4: string | null;
    exp_month: string | null;
    exp_year: string | null;
    brand: string | null;
    is_primary: number;
    last_used: Date | null;
    created_at: Date;
    updated_at: Date;
}

// Define the optional attributes for creating records
export interface CardCreationAttributes extends Optional<ICard, "id" | "created_at" | "updated_at"> { }