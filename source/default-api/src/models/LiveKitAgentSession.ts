import mongoose, { Schema, Document } from "mongoose";

export interface ILiveKitAgentSessionMessage {
    role: string;
    text: string;
    at: Date;
    sender_name?: string;
    item_id?: string;
    order_ns?: string;
}

export interface ILiveKitAgentSessionUsage {
    metric_type?: string;
    label?: string;
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    duration?: number;
    audio_duration?: number;
    at: Date;
}

export interface ILiveKitAgentSessionConfidence {
    confidence: number;
    vector_score?: number;
    source?: string;
    at: Date;
}

export interface ILiveKitAgentSessionFaqUsage {
    question: string;
    answer?: string;
    kb_uuid?: string;
    chunk_uuid?: string;
    source_url?: string;
    score?: number | null;
    at: Date;
}

export interface ILiveKitAgentSessionIntent {
    intent_label: string;
    intent_summary?: string;
}

export interface ILiveKitAgentSessionLanguage {
    name?: string;
    code?: string;
    confidence?: number;
    is_mixed?: boolean;
    languages?: Array<{
        name?: string;
        code?: string;
        message_count?: number;
    }>;
}

export interface ILiveKitAgentSessionCsat {
    score?: number | null;
    label?: string;
    reason?: string;
}

export interface ILiveKitAgentSession extends Document {
    session_id: string;
    call_uuid?: string;
    room: string;
    agent_id: string;
    agent_name?: string;
    company_uuid: string;
    channel: "chat" | "call";
    caller_id?: string;
    ip_address?: string;
    country_code?: string;
    country_name?: string;
    status: "active" | "ended";
    started_at: Date;
    ended_at?: Date | null;
    last_event_at: Date;
    messages: ILiveKitAgentSessionMessage[];
    usage: ILiveKitAgentSessionUsage[];
    confidence_scores: ILiveKitAgentSessionConfidence[];
    faq_usage?: ILiveKitAgentSessionFaqUsage[];
    sentiment_enabled?: boolean;
    sentiment?: string | null;
    sentiment_scores?: Record<string, number> | null;
    sentiment_provider?: string;
    sentiment_analyzed_at?: Date | null;
    sentiment_error?: string;
    summary?: string;
    language?: ILiveKitAgentSessionLanguage;
    csat?: ILiveKitAgentSessionCsat;
    intents?: ILiveKitAgentSessionIntent[];
    intent_provider?: string;
    intent_analyzed_at?: Date | null;
    intent_error?: string;
    insight_provider?: string;
    insight_analyzed_at?: Date | null;
    insight_error?: string;
    handoff?: Record<string, any> | null;
    scheduled_callback?: Record<string, any> | null;
    data_collection?: Record<string, any>;
    collected_data?: Record<string, any>;
    data_collection_status?: string;
    missing_data_fields?: string[];
    response_time_total_ms?: number;
    response_time_count?: number;
    average_response_time_ms?: number | null;
    cost_total_usd?: number;
    cost_unit_rate_usd?: number;
    cost_unit_type?: "response" | "minute";
    cost_units?: number;
    cost_free_units?: number;
    cost_paid_units?: number;
    charged_reply_ids?: string[];
    call_billing_status?: string;
    call_billed_at?: Date | null;
    call_billable_minutes?: number;
    call_billing_error?: string;
    analytics_aggregated_at?: Date | null;
}

const MessageSchema = new Schema<ILiveKitAgentSessionMessage>(
    {
        role: { type: String, required: true },
        text: { type: String, required: true },
        at: { type: Date, required: true },
        sender_name: { type: String, default: "" },
        item_id: { type: String, default: "" },
        order_ns: { type: String, default: "" },
    },
    { _id: false },
);

const UsageSchema = new Schema<ILiveKitAgentSessionUsage>(
    {
        metric_type: { type: String, default: "" },
        label: { type: String, default: "" },
        prompt_tokens: { type: Number, default: 0 },
        completion_tokens: { type: Number, default: 0 },
        total_tokens: { type: Number, default: 0 },
        duration: { type: Number, default: 0 },
        audio_duration: { type: Number, default: 0 },
        at: { type: Date, required: true },
    },
    { _id: false },
);

const ConfidenceSchema = new Schema<ILiveKitAgentSessionConfidence>(
    {
        confidence: { type: Number, required: true },
        vector_score: { type: Number, default: null },
        source: { type: String, default: "" },
        at: { type: Date, required: true },
    },
    { _id: false },
);

const FaqUsageSchema = new Schema<ILiveKitAgentSessionFaqUsage>(
    {
        question: { type: String, required: true },
        answer: { type: String, default: "" },
        kb_uuid: { type: String, default: "" },
        chunk_uuid: { type: String, default: "" },
        source_url: { type: String, default: "" },
        score: { type: Number, default: null },
        at: { type: Date, required: true },
    },
    { _id: false },
);

const IntentSchema = new Schema<ILiveKitAgentSessionIntent>(
    {
        intent_label: { type: String, required: true },
        intent_summary: { type: String, default: "" },
    },
    { _id: false },
);

const LiveKitAgentSessionSchema = new Schema<ILiveKitAgentSession>(
    {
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
        sentiment_scores: { type: Schema.Types.Mixed, default: null },
        sentiment_provider: { type: String, default: "" },
        sentiment_analyzed_at: { type: Date, default: null },
        sentiment_error: { type: String, default: "" },
        summary: { type: String, default: "" },
        language: { type: Schema.Types.Mixed, default: () => ({}) },
        csat: { type: Schema.Types.Mixed, default: () => ({}) },
        intents: { type: [IntentSchema], default: [] },
        intent_provider: { type: String, default: "" },
        intent_analyzed_at: { type: Date, default: null },
        intent_error: { type: String, default: "" },
        insight_provider: { type: String, default: "" },
        insight_analyzed_at: { type: Date, default: null },
        insight_error: { type: String, default: "" },
        handoff: { type: Schema.Types.Mixed, default: null },
        scheduled_callback: { type: Schema.Types.Mixed, default: null },
        data_collection: {
            type: Schema.Types.Mixed,
            default: () => ({ enabled: false, fields: [] }),
        },
        collected_data: { type: Schema.Types.Mixed, default: () => ({}) },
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
    },
    {
        collection: "livekit_agent_sessions",
        timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    },
);

LiveKitAgentSessionSchema.index({ company_uuid: 1, agent_id: 1, updated_at: -1 });
LiveKitAgentSessionSchema.index({ company_uuid: 1, call_uuid: 1 });

const LiveKitAgentSession = mongoose.model<ILiveKitAgentSession>(
    "LiveKitAgentSession",
    LiveKitAgentSessionSchema,
);

export default LiveKitAgentSession;
