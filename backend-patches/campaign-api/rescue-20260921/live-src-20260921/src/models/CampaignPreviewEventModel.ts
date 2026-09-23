{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.CampaignPreviewEventSchema = exports.PREVIEW_EVENT_NAMES = void 0;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
exports.PREVIEW_EVENT_NAMES = ["preview_offered", "preview_skipped", "preview_dialled", "wrapup_ended"];
exports.CampaignPreviewEventSchema = new mongoose_1.Schema({
    company_uuid: { type: String, required: true },
    campaign_id: { type: String, required: true },
    user_uuid: { type: String, required: true },
    extension: { type: String, default: "" },
    domain: { type: String, default: "" },
    event: { type: String, required: true, enum: exports.PREVIEW_EVENT_NAMES },
    /* MCM_PREVIEW_REASON_V1: why a preview_skipped row exists - 'timeout'
       (the countdown ran out and the lead went back to the pool) or 'agent'
       (a person pressed Skip). Blank on every other event and on every row
       written before 15 Sep 2026, which readers must treat as unknown. */
    reason: { type: String, default: "", enum: ["", "timeout", "agent"] },
    seconds: { type: Number, default: 0 },
    contact_id: { type: String, default: "" },
    campaign_number_id: { type: String, default: "" },
    at: { type: Date, required: true },
}, { collection: "campaign_preview_events", versionKey: false });
exports.CampaignPreviewEventSchema.index({ company_uuid: 1, at: 1 });
exports.CampaignPreviewEventSchema.index({ campaign_id: 1, at: 1 });
exports.CampaignPreviewEventSchema.index({ user_uuid: 1, at: 1 });
/* Same 90-day life as the duty history it is read next to. */
exports.CampaignPreviewEventSchema.index({ at: 1 }, { expireAfterSeconds: 90 * 24 * 3600 });


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/CampaignPreviewEventModel.ts?
}