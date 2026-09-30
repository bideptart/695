"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initScreenRecordingModel = exports.ScreenRecording = void 0;
const sequelize_1 = require("sequelize");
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
class ScreenRecording extends sequelize_1.Model {
}
exports.ScreenRecording = ScreenRecording;
const initScreenRecordingModel = (sequelizeInstance) => {
    ScreenRecording.init({
        id: { type: sequelize_1.DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
        call_uuid: { type: sequelize_1.DataTypes.STRING(80), allowNull: false },
        user_uuid: { type: sequelize_1.DataTypes.STRING(36), allowNull: true },
        extension: { type: sequelize_1.DataTypes.STRING(10), allowNull: false, defaultValue: "" },
        file_name: { type: sequelize_1.DataTypes.STRING(160), allowNull: false },
        mime: { type: sequelize_1.DataTypes.STRING(60), allowNull: false, defaultValue: "video/webm" },
        size_bytes: { type: sequelize_1.DataTypes.BIGINT.UNSIGNED, allowNull: false, defaultValue: 0 },
        duration_seconds: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
        started_at: { type: sequelize_1.DataTypes.DATE, allowNull: false },
        ended_at: { type: sequelize_1.DataTypes.DATE, allowNull: true },
        // Which rule asked for it: "queue" (source_id = queue id) or "coaching" (team uuid).
        source: { type: sequelize_1.DataTypes.STRING(20), allowNull: false, defaultValue: "queue" },
        source_id: { type: sequelize_1.DataTypes.STRING(40), allowNull: true },
    }, {
        sequelize: sequelizeInstance,
        tableName: "screen_recordings",
        timestamps: true,
        createdAt: "created_at",
        updatedAt: "updated_at",
        indexes: [{ fields: ["call_uuid"] }, { fields: ["extension", "started_at"] }],
    });
    return ScreenRecording;
};
exports.initScreenRecordingModel = initScreenRecordingModel;
//# sourceMappingURL=ScreenRecordingModel.js.map