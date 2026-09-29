{
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentScheduleSchema = void 0;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
exports.AgentScheduleSchema = new mongoose_1.Schema({
    company_uuid: { type: String, required: true, index: true },
    domain: { type: String, default: "" },
    user_uuid: { type: String, required: true },
    date: { type: String, required: true },
    timezone: { type: String, default: "UTC" },
    blocks: { type: [{ start: String, end: String, code: String, label: String }], default: [] },
    published: { type: Boolean, default: false },
    published_at: { type: Date, default: null },
    updated_by: { type: String, default: "" },
}, { timestamps: { createdAt: "created_at", updatedAt: "updated_at" }, strict: false });
exports.AgentScheduleSchema.index({ company_uuid: 1, user_uuid: 1, date: 1 }, { unique: true });
exports.AgentScheduleSchema.index({ company_uuid: 1, date: 1 });


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/AgentScheduleModel.ts?
}