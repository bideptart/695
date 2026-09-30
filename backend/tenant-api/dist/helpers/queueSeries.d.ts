export const __esModule: boolean;
export namespace DEFAULT_TARGET {
    let percent: number;
    let seconds: number;
    let short_abandon_seconds: number;
}
export const CALLBACK_RETURN_MARK: "COALESCE(JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(call_flow), call_flow, NULL), '$.callback.return')), '') = 'true'";
export namespace MAX_DAYS {
    let hour: number;
    let day: number;
}
export namespace BUCKET_FORMAT {
    export namespace hour_1 {
        let sql: string;
        let moment: string;
    }
    export { hour_1 as hour };
    export namespace day_1 {
        let sql_1: string;
        export { sql_1 as sql };
        let moment_1: string;
        export { moment_1 as moment };
    }
    export { day_1 as day };
}
export const FLOW_OUT_MARK: "COALESCE(JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(call_flow), call_flow, NULL), '$.flow_out')), '') = 'true'";
/** Bad input, reported as 422 by the caller. */
export class QueueSeriesInputError extends Error {
    constructor(...args: any[]);
    status: number;
}
/** Only what a Mongo id or uuid can contain; anything else cannot reach the SQL. */
export function sanitiseQueueUuid(value: any): string;
/**
 * One target per selected queue, from the three maps the gateway sends
 * (seconds and floor exactly as the existing queue report receives them,
 * percent alongside). A queue absent from a map keeps the platform default
 * for that figure. Bounds mirror the sender and the editor.
 */
export function targetsFor(queueUuids: any, request: any): {};
/** CASE queue_uuid WHEN '...' THEN n ... ELSE fallback END, on sanitised ids only. */
export function caseFor(targets: any, field: any, fallback: any): string;
/**
 * The query. One row per queue per bucket. The inner query folds the call
 * log's rows into one row per call first, so a call that left two rows (a
 * transfer, a second leg) is counted once and its wait summed once.
 */
export function buildSql(granularity: any, targets: any): string;
/**
 * Every calendar bucket between the two dates, in the zone, in order. On the
 * night clocks go back one local hour happens twice; the database folds both
 * into one label, so the list does too (one two-hour bucket, not a doubled
 * one). On the night clocks go forward the skipped hour is simply absent.
 */
export function bucketKeys(from: any, to: any, timezone: any, granularity: any): any[];
/** Validates the request and returns everything the repository needs to run it. */
export function planQueueSeries(request: any): {
    granularity: string;
    timezone: string;
    from: string;
    to: string;
    queueUuids: any[];
    targets: {};
    buckets: any[];
    sql: string;
    replacements: {
        tz: string;
        uuids: any[];
        from: any;
        to: any;
    };
};
export function emptyCounts(): {
    offered: number;
    answered: number;
    answered_measured: number;
    answered_unmeasured: number;
    answered_within_target: number;
    answered_wait_total: number;
    abandoned: number;
    short_abandons: number;
    voicemail: number;
    flow_outs: number;
};
export function addCounts(into: any, add: any): any;
/**
 * Percentages and the mean, from one set of counts. Nulls, not zeros, when
 * there is nothing to judge: an hour with no calls has no service level, and
 * printing 0% for it would read as an hour of total failure.
 */
export function measure(counts: any): {
    service_level_percent: number;
    sla_within_20_sec_percent: number;
    abandon_percent: number;
    asa_seconds: number;
    waiting: number;
};
/** Rows from the query, in; the full response shape, out. Pure. */
export function assembleQueueSeries(rows: any, plan: any): {
    granularity: any;
    timezone: any;
    from: any;
    to: any;
    buckets: any;
    queues: any;
    totals: {
        totals: {
            offered: number;
            answered: number;
            answered_measured: number;
            answered_unmeasured: number;
            answered_within_target: number;
            answered_wait_total: number;
            abandoned: number;
            short_abandons: number;
            voicemail: number;
            flow_outs: number;
        } & {
            service_level_percent: number;
            sla_within_20_sec_percent: number;
            abandon_percent: number;
            asa_seconds: number;
            waiting: number;
        };
        series: any;
    };
};
