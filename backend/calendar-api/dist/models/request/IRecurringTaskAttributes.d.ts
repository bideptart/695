import { Types } from "mongoose";
export declare enum TaskStatus {
    PENDING = "PENDING",
    IN_PROGRESS = "IN_PROGRESS",
    COMPLETED = "COMPLETED",
    CANCELLED = "CANCELLED"
}
export declare enum RecurrenceFrequency {
    DAILY = "DAILY",
    WEEKLY = "WEEKLY",
    MONTHLY = "MONTHLY",
    CUSTOM = "CUSTOM"
}
export declare enum ReminderMode {
    NOTIFICATION = "NOTIFICATION",
    EMAIL = "EMAIL",
    SMS = "SMS"
}
export interface IRecurringTask extends Document {
    company_uuid: Types.ObjectId;
    client_uuid: Types.ObjectId;
    name: string;
    details?: string;
    assignTo: Array<object>;
    schedule_type: "ONE_TIME" | "RECURRING";
    frequency: RecurrenceFrequency;
    filename: string;
    reminderStatus: "PENDING" | "SENT";
    status: "PENDING" | "COMPLETED" | "NEW" | "IN_PROGRESS";
    byweekday: [];
    start_at: Date;
    end_at?: Date | null;
    next_run_at?: Date | null;
    timezone: string;
    reminderMode: Array<string>;
    is_active: boolean;
    last_run_at?: Date | null;
    last_generated_task_uuid?: Types.ObjectId | null;
    created_by_uuid: Types.ObjectId;
    created_by_name: string;
    is_deleted: boolean;
    deleted_at?: Date | null;
    created_at: Date;
    updated_at: Date;
}
