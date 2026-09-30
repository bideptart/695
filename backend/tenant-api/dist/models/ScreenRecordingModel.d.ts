import { Model, Sequelize } from "sequelize";
/**
 * A recording of what was on an agent's screen during one call.
 *
 * Made in the browser (getDisplayMedia + MediaRecorder) while the agent is on
 * a call that a queue or a coaching team says to capture, uploaded to the
 * same storage the audio recordings use, and linked here. A row per call per
 * agent, keyed by the SIP call id the browser knows (the one the switch put
 * in X-cid, which is also call_history.sipcall_id), with the extension and
 * the time window so a call row can still be matched when ids differ.
 *
 * Own table on purpose: call_history is CDR-written with no migration path.
 * Created on first use per tenant (sync()), like voicemail_actions.
 */
export declare class ScreenRecording extends Model {
    id: number;
    call_uuid: string;
    user_uuid: string | null;
    extension: string;
    file_name: string;
    mime: string;
    size_bytes: number;
    duration_seconds: number;
    started_at: Date;
    ended_at: Date | null;
    source: string;
    source_id: string | null;
    readonly created_at: Date;
    readonly updated_at: Date;
}
export declare const initScreenRecordingModel: (sequelizeInstance: Sequelize) => typeof ScreenRecording;
