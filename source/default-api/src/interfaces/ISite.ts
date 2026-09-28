import { Optional } from "sequelize";

export interface ISite {
    id: number;
    uuid: string;
    company_uuid: string;
    name: string;
    address: string | null;
    city: string | null;
    state: string | null;
    country: string | null;
    postal_code: string | null;
    caller_id_type: string | null;
    caller_id_name: string | null;
    timezone: string | null;
    // time_format: string | null;
    // language: string | null;
    // greeting_language: string | null;
    // regional_format: string | null;
    // business_hour_type: string | null;
    // business_hour_value: string | null;
    is_default: boolean;
    created_at: Date;
    updated_at: Date;
    deleted_at: Date | null;
}

// Define the optional attributes for creating records
export interface ISiteCreationAttributes extends Optional<ISite, "id" | "uuid" | "company_uuid" | "created_at" | "updated_at" | "deleted_at" | "caller_id_name" | "is_default" | "timezone"> { }
// "timezone" | "time_format" | "language" | "greeting_language" | "regional_format" | "business_hour_value" 
