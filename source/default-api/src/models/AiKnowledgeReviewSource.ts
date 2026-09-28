import mongoose, { Document, Schema } from "mongoose";
import { randomUUID } from "crypto";

export type AiKnowledgeReviewSourceStatus = "queued" | "processing" | "completed" | "failed";
export type AiKnowledgeReviewSourceType = "crawl_url" | "url" | "text" | "pdf";

export interface IAiKnowledgeReviewSource extends Document {
    uuid: string;
    company_uuid: string;
    source_hash: string;
    source_type: AiKnowledgeReviewSourceType;
    source_value: string;
    status: AiKnowledgeReviewSourceStatus;
    documents: any[];
    faqs: any[];
    error?: string | null;
    created_at?: Date;
    updated_at?: Date;
}

const AiKnowledgeReviewSourceSchema = new Schema<IAiKnowledgeReviewSource>(
    {
        uuid: { type: String, required: true, unique: true, default: () => randomUUID() },
        company_uuid: { type: String, required: true },
        source_hash: { type: String, required: true },
        source_type: {
            type: String,
            enum: ["crawl_url", "url", "text", "pdf"],
            required: true,
        },
        source_value: { type: String, required: true },
        status: {
            type: String,
            enum: ["queued", "processing", "completed", "failed"],
            default: "queued",
        },
        documents: { type: [Schema.Types.Mixed] as any, default: [] },
        faqs: { type: [Schema.Types.Mixed] as any, default: [] },
        error: { type: String, default: null },
    },
    {
        collection: "ai_knowledge_review_sources",
        timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    },
);

AiKnowledgeReviewSourceSchema.index({ company_uuid: 1, source_hash: 1 }, { unique: true });
AiKnowledgeReviewSourceSchema.index({ company_uuid: 1, status: 1 });

const AiKnowledgeReviewSource = mongoose.model<IAiKnowledgeReviewSource>(
    "AiKnowledgeReviewSource",
    AiKnowledgeReviewSourceSchema,
);

export default AiKnowledgeReviewSource;
