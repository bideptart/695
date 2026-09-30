export interface ScreenRecordingInput {
    call_uuid: string;
    user_uuid?: string | null;
    extension?: string;
    file_name: string;
    mime?: string;
    size_bytes?: number;
    duration_seconds?: number;
    started_at: string | Date;
    ended_at?: string | Date | null;
    source?: string;
    source_id?: string | null;
}
/**
 * Screen recordings, per tenant. Table created on first use (CREATE TABLE IF
 * NOT EXISTS via sync()), once per tenant per process.
 */
export declare class ScreenRecordingRepository {
    private static ensured;
    private static model;
    static save(tenantDbName: string, actorUuid: string, input: ScreenRecordingInput): Promise<import("../models/ScreenRecordingModel").ScreenRecording>;
    /** Screen recordings for a page of call rows, keyed by call id. A row's
     *  `sipcall_id` is what the browser stored; an `xml_cdr_uuid` is accepted
     *  as a second key so either id on a row finds it. */
    static map(tenantDbName: string, callUuids: string[]): Promise<Record<string, any[]>>;
    /** The recordings an extension made in a time window - the fallback when
     *  a call row carries a different id from the one the browser had. */
    static byExtensionWindow(tenantDbName: string, extension: string, from: Date, to: Date): Promise<import("../models/ScreenRecordingModel").ScreenRecording[]>;
}
