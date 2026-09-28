import mongoose, { Document, Schema } from "mongoose";

export type AiAgentChannel = "chat" | "call";
export type AiAgentStatus = "active" | "inactive";

export interface IAiAgent extends Document {
    uuid: string;
    company_uuid: string;
    channel: AiAgentChannel;
    agent_uuid: string;
    integration_uuid?: string;
    widgetKey?: string;
    agentName?: string;
    agentType?: string;
    company?: string;
    role?: string;
    description?: string;
    status: AiAgentStatus;
    systemPrompt?: string;
    firstMessage?: string;
    additionalSystemPrompt?: string;
    language?: string;
    languageMode?: string;
    allowedLanguages?: string[];
    agentVoice?: string;
    agentVoiceGender?: string;
    useMessageExactly?: boolean;
    text_uuid?: string[];
    url_uuid?: string[];
    pdf_uuid?: string[];
    site_uuid?: string;
    did_uuid?: string[];
    forward_call_actions?: Record<string, unknown>;
    widgetHeaderColor?: string;
    widgetBubbleBackground?: string;
    widgetBubbleTextColor?: string;
    widgetIconColor?: string;
    widgetSendButtonColor?: string;
    widgetLoaderColor?: string;
    created_at?: Date;
    updated_at?: Date;
}

const AiAgentSchema = new Schema<IAiAgent>(
    {
        uuid: { type: String, required: true, unique: true },
        company_uuid: { type: String, required: true },
        channel: { type: String, enum: ["chat", "call"], required: true },
        agent_uuid: { type: String, required: true },
        integration_uuid: { type: String, default: "" },
        widgetKey: { type: String, default: "" },
        agentName: { type: String, default: "" },
        agentType: { type: String, default: "" },
        company: { type: String, default: "" },
        role: { type: String, default: "" },
        description: { type: String, default: "" },
        status: { type: String, enum: ["active", "inactive"], default: "active" },
        systemPrompt: { type: String, default: "" },
        firstMessage: { type: String, default: "" },
        additionalSystemPrompt: { type: String, default: "" },
        language: { type: String, default: "" },
        languageMode: { type: String, default: "fixed" },
        allowedLanguages: { type: [String], default: [] },
        agentVoice: { type: String, default: "" },
        agentVoiceGender: { type: String, default: "" },
        useMessageExactly: { type: Boolean, default: false },
        text_uuid: { type: [String], default: [] },
        url_uuid: { type: [String], default: [] },
        pdf_uuid: { type: [String], default: [] },
        site_uuid: { type: String, default: "" },
        did_uuid: { type: [String], default: [] },
        forward_call_actions: { type: Schema.Types.Mixed, default: () => ({}) },
        widgetHeaderColor: { type: String, default: "" },
        widgetBubbleBackground: { type: String, default: "" },
        widgetBubbleTextColor: { type: String, default: "" },
        widgetIconColor: { type: String, default: "" },
        widgetSendButtonColor: { type: String, default: "" },
        widgetLoaderColor: { type: String, default: "" },
    },
    {
        collection: "ai_agents",
        strict: false,
        timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    },
);

AiAgentSchema.index(
    { company_uuid: 1, channel: 1, agent_uuid: 1 },
    { unique: true },
);
AiAgentSchema.index({ company_uuid: 1, channel: 1, status: 1 });
AiAgentSchema.index({ widgetKey: 1, status: 1 });

const AiAgent = mongoose.model<IAiAgent>("AiAgent", AiAgentSchema);

export default AiAgent;
