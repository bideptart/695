import mongoose, { Document, Schema } from "mongoose";

export type AiKnowledgeSourceType = "text" | "url" | "pdf" | "website";
export type AiKnowledgeStatus = "processing" | "ready" | "failed";

export interface IAiKnowledgeBase extends Document {
    uuid: string;
    company_uuid: string;
    name: string;
    source_type: AiKnowledgeSourceType;
    source_url?: string | null;
    file_name?: string | null;
    raw_text?: string | null;
    metadata?: Record<string, unknown>;
    status: AiKnowledgeStatus;
    created_at?: Date;
    updated_at?: Date;
}

const AiKnowledgeBaseSchema = new Schema<IAiKnowledgeBase>(
    {
        uuid: { type: String, required: true, unique: true },
        company_uuid: { type: String, required: true },
        name: { type: String, required: true },
        source_type: {
            type: String,
            enum: ["text", "url", "pdf", "website"],
            required: true,
        },
        source_url: { type: String, default: null },
        file_name: { type: String, default: null },
        raw_text: { type: String, default: null },
        metadata: { type: Schema.Types.Mixed, default: () => ({}) },
        status: {
            type: String,
            enum: ["processing", "ready", "failed"],
            default: "ready",
        },
    },
    {
        collection: "ai_knowledge_bases",
        timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    },
);

AiKnowledgeBaseSchema.index({ company_uuid: 1, source_type: 1, created_at: -1 });

const AiKnowledgeBase = mongoose.model<IAiKnowledgeBase>(
    "AiKnowledgeBase",
    AiKnowledgeBaseSchema,
);

export default AiKnowledgeBase;
