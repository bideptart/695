{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.getFaxLogHistoryModel = getFaxLogHistoryModel;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
const faxLogHistorySchema = new mongoose_1.Schema({
    faxMessageId: { type: String, default: null },
    faxId: { type: String, default: null },
    direction: { type: String, default: null },
    status: { type: String, default: null },
    company_uuid: { type: String, default: null },
    pageCount: { type: Number, default: null },
    callDurationSecs: { type: Number, default: null },
    partialContent: { type: Boolean, default: null },
    failureReason: { type: String, default: null },
    webhookId: { type: String, default: null },
}, { timestamps: true });
faxLogHistorySchema.index({ faxId: 1 });
faxLogHistorySchema.index({ company_uuid: 1, createdAt: -1 });
function getFaxLogHistoryModel(conn) {
    return (conn.models.FaxLogHistory ||
        conn.model("FaxLogHistory", faxLogHistorySchema, "fax_log_histories"));
}


//# sourceURL=webpack://callmama-sms-api/./src/models/FaxLogHistoryModel.ts?
}