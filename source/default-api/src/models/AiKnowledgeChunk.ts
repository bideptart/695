import mongoose, { Document, Schema } from "mongoose";

export type AiKnowledgeEmbeddingStatus = "pending" | "indexed" | "failed";

export interface IAiKnowledgeChunk extends Document {
    uuid: string;
    company_uuid: string;
    knowledge_base_uuid: string;
    chunk_index: number;
    content: string;
    metadata?: Record<string, unknown>;
    token_count?: number | null;
    embedding_status: AiKnowledgeEmbeddingStatus;
    vector_key?: string | null;
    created_at?: Date;
    updated_at?: Date;
}

const AiKnowledgeChunkSchema = new Schema<IAiKnowledgeChunk>(
    {
        uuid: { type: String, required: true, unique: true },
        company_uuid: { type: String, required: true },
        knowledge_base_uuid: { type: String, required: true },
        chunk_index: { type: Number, required: true },
        content: { type: String, required: true },
        metadata: { type: Schema.Types.Mixed, default: () => ({}) },
        token_count: { type: Number, default: null },
        embedding_status: {
            type: String,
            enum: ["pending", "indexed", "failed"],
            default: "pending",
        },
        vector_key: { type: String, default: null },
    },
    {
        collection: "ai_knowledge_chunks",
        timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    },
);

AiKnowledgeChunkSchema.index({ company_uuid: 1, knowledge_base_uuid: 1, chunk_index: 1 });

const AiKnowledgeChunk = mongoose.model<IAiKnowledgeChunk>(
    "AiKnowledgeChunk",
    AiKnowledgeChunkSchema,
);

export default AiKnowledgeChunk;
