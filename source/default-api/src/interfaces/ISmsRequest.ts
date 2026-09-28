import { FilterDate } from "./Common";

export interface ISmsRequest {
    from: string;
    to: string;
    text: string;
    direction: string;
    to_tenant_uuid?: string;
    to_user_uuid?: string;
    to_contact_id?: string;
    to_contact_name?: string;
    sms_rate?: number;
    isMMS?: boolean;
    api_key?: string;
    destination_country?: string | null;
}

export interface IFaxRequest {
    from: string;
    to: string;
    mediaUrl: string;
    pageCount: number;
    receiver_companyId?: string;
    receiver_uuid?: string;
    receiver_full_name?: string;
    receiver_profile?: string;
    user_details?: object;
    destination_country?: string;
    filename?: string;
    storeMedia?: boolean;
    storePreview?: boolean;
    previewFormat?: string;
    clientState?: string;
    quality?: string;
    fax_rate?: number;
    fax_cost?: number;
}

export interface ISmsOmniRequest {
    from: string;
    to: string;
    type: "whatsapp" | "facebook" | "instagram" | "telegram";
    text?: string;
    to_tenant_uuid?: string;
    to_user_uuid?: string;
    components?: string[];
    template_name?: string;
    phone_number_id?: string;
    number_app_id: string;
    token: string;
    tenant_uuid: string;
    user_uuid: string;
}

export interface INotificationPushUser {
    uuid: string;
    company_uuid: string;
    extension: number | string;
    caller_id: string | null;
    devices?: Array<{
        uuid: string;
        company_uuid: string;
        user_uuid: string;
        extension: number | string | null;
        device_id: string | null;
        device_token: string | null;
        device_type: string | null;
        device_token_voip: string | null;
        created_at: Date | string;
    }>;
}

export interface INotificationRequest {
    domain: string;
    extension: string;
    type: "Audio" | "Video";
    callerId: string;
    user?: INotificationPushUser | null | "";
}
export interface INormalPushNotificationRequest {
    domain: string;
    extension: string;
    source: string;
    title: string;
    body: string;
    type: string;
    chatId: string;
    user?: any;
}

export interface SmsListRequest {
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

export interface ISmsDeleteHistoryRequest {
    chat_ids: string[];
}

export interface ISendVoicemailData {
    extension: number;
    domain: string;
    dbName: string;
    type: string;
    value: string;
    from: string;
    name: string;
    didNumber: string;
    didName: string;
    time: string;
    duration: string;
    vmfile: string;
    accountcode: string;
    callID: string;
}
export interface IAddOmniChannelSettingData {
    channel_setting: string;
}
