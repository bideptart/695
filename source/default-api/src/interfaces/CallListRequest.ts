export interface FilterDate {
    from?: Date;
    to?: Date;
}

export interface CallListRequest {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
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
    filters: any[];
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
    /* {queue uuid: seconds} - each queue's own answering target, so the
       report can measure a service level against it instead of a fixed 20s. */
    service_levels?: Record<string, number>;
    /* {queue uuid: seconds} - hang-ups quicker than this are misdials, not abandons. */
    short_abandons?: Record<string, number>;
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
