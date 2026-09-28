import e from "express";

export interface FilterDate {
    /** IANA zone of the viewer; the from/to dates are that zone's calendar days */
    timezone?: string;
    from?: Date;
    to?: Date;
}

export type Filter = {
    key: string;
    value: string | number | boolean;
};

export interface RequestCallHistory {
    from?: string;
    to?: string;
    filter?: string;
    uuid: string;
    limit?: number;
    page?: number;
    search?: string | null;
    type?: string | null;
    order_by?: string;
    order_dir?: "ASC" | "DESC";
    log_key?: "";
}

export interface GraphCallHistory {
    startOfYear?: Date;
    endOfYear?: Date;
    company_uuid: string;
}

export interface InboundCallRequest {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: FilterDate;
    timezone: string;
}
export interface ICallVolumeRequest {
    timezone: string;
}

export interface IReportAgentRequest {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: FilterDate;
    timezone: string;
    extensions?: string[];
}

export interface ICallQueueListRequest {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: FilterDate;
    timezone: string;
    queue_uuids: Array<string>;
}

export interface ICallQueueRequest {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: FilterDate;
    timezone: string;
    queue_uuid: string;
}

export interface localCallListRequest {
    page?: number;
    limit?: number;
    sort?: {
        key?: string;
        desc?: boolean;
    };
    filter_date?: FilterDate;
}
export interface CallListRequest {
    from?: string;
    to?: string;
    search?: string | null;
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: Filter[];
    filter_date: FilterDate;
    type: string;
    permission?: string;
}
export interface CallAnalyticsRequest {
    type: "year" | "month" | "week" | "day" | "custom";
    year?: number;
    month?: number; // 1-12
    date?: string; // YYYY-MM-DD
    from?: string;
    to?: string;
}

export interface CallHistoryByIdRequest {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: Filter[];
    filter_date: FilterDate;
    type: string;
    request_type?: string;
}

export interface CallListResponse {
    success: boolean;
    message: string;
    totalItems?: number;
    currentPage?: number;
    totalPages?: number;
    limit?: number;
    rows?: {
        call_stats: any;
        data: any;
    };
}

export interface CallHistoryByIdResponse {
    success: boolean;
    message: string;
    totalItems?: number;
    currentPage?: number;
    totalPages?: number;
    limit?: number;
    rows?: [];
}

export interface ISendVoicemailRequest {
    users: Array<ISendVoicemailUserData>;
    data: ISendVoicemailRequestedData;
}
export interface ISendEmailWebhookRequest {
    type: 'IVR' | 'DEPARTMENT' | 'EXTENSION';
    callId: string;
    companyId: string;
    value: string;
    dbName: string;
}

export interface ISendVoicemailUserData {
    uuid: string | null;
    company_uuid: string | null;
    name: string | null;
    email: string | null;
    phone: string | null;
    extension: string | null;
    domain: string | null;
    db_name: string | null;
    /* default-api's UserController.getSendVoicemailData copies the person's
       `notification_settings` column onto this field. */
    settings: any | null;
    /* The column itself, for a caller that sends it under its own name. */
    notification_settings?: any | null;
    status: string | null;
    sip_status: 'ONLINE' | 'HOLIDAY' | 'AWAY' | 'BUSY' | 'DND';
    holiday_start_date: string | null;
    holiday_end_date: string | null;
}

export interface ISendVoicemailRequestedData {
    extension: number;
    domain: string;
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
