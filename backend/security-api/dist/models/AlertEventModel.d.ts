import { Schema } from "mongoose";
declare const AlertEvent: import("mongoose").Model<{
    [x: string]: NativeDate;
    uuid: string;
    title: string;
    summary: string;
    payload: any;
    alert_group: string;
    status: "open" | "acknowledged" | "resolved" | "suppressed";
    alert_key: string;
    scope_value: string;
    scope_type: string;
    dedupe_key: string;
    user?: {
        uuid?: string;
        name?: string;
        email?: string;
        phone?: string;
    };
    company?: {
        uuid?: string;
        name?: string;
        db_name?: string;
    };
    severity?: any;
    company_uuid?: string;
    user_uuid?: string;
    scope_country?: string;
    metric_value?: number;
    metric_unit?: string;
    threshold_value?: number;
    window_label?: string;
    first_seen_at?: NativeDate;
    last_seen_at?: NativeDate;
    acknowledged_at?: NativeDate;
    resolved_at?: NativeDate;
    acknowledged_by?: string;
    resolved_by?: string;
}, {}, {}, {}, import("mongoose").Document<unknown, {}, {
    [x: string]: NativeDate;
    uuid: string;
    title: string;
    summary: string;
    payload: any;
    alert_group: string;
    status: "open" | "acknowledged" | "resolved" | "suppressed";
    alert_key: string;
    scope_value: string;
    scope_type: string;
    dedupe_key: string;
    user?: {
        uuid?: string;
        name?: string;
        email?: string;
        phone?: string;
    };
    company?: {
        uuid?: string;
        name?: string;
        db_name?: string;
    };
    severity?: any;
    company_uuid?: string;
    user_uuid?: string;
    scope_country?: string;
    metric_value?: number;
    metric_unit?: string;
    threshold_value?: number;
    window_label?: string;
    first_seen_at?: NativeDate;
    last_seen_at?: NativeDate;
    acknowledged_at?: NativeDate;
    resolved_at?: NativeDate;
    acknowledged_by?: string;
    resolved_by?: string;
}, {}, {
    collection: string;
    timestamps: {
        createdAt: string;
        updatedAt: string;
    };
    versionKey: false;
}> & {
    [x: string]: NativeDate;
    uuid: string;
    title: string;
    summary: string;
    payload: any;
    alert_group: string;
    status: "open" | "acknowledged" | "resolved" | "suppressed";
    alert_key: string;
    scope_value: string;
    scope_type: string;
    dedupe_key: string;
    user?: {
        uuid?: string;
        name?: string;
        email?: string;
        phone?: string;
    };
    company?: {
        uuid?: string;
        name?: string;
        db_name?: string;
    };
    severity?: any;
    company_uuid?: string;
    user_uuid?: string;
    scope_country?: string;
    metric_value?: number;
    metric_unit?: string;
    threshold_value?: number;
    window_label?: string;
    first_seen_at?: NativeDate;
    last_seen_at?: NativeDate;
    acknowledged_at?: NativeDate;
    resolved_at?: NativeDate;
    acknowledged_by?: string;
    resolved_by?: string;
} & {
    _id: import("mongoose").Types.ObjectId;
}, Schema<any, import("mongoose").Model<any, any, any, any, any, any>, {}, {}, {}, {}, {
    collection: string;
    timestamps: {
        createdAt: string;
        updatedAt: string;
    };
    versionKey: false;
}, {
    [x: string]: NativeDate;
    uuid: string;
    title: string;
    summary: string;
    payload: any;
    alert_group: string;
    status: "open" | "acknowledged" | "resolved" | "suppressed";
    alert_key: string;
    scope_value: string;
    scope_type: string;
    dedupe_key: string;
    user?: {
        uuid?: string;
        name?: string;
        email?: string;
        phone?: string;
    };
    company?: {
        uuid?: string;
        name?: string;
        db_name?: string;
    };
    severity?: any;
    company_uuid?: string;
    user_uuid?: string;
    scope_country?: string;
    metric_value?: number;
    metric_unit?: string;
    threshold_value?: number;
    window_label?: string;
    first_seen_at?: NativeDate;
    last_seen_at?: NativeDate;
    acknowledged_at?: NativeDate;
    resolved_at?: NativeDate;
    acknowledged_by?: string;
    resolved_by?: string;
}, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<{
    [x: string]: NativeDate;
    uuid: string;
    title: string;
    summary: string;
    payload: any;
    alert_group: string;
    status: "open" | "acknowledged" | "resolved" | "suppressed";
    alert_key: string;
    scope_value: string;
    scope_type: string;
    dedupe_key: string;
    user?: {
        uuid?: string;
        name?: string;
        email?: string;
        phone?: string;
    };
    company?: {
        uuid?: string;
        name?: string;
        db_name?: string;
    };
    severity?: any;
    company_uuid?: string;
    user_uuid?: string;
    scope_country?: string;
    metric_value?: number;
    metric_unit?: string;
    threshold_value?: number;
    window_label?: string;
    first_seen_at?: NativeDate;
    last_seen_at?: NativeDate;
    acknowledged_at?: NativeDate;
    resolved_at?: NativeDate;
    acknowledged_by?: string;
    resolved_by?: string;
}>, {}, import("mongoose").MergeType<import("mongoose").DefaultSchemaOptions, {
    collection: string;
    timestamps: {
        createdAt: string;
        updatedAt: string;
    };
    versionKey: false;
}>> & import("mongoose").FlatRecord<{
    [x: string]: NativeDate;
    uuid: string;
    title: string;
    summary: string;
    payload: any;
    alert_group: string;
    status: "open" | "acknowledged" | "resolved" | "suppressed";
    alert_key: string;
    scope_value: string;
    scope_type: string;
    dedupe_key: string;
    user?: {
        uuid?: string;
        name?: string;
        email?: string;
        phone?: string;
    };
    company?: {
        uuid?: string;
        name?: string;
        db_name?: string;
    };
    severity?: any;
    company_uuid?: string;
    user_uuid?: string;
    scope_country?: string;
    metric_value?: number;
    metric_unit?: string;
    threshold_value?: number;
    window_label?: string;
    first_seen_at?: NativeDate;
    last_seen_at?: NativeDate;
    acknowledged_at?: NativeDate;
    resolved_at?: NativeDate;
    acknowledged_by?: string;
    resolved_by?: string;
}> & {
    _id: import("mongoose").Types.ObjectId;
}>>;
export default AlertEvent;
