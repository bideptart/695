import mongoose, { Document, Schema } from "mongoose";
import { randomUUID } from "crypto";

export type AiKnowledgeReviewJobStatus = "queued" | "processing" | "completed" | "failed";

export interface IAiKnowledgeReviewJob extends Document {
    uuid: string;
    company_uuid: string;
    website_uuid?: string | null;
    db_name?: string | null;
    user_uuid?: string | null;
    selection_hash: string;
    status: AiKnowledgeReviewJobStatus;
    sources: any[];
    error?: string | null;
    created_at?: Date;
    updated_at?: Date;
}

const AiKnowledgeReviewJobSchema = new Schema<IAiKnowledgeReviewJob>(
    {
        uuid: { type: String, required: true, unique: true, default: () => randomUUID() },
        company_uuid: { type: String, required: true },
        website_uuid: { type: String, default: null },
        db_name: { type: String, default: null },
        user_uuid: { type: String, default: null },
        selection_hash: { type: String, required: true },
        status: {
            type: String,
            enum: ["queued", "processing", "completed", "failed"],
            default: "queued",
        },
        sources: { type: [Schema.Types.Mixed] as any, default: [] },
        error: { type: String, default: null },
    },
    {
        collection: "ai_knowledge_review_jobs",
        timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    },
);

AiKnowledgeReviewJobSchema.index({ company_uuid: 1, selection_hash: 1 });
AiKnowledgeReviewJobSchema.index({ company_uuid: 1, status: 1 });

const AiKnowledgeReviewJob = mongoose.model<IAiKnowledgeReviewJob>(
    "AiKnowledgeReviewJob",
    AiKnowledgeReviewJobSchema,
);

export default AiKnowledgeReviewJob;
