export declare class ReportScheduleError extends Error {
    status: number;
    constructor(message: string, status?: number);
}
export interface ReportScheduleRow {
    uuid: string;
    name: string;
    report_type: string;
    filters: any;
    frequency: "daily" | "weekly" | "monthly";
    send_hour: number;
    send_day: number | null;
    timezone: string;
    recipients: string[];
    format: string;
    enabled: number;
    next_run_at: Date | string | null;
    last_run_at: Date | string | null;
    last_status: string | null;
    last_error: string | null;
    webhook_url?: string | null;
    created_by_name: string | null;
    created_at: Date | string | null;
    updated_at: Date | string | null;
}
export interface ScheduleInput {
    uuid?: string;
    name: string;
    report_type: string;
    filters?: any;
    frequency: string;
    send_hour?: number;
    send_day?: number | null;
    timezone?: string;
    recipients: string[];
    format?: string;
    enabled?: boolean;
    next_run_at?: string | Date | null;
    webhook_url?: string | null;
}
export declare class ReportScheduleRepository {
    private static connect;
    private static clean;
    static list(tenantDbName: string): Promise<ReportScheduleRow[]>;
    static get(tenantDbName: string, uuid: string): Promise<ReportScheduleRow | null>;
    static create(tenantDbName: string, input: ScheduleInput, actor: {
        uuid?: string;
        name?: string;
    }): Promise<ReportScheduleRow>;
    static update(tenantDbName: string, uuid: string, input: ScheduleInput): Promise<ReportScheduleRow>;
    static setEnabled(tenantDbName: string, uuid: string, enabled: boolean, nextRunAt: string | Date | null): Promise<ReportScheduleRow>;
    static remove(tenantDbName: string, uuid: string): Promise<void>;
    static runNow(tenantDbName: string, uuid: string): Promise<ReportScheduleRow>;
}
