import mongoose, { Schema, Document } from "mongoose";

export interface ILiveKitAgentDailyAnalytics extends Document {
    company_uuid: string;
    agent_id: string;
    agent_name?: string;
    channel: "chat" | "call";
    date: string;
    total_sessions: number;
    resolved_sessions: number;
    handoff_sessions: number;
    scheduled_callback_sessions: number;
    total_duration_seconds: number;
    duration_count: number;
    sentiment_calls: number;
    sentiment_score_total: number;
    sentiment_score_totals: Record<string, number>;
    sentiment_counts: Record<string, number>;
    intent_counts: Record<string, number>;
    faq_usage_counts: Record<string, number>;
    language_counts: Record<string, number>;
    country_counts: Record<string, number>;
    csat_count: number;
    csat_score_total: number;
    confidence_count: number;
    confidence_score_total: number;
    response_time_total_ms: number;
    response_time_count: number;
    total_tokens: number;
    total_cost_usd: number;
    hour_counts: Record<string, number>;
    last_session_at?: Date | null;
}

const LiveKitAgentDailyAnalyticsSchema = new Schema<ILiveKitAgentDailyAnalytics>(
    {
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
            type: Schema.Types.Mixed,
            default: () => ({ positive: 0, neutral: 0, negative: 0 }),
        },
        sentiment_counts: {
            type: Schema.Types.Mixed,
            default: () => ({ positive: 0, neutral: 0, negative: 0 }),
        },
        intent_counts: { type: Schema.Types.Mixed, default: () => ({}) },
        faq_usage_counts: { type: Schema.Types.Mixed, default: () => ({}) },
        language_counts: { type: Schema.Types.Mixed, default: () => ({}) },
        country_counts: { type: Schema.Types.Mixed, default: () => ({}) },
        csat_count: { type: Number, default: 0 },
        csat_score_total: { type: Number, default: 0 },
        confidence_count: { type: Number, default: 0 },
        confidence_score_total: { type: Number, default: 0 },
        response_time_total_ms: { type: Number, default: 0 },
        response_time_count: { type: Number, default: 0 },
        total_tokens: { type: Number, default: 0 },
        total_cost_usd: { type: Number, default: 0 },
        hour_counts: { type: Schema.Types.Mixed, default: () => ({}) },
        last_session_at: { type: Date, default: null },
    },
    {
        collection: "livekit_agent_daily_analytics",
        timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    },
);

LiveKitAgentDailyAnalyticsSchema.index(
    { company_uuid: 1, agent_id: 1, channel: 1, date: 1 },
    { unique: true },
);
LiveKitAgentDailyAnalyticsSchema.index({ company_uuid: 1, channel: 1, date: 1 });

const LiveKitAgentDailyAnalytics = mongoose.model<ILiveKitAgentDailyAnalytics>(
    "LiveKitAgentDailyAnalytics",
    LiveKitAgentDailyAnalyticsSchema,
);

export default LiveKitAgentDailyAnalytics;
