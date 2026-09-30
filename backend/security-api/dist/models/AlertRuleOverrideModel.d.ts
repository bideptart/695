import { Schema } from "mongoose";
declare const AlertRuleOverride: import("mongoose").Model<{
    [x: string]: NativeDate;
    uuid: string;
    rule_key: string;
    alert_threshold_value: number;
    alert_interval_minutes: number;
    action_threshold_value?: number;
    action_interval_minutes?: number;
    block_duration_minutes?: number;
    updated_by?: string;
}, {}, {}, {}, import("mongoose").Document<unknown, {}, {
    [x: string]: NativeDate;
    uuid: string;
    rule_key: string;
    alert_threshold_value: number;
    alert_interval_minutes: number;
    action_threshold_value?: number;
    action_interval_minutes?: number;
    block_duration_minutes?: number;
    updated_by?: string;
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
    rule_key: string;
    alert_threshold_value: number;
    alert_interval_minutes: number;
    action_threshold_value?: number;
    action_interval_minutes?: number;
    block_duration_minutes?: number;
    updated_by?: string;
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
    rule_key: string;
    alert_threshold_value: number;
    alert_interval_minutes: number;
    action_threshold_value?: number;
    action_interval_minutes?: number;
    block_duration_minutes?: number;
    updated_by?: string;
}, import("mongoose").Document<unknown, {}, import("mongoose").FlatRecord<{
    [x: string]: NativeDate;
    uuid: string;
    rule_key: string;
    alert_threshold_value: number;
    alert_interval_minutes: number;
    action_threshold_value?: number;
    action_interval_minutes?: number;
    block_duration_minutes?: number;
    updated_by?: string;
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
    rule_key: string;
    alert_threshold_value: number;
    alert_interval_minutes: number;
    action_threshold_value?: number;
    action_interval_minutes?: number;
    block_duration_minutes?: number;
    updated_by?: string;
}> & {
    _id: import("mongoose").Types.ObjectId;
}>>;
export default AlertRuleOverride;
