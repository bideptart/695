export type ScheduleBlock = {
    start: string;
    end: string;
    code: string;
    label?: string;
};
export type StateInterval = {
    bucket: "on_duty" | "on_break" | "off_duty" | "on_call" | "wrapup";
    start: number;
    end: number;
    reason_id?: string;
};
/** "09:30" → minutes since midnight; null when malformed. "24:00" is allowed as an end. */
export declare const minutesOf: (hhmm: unknown) => number | null;
export declare const hhmmOf: (minutes: number) => string;
/** Sane, ordered, non-overlapping blocks; anything malformed is dropped. */
export declare const normaliseBlocks: (blocks: unknown) => ScheduleBlock[];
/** Which actual bucket a scheduled code expects. */
export declare const expectedBucket: (code: string, categories?: Record<string, string>) => "on_duty" | "on_break" | "off_duty";
export type AdherenceResult = {
    scheduled_s: number;
    in_adherence_s: number;
    adherence_pct: number | null;
    conformance_pct: number | null;
    scheduled_on_queue_s: number;
    worked_on_queue_s: number;
    exceptions: Array<{
        start: string;
        end: string;
        expected: string;
        actual: string;
        seconds: number;
    }>;
};
/** Minute-by-minute comparison of one day. `dayStartMs` is local midnight in
    the company zone; intervals are epoch ms. Minutes after `nowMs` are not
    judged (the day is still going). */
export declare const adherenceForDay: (blocks: ScheduleBlock[], intervals: StateInterval[], dayStartMs: number, nowMs: number, categories?: Record<string, string>) => AdherenceResult;
/** What the schedule says a person should be doing at `minutesNow` (company zone). */
export declare const scheduledNow: (blocks: ScheduleBlock[], minutesNow: number) => ScheduleBlock | null;
export type CoverageBucket = {
    start: string;
    scheduled: number;
    need: number;
    gap: number;
    calls: number;
};
/** 48 half-hour buckets: scheduled on-queue headcount vs need from call history.
    `callsByBucket` = average calls per bucket for that weekday, `handleSeconds`
    the average handle time, `occupancy` the target (0.85 by default). */
export declare const coverageForDay: (schedules: ScheduleBlock[][], callsByBucket: number[], handleSeconds: number, occupancy?: number) => CoverageBucket[];
/** A default work plan: the same day for every weekday. */
export declare const workPlanBlocks: (start?: string, end?: string, lunchAt?: string, lunchMinutes?: number) => ScheduleBlock[];
