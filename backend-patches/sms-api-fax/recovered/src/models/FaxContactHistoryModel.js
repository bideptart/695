{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.getFaxContactHistoryModel = getFaxContactHistoryModel;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
const metaDataSchema = new mongoose_1.Schema({
    lastMessage: { type: String },
    timestamp: { type: Date },
    direction: { type: String },
    pageCount: { type: Number },
    status: { type: String },
    messageType: { type: String },
});
const faxContactHistorySchema = new mongoose_1.Schema({
    company_uuid: { type: String, default: null },
    site_uuid: { type: String, default: null },
    toName: { type: String, default: null },
    fromName: { type: String, default: null },
    to: {
        type: String,
        required: [true, "Recipient number is required"],
        trim: true,
    },
    from: {
        type: String,
        required: [true, "Sender number is required"],
        trim: true,
    },
    faxMessageId: {
        type: String,
        required: [true, "Fax message ID is required"],
        trim: true,
        index: true,
    },
    users: { type: [String], default: [] },
    unreadCount: { type: Number, default: 0 },
    metaData: { type: metaDataSchema, required: true },
}, { timestamps: true });
faxContactHistorySchema.index({
    company_uuid: 1,
    users: 1,
    "metaData.timestamp": -1,
});
faxContactHistorySchema.index({ to: 1 });
faxContactHistorySchema.index({ from: 1 });
function getFaxContactHistoryModel(conn) {
    return (conn.models.FaxContactHistory ||
        conn.model("FaxContactHistory", faxContactHistorySchema, "fax_contact_histories"));
}


//# sourceURL=webpack://callmama-sms-api/./src/models/FaxContactHistoryModel.ts?
}