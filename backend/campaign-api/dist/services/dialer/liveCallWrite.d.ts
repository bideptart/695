/**
 * Pure half of the live_calls writer: what one switch event does to the row.
 * No imports, so the suite runs it without the database or the path alias.
 * The status words are the ones the monitoring screens already accept
 * (answered, connecting, ringing, bridged, on_hold, waiting).
 */
export declare const LIVE_CALL_TTL_SECONDS: number;
export type LiveCallWrite = {
    op: "remove";
    callUuid: string;
} | {
    op: "upsert";
    callUuid: string;
    set: Record<string, any>;
    setOnInsert: Record<string, any>;
} | {
    op: "ignore";
    callUuid: string;
    reason: string;
};
/** The event type: the payload's own word first, then the subject's last part. */
export declare function eventTypeOf(subject: string, payload: any): string;
/** Pure: what one switch event does to the live_calls row. */
export declare function buildLiveCallWrite(subject: string, payload: any, now?: Date): LiveCallWrite;
