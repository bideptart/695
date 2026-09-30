export type StateBucket = 'on_duty' | 'on_break' | 'off_duty' | 'missed' | 'other';
export interface HistoryRow {
    agent?: string;
    user_uuid?: string;
    status: string;
    reason?: string;
    reason_id?: string;
    source?: string;
    at: number;
    ended_at?: number | null;
}
export interface StateInterval {
    bucket: StateBucket;
    status: string;
    reason: string;
    reason_id: string;
    source: string;
    start: number;
    end: number;
}
export interface CallRow {
    start: number;
    seconds: number;
    connected: boolean;
}
export interface PreviewEventRow {
    event: string;
    seconds: number;
    at: number;
}
export interface DayWindow {
    date: string;
    start: number;
    end: number;
}
export interface BreakSummary {
    reason: string;
    reason_id: string;
    count: number;
    seconds: number;
}
export interface DaySummary {
    signed_in_s: number;
    on_duty_s: number;
    on_call_s: number;
    wrapup_s: number;
    free_s: number;
    break_s: number;
    breaks: BreakSummary[];
    missed_s: number;
    other_s: number;
    off_duty_s: number;
    connected_calls: number;
    occupancy_pct: number | null;
    productive_pct: number | null;
    adherence: number | null;
    adherence_reason: string;
    conformance_pct?: number | null;
    scheduled_s?: number;
    in_adherence_s?: number;
    exceptions?: Array<{
        start: string;
        end: string;
        expected: string;
        actual: string;
        seconds: number;
    }>;
    first_start: number | null;
    last_end: number | null;
}
export interface BreakDetail {
    reason: string;
    reason_id: string;
    source: string;
    started: number;
    ended: number | null;
    seconds: number;
    allowance_minutes: number | null;
    over_by_s: number;
}
export declare const ADHERENCE_REASON = "needs schedules";
export declare const bucketOf: (status: string) => StateBucket;
export declare const chainIntervals: (rows: HistoryRow[], nowMs: number) => StateInterval[];
export declare const isValidTimeZone: (timeZone: string) => boolean;
export declare const tzOffsetMs: (ms: number, timeZone: string) => number;
export declare const zonedMidnightMs: (date: string, timeZone: string) => number;
export declare const dayWindows: (dateFrom: string, dateTo: string, timeZone: string) => DayWindow[];
export declare const intervalWindows: (day: DayWindow, minutes?: number) => DayWindow[];
export declare const pctOf: (part: number, whole: number) => number | null;
export declare const summariseWindow: (intervals: StateInterval[], window: DayWindow, calls?: CallRow[], events?: PreviewEventRow[]) => DaySummary;
export declare const breaksInWindow: (intervals: StateInterval[], window: DayWindow, allowances?: Record<string, number>, nowMs?: number) => BreakDetail[];
export declare const previewFigures: (events: PreviewEventRow[], calls: CallRow[], window: DayWindow) => {
    leads_previewed: number;
    skipped: number;
    dialled: number;
    preview_seconds: number;
    avg_preview_s: number;
    wrapup_seconds: number;
    connected_calls: number;
    talk_seconds: number;
    aht_incl_wrapup_s: number;
};
export declare const clockText: (seconds: number | null | undefined) => string;
export declare const pctText: (value: number | null | undefined) => string;
