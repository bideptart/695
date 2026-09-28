import { FilterDate } from "./Common";

export interface ISmsRequest {
    from: string;
    to: string;
    text: string;
    direction: string;
    to_tenant_uuid?: string;
    to_user_uuid?: string;
    sms_rate?: number;
    sms_used?: number;
    is_message_free?: boolean;
    sms_free?: number;
    sms?: number;
    user_details?: object
    destination_country?: string
    available_balance?: number;
    isMMS?: boolean;
    mediaUrl?: string;
    filename?: string;
    to_contact_id?: string;
    to_contact_name?: string;
}

export interface ISmsOmniRequest {
    from: string;
    to: string;
    type: "whatsapp" | "facebook" | "instagram" | "telegram";
    text?: string;
    to_user_uuid?: string;
    aiSessionId?: string;
    to_tenant_uuid?: string;
    components?: string[];
    template_name?: string;
    phone_number_id?: string;
    number_app_id: string;
    token: string;
    tenant_uuid: string;
    user_uuid: string;
}

export interface ISmsNotificationRequest {
    to: string;
    body: string;
}

export interface ISmsListRequest {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: FilterDate;
    from: string;
    to: string;
    direction?: string;
    caller_id?: string;
    chat_id?: string; // in sms repo
}

export interface IDeleteSmsRequest {
    chat_ids: string[];
}

export interface IOverviewStatsRequest {
    filter_date: FilterDate;
}