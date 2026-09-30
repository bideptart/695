"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importStar(require("mongoose"));
const MessageSchema = new mongoose_1.Schema({
    role: { type: String, required: true },
    text: { type: String, required: true },
    at: { type: Date, required: true },
    sender_name: { type: String, default: "" },
    item_id: { type: String, default: "" },
    order_ns: { type: String, default: "" },
}, { _id: false });
const UsageSchema = new mongoose_1.Schema({
    metric_type: { type: String, default: "" },
    label: { type: String, default: "" },
    prompt_tokens: { type: Number, default: 0 },
    completion_tokens: { type: Number, default: 0 },
    total_tokens: { type: Number, default: 0 },
    duration: { type: Number, default: 0 },
    audio_duration: { type: Number, default: 0 },
    at: { type: Date, required: true },
}, { _id: false });
const ConfidenceSchema = new mongoose_1.Schema({
    confidence: { type: Number, required: true },
    vector_score: { type: Number, default: null },
    source: { type: String, default: "" },
    at: { type: Date, required: true },
}, { _id: false });
const FaqUsageSchema = new mongoose_1.Schema({
    question: { type: String, required: true },
    answer: { type: String, default: "" },
    kb_uuid: { type: String, default: "" },
    chunk_uuid: { type: String, default: "" },
    source_url: { type: String, default: "" },
    score: { type: Number, default: null },
    at: { type: Date, required: true },
}, { _id: false });
const IntentSchema = new mongoose_1.Schema({
    intent_label: { type: String, required: true },
    intent_summary: { type: String, default: "" },
}, { _id: false });
const LiveKitAgentSessionSchema = new mongoose_1.Schema({
    session_id: { type: String, required: true, unique: true },
    call_uuid: { type: String, default: "" },
    room: { type: String, default: "" },
    agent_id: { type: String, required: true },
    agent_name: { type: String, default: "" },
    company_uuid: { type: String, required: true },
    channel: { type: String, enum: ["chat", "call"], required: true },
    caller_id: { type: String, default: "" },
    ip_address: { type: String, default: "" },
    country_code: { type: String, default: "" },
    country_name: { type: String, default: "" },
    status: { type: String, enum: ["active", "ended"], default: "active" },
    started_at: { type: Date, required: true },
    ended_at: { type: Date, default: null },
    last_event_at: { type: Date, required: true },
    messages: { type: [MessageSchema], default: [] },
    usage: { type: [UsageSchema], default: [] },
    confidence_scores: { type: [ConfidenceSchema], default: [] },
    faq_usage: { type: [FaqUsageSchema], default: [] },
    sentiment_enabled: { type: Boolean, default: true },
    sentiment: { type: String, default: null },
    sentiment_scores: { type: mongoose_1.Schema.Types.Mixed, default: null },
    sentiment_provider: { type: String, default: "" },
    sentiment_analyzed_at: { type: Date, default: null },
    sentiment_error: { type: String, default: "" },
    summary: { type: String, default: "" },
    language: { type: mongoose_1.Schema.Types.Mixed, default: () => ({}) },
    csat: { type: mongoose_1.Schema.Types.Mixed, default: () => ({}) },
    intents: { type: [IntentSchema], default: [] },
    intent_provider: { type: String, default: "" },
    intent_analyzed_at: { type: Date, default: null },
    intent_error: { type: String, default: "" },
    insight_provider: { type: String, default: "" },
    insight_analyzed_at: { type: Date, default: null },
    insight_error: { type: String, default: "" },
    handoff: { type: mongoose_1.Schema.Types.Mixed, default: null },
    scheduled_callback: { type: mongoose_1.Schema.Types.Mixed, default: null },
    data_collection: {
        type: mongoose_1.Schema.Types.Mixed,
        default: () => ({ enabled: false, fields: [] }),
    },
    collected_data: { type: mongoose_1.Schema.Types.Mixed, default: () => ({}) },
    data_collection_status: { type: String, default: "disabled" },
    missing_data_fields: { type: [String], default: [] },
    response_time_total_ms: { type: Number, default: 0 },
    response_time_count: { type: Number, default: 0 },
    average_response_time_ms: { type: Number, default: null },
    cost_total_usd: { type: Number, default: 0 },
    cost_unit_rate_usd: { type: Number, default: 0 },
    cost_unit_type: { type: String, enum: ["response", "minute"], default: "response" },
    cost_units: { type: Number, default: 0 },
    cost_free_units: { type: Number, default: 0 },
    cost_paid_units: { type: Number, default: 0 },
    charged_reply_ids: { type: [String], default: [] },
    call_billing_status: { type: String, default: "" },
    call_billed_at: { type: Date, default: null },
    call_billable_minutes: { type: Number, default: 0 },
    call_billing_error: { type: String, default: "" },
    analytics_aggregated_at: { type: Date, default: null },
}, {
    collection: "livekit_agent_sessions",
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
});
LiveKitAgentSessionSchema.index({ company_uuid: 1, agent_id: 1, updated_at: -1 });
LiveKitAgentSessionSchema.index({ company_uuid: 1, call_uuid: 1 });
const LiveKitAgentSession = mongoose_1.default.model("LiveKitAgentSession", LiveKitAgentSessionSchema);
exports.default = LiveKitAgentSession;
