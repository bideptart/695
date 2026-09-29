{
Object.defineProperty(exports, "__esModule", { value: true });
exports.TimeOffRequestSchema = void 0;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
exports.TimeOffRequestSchema = new mongoose_1.Schema({
    company_uuid: { type: String, required: true, index: true },
    user_uuid: { type: String, required: true },
    code: { type: String, required: true },
    date_from: { type: String, required: true },
    date_to: { type: String, required: true },
    note: { type: String, default: "" },
    status: { type: String, enum: ["pending", "approved", "declined"], default: "pending" },
    decided_by: { type: String, default: "" },
    decided_at: { type: Date, default: null },
    decision_note: { type: String, default: "" },
}, { timestamps: { createdAt: "created_at", updatedAt: "updated_at" }, strict: false });
exports.TimeOffRequestSchema.index({ company_uuid: 1, status: 1, date_from: 1 });
exports.TimeOffRequestSchema.index({ company_uuid: 1, user_uuid: 1, created_at: -1 });


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/TimeOffRequestModel.ts?
}