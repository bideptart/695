{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.getFaxHistoryModel = getFaxHistoryModel;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
const faxHistorySchema = new mongoose_1.Schema({
    faxMessageId: { type: String, default: null },
    faxId: { type: String, default: null },
    direction: { type: String, default: null },
    status: { type: String, default: null },
    eventType: { type: String, default: null },
    from: { type: String, default: null },
    to: { type: String, default: null },
    mediaUrl: { type: String, default: null },
    originalMediaUrl: { type: String, default: null },
    storedMediaUrl: { type: String, default: null },
    previewUrl: { type: String, default: null },
    fileName: { type: String, default: null },
    connectionId: { type: String, default: null },
    company_uuid: { type: String, default: null },
    user_uuid: { type: String, default: null },
    senderId: { type: String, default: null },
    receiver_uuid: { type: String, default: null },
    receiver_company_uuid: { type: String, default: null },
    pageCount: { type: Number, default: null },
    callDurationSecs: { type: Number, default: null },
    partialContent: { type: Boolean, default: null },
    failureReason: { type: String, default: null },
    provider: { type: String, default: "telnyx" },
    chargedSegments: { type: String, default: null },
    faxCost: { type: Number, default: null },
    fax_rate: { type: Number, default: null },
    fax_used: { type: Number, default: null },
    usage_charge_deducted: { type: Boolean, default: false },
    usage_deducted_amount: { type: Number, default: null },
    usage_credits_deducted: { type: Number, default: 0 },
    usage_wallet_deducted: { type: Number, default: 0 },
    usage_webhook_fulfilled: { type: Boolean, default: false },
    destinationName: { type: String, default: null },
    clientState: { type: String, default: null },
    webhookId: { type: String, default: null },
    rawPayload: { type: mongoose_1.Schema.Types.Mixed, default: null },
}, { timestamps: true });
faxHistorySchema.index({ faxId: 1 });
faxHistorySchema.index({ company_uuid: 1, createdAt: -1 });
faxHistorySchema.index({ from: 1 });
faxHistorySchema.index({ to: 1 });
function getFaxHistoryModel(conn) {
    return (conn.models.FaxHistory ||
        conn.model("FaxHistory", faxHistorySchema, "fax_histories"));
}


//# sourceURL=webpack://callmama-sms-api/./src/models/FaxHistoryModel.ts?
}