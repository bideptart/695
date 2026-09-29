{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.AgentStatusHistorySchema = void 0;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
exports.AgentStatusHistorySchema = new mongoose_1.Schema({
    agent: { type: String, index: true },
    extension: { type: String, default: "" },
    domain: { type: String, default: "" },
    queue_uuid: { type: String, default: "" },
    user_uuid: { type: String, index: true },
    previous_status: { type: String, default: "" },
    status: { type: String, default: "" },
    state: { type: String, default: "" },
    reason: { type: String, default: "" },
    reason_id: { type: String, default: "" },
    source: { type: String, default: "system" },
    by_user_uuid: { type: String, default: "", required: [function () { return String(this.source ?? "") === "supervisor"; }, "by_user_uuid is required when source is supervisor"] },
    at: { type: Date, index: true },
    at_epoch: { type: Number, default: 0 },
    ended_at: { type: Date, default: null },
}, { collection: "agent_status_history", strict: false, versionKey: false });
exports.AgentStatusHistorySchema.index({ user_uuid: 1, at: 1 });
exports.AgentStatusHistorySchema.index({ agent: 1, at: 1 });
exports.AgentStatusHistorySchema.index({ domain: 1, at: 1 });
//# sourceMappingURL=AgentStatusHistoryModel.js.map

//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/AgentStatusHistoryModel.ts?
}