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
const AiAgentSchema = new mongoose_1.Schema({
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
    forward_call_actions: { type: mongoose_1.Schema.Types.Mixed, default: () => ({}) },
    widgetHeaderColor: { type: String, default: "" },
    widgetBubbleBackground: { type: String, default: "" },
    widgetBubbleTextColor: { type: String, default: "" },
    widgetIconColor: { type: String, default: "" },
    widgetSendButtonColor: { type: String, default: "" },
    widgetLoaderColor: { type: String, default: "" },
}, {
    collection: "ai_agents",
    strict: false,
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
});
AiAgentSchema.index({ company_uuid: 1, channel: 1, agent_uuid: 1 }, { unique: true });
AiAgentSchema.index({ company_uuid: 1, channel: 1, status: 1 });
AiAgentSchema.index({ widgetKey: 1, status: 1 });
const AiAgent = mongoose_1.default.model("AiAgent", AiAgentSchema);
exports.default = AiAgent;
