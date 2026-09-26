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
const AiKnowledgeChunkSchema = new mongoose_1.Schema({
    uuid: { type: String, required: true, unique: true },
    company_uuid: { type: String, required: true },
    knowledge_base_uuid: { type: String, required: true },
    chunk_index: { type: Number, required: true },
    content: { type: String, required: true },
    metadata: { type: mongoose_1.Schema.Types.Mixed, default: () => ({}) },
    token_count: { type: Number, default: null },
    embedding_status: {
        type: String,
        enum: ["pending", "indexed", "failed"],
        default: "pending",
    },
    vector_key: { type: String, default: null },
}, {
    collection: "ai_knowledge_chunks",
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
});
AiKnowledgeChunkSchema.index({ company_uuid: 1, knowledge_base_uuid: 1, chunk_index: 1 });
const AiKnowledgeChunk = mongoose_1.default.model("AiKnowledgeChunk", AiKnowledgeChunkSchema);
exports.default = AiKnowledgeChunk;
