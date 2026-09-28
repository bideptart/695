import { Optional } from "sequelize";

export interface IOmniChannel {
    id?: number;
    uuid: string | null;
    tenant_uuid: string;
    company_uuid: string | null;
    site_uuid: string | null;
    user_uuid: string | null;
    created_by: string;
    name: string | null;
    username: string | null;
    omni_number: string | null;
    type: string | null;
    number_app_id: string | null;
    token: string | null;
    channel: string | null;
    business_id: string | null;
    waba_id: string | null;
    phone_number_id: string | null;
    page_id: string | null;
    page_name: string | null;
    page_access_token: string | null;
    instagram_id: string | null;
    phone_number: string | null;
    display_phone_number: string | null;
    verified_name: string | null;
    access_token: string | null;
    system_user_token: string | null;
    waba_subscribed: boolean | null;
    phone_registered: boolean | null;
    phone_register_status: string;
    subscribed: boolean | null;
    permissions: Record<string, boolean> | null;
    status: number;
    error_code: string | null;
    error_message: string | null;
    channel_members: JSON | null;
    created_at?: Date;
    updated_at?: Date;
}

export interface OmniChannelAttributes extends Optional<
    IOmniChannel,
    | "id"
    | "uuid"
    | "page_name"
    | "phone_number"
    | "display_phone_number"
    | "verified_name"
    | "phone_register_status"
    | "subscribed"
    | "permissions"
    | "status"
    | "error_code"
    | "error_message"
    | "created_at"
    | "updated_at"
> { }
