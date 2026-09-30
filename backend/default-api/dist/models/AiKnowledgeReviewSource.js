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
const crypto_1 = require("crypto");
const AiKnowledgeReviewSourceSchema = new mongoose_1.Schema({
    uuid: { type: String, required: true, unique: true, default: () => (0, crypto_1.randomUUID)() },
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
    documents: { type: [mongoose_1.Schema.Types.Mixed], default: [] },
    faqs: { type: [mongoose_1.Schema.Types.Mixed], default: [] },
    error: { type: String, default: null },
}, {
    collection: "ai_knowledge_review_sources",
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
});
AiKnowledgeReviewSourceSchema.index({ company_uuid: 1, source_hash: 1 }, { unique: true });
AiKnowledgeReviewSourceSchema.index({ company_uuid: 1, status: 1 });
const AiKnowledgeReviewSource = mongoose_1.default.model("AiKnowledgeReviewSource", AiKnowledgeReviewSourceSchema);
exports.default = AiKnowledgeReviewSource;
