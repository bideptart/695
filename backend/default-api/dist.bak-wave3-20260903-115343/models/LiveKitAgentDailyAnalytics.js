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
const LiveKitAgentDailyAnalyticsSchema = new mongoose_1.Schema({
    company_uuid: { type: String, required: true },
    agent_id: { type: String, required: true },
    agent_name: { type: String, default: "" },
    channel: { type: String, enum: ["chat", "call"], required: true },
    date: { type: String, required: true },
    total_sessions: { type: Number, default: 0 },
    resolved_sessions: { type: Number, default: 0 },
    handoff_sessions: { type: Number, default: 0 },
    scheduled_callback_sessions: { type: Number, default: 0 },
    total_duration_seconds: { type: Number, default: 0 },
    duration_count: { type: Number, default: 0 },
    sentiment_calls: { type: Number, default: 0 },
    sentiment_score_total: { type: Number, default: 0 },
    sentiment_score_totals: {
        type: mongoose_1.Schema.Types.Mixed,
        default: () => ({ positive: 0, neutral: 0, negative: 0 }),
    },
    sentiment_counts: {
        type: mongoose_1.Schema.Types.Mixed,
        default: () => ({ positive: 0, neutral: 0, negative: 0 }),
    },
    intent_counts: { type: mongoose_1.Schema.Types.Mixed, default: () => ({}) },
    faq_usage_counts: { type: mongoose_1.Schema.Types.Mixed, default: () => ({}) },
    language_counts: { type: mongoose_1.Schema.Types.Mixed, default: () => ({}) },
    country_counts: { type: mongoose_1.Schema.Types.Mixed, default: () => ({}) },
    csat_count: { type: Number, default: 0 },
    csat_score_total: { type: Number, default: 0 },
    confidence_count: { type: Number, default: 0 },
    confidence_score_total: { type: Number, default: 0 },
    response_time_total_ms: { type: Number, default: 0 },
    response_time_count: { type: Number, default: 0 },
    total_tokens: { type: Number, default: 0 },
    total_cost_usd: { type: Number, default: 0 },
    hour_counts: { type: mongoose_1.Schema.Types.Mixed, default: () => ({}) },
    last_session_at: { type: Date, default: null },
}, {
    collection: "livekit_agent_daily_analytics",
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
});
LiveKitAgentDailyAnalyticsSchema.index({ company_uuid: 1, agent_id: 1, channel: 1, date: 1 }, { unique: true });
LiveKitAgentDailyAnalyticsSchema.index({ company_uuid: 1, channel: 1, date: 1 });
const LiveKitAgentDailyAnalytics = mongoose_1.default.model("LiveKitAgentDailyAnalytics", LiveKitAgentDailyAnalyticsSchema);
exports.default = LiveKitAgentDailyAnalytics;
