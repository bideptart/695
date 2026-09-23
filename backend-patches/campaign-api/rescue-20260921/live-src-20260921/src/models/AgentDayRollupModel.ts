{
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentDayRollupSchema = exports.ROLLUP_MARKER = void 0;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
exports.ROLLUP_MARKER = "*";
exports.AgentDayRollupSchema = new mongoose_1.Schema({
    company_uuid: { type: String, required: true },
    timezone: { type: String, required: true },
    date: { type: String, required: true },
    user_uuid: { type: String, required: true },
    name: { type: String, default: "" },
    extension: { type: String, default: "" },
    day_end: { type: Date, required: true },
    summary: { type: mongoose_1.Schema.Types.Mixed, default: null },
    breaks: { type: [mongoose_1.Schema.Types.Mixed], default: [] },
    preview: { type: [mongoose_1.Schema.Types.Mixed], default: [] },
    computed_at: { type: Date, default: Date.now },
}, { collection: "agent_day_rollups", versionKey: false, minimize: false });
exports.AgentDayRollupSchema.index({ company_uuid: 1, timezone: 1, date: 1, user_uuid: 1 }, { unique: true });
/* Same 90-day life as the duty history it was made from (a little longer, so
   a rollup never outlives its rows by being deleted first). */
exports.AgentDayRollupSchema.index({ day_end: 1 }, { expireAfterSeconds: 92 * 24 * 3600 });
//# sourceMappingURL=AgentDayRollupModel.js.map

//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/AgentDayRollupModel.ts?
}