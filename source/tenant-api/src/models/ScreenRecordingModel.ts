import { Model, DataTypes, Sequelize } from "sequelize";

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
export class ScreenRecording extends Model {
    public id!: number;
    public call_uuid!: string;
    public user_uuid!: string | null;
    public extension!: string;
    public file_name!: string;
    public mime!: string;
    public size_bytes!: number;
    public duration_seconds!: number;
    public started_at!: Date;
    public ended_at!: Date | null;
    public source!: string;
    public source_id!: string | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

export const initScreenRecordingModel = (sequelizeInstance: Sequelize) => {
    ScreenRecording.init(
        {
            id: { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
            call_uuid: { type: DataTypes.STRING(80), allowNull: false },
            user_uuid: { type: DataTypes.STRING(36), allowNull: true },
            extension: { type: DataTypes.STRING(10), allowNull: false, defaultValue: "" },
            file_name: { type: DataTypes.STRING(160), allowNull: false },
            mime: { type: DataTypes.STRING(60), allowNull: false, defaultValue: "video/webm" },
            size_bytes: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, defaultValue: 0 },
            duration_seconds: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
            started_at: { type: DataTypes.DATE, allowNull: false },
            ended_at: { type: DataTypes.DATE, allowNull: true },
            // Which rule asked for it: "queue" (source_id = queue id) or "coaching" (team uuid).
            source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "queue" },
            source_id: { type: DataTypes.STRING(40), allowNull: true },
        },
        {
            sequelize: sequelizeInstance,
            tableName: "screen_recordings",
            timestamps: true,
            createdAt: "created_at",
            updatedAt: "updated_at",
            indexes: [{ fields: ["call_uuid"] }, { fields: ["extension", "started_at"] }],
        },
    );
    return ScreenRecording;
};
