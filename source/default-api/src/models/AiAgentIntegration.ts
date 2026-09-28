import mongoose, { Document, Schema } from "mongoose";

export interface IAiAgentIntegration extends Document {
    uuid: string;
    company_uuid: string;
    agent_uuid: string;
    domain: string;
    type: string;
    status: "active" | "inactive";
    created_at?: Date;
    updated_at?: Date;
}

const AiAgentIntegrationSchema = new Schema<IAiAgentIntegration>(
    {
        uuid: { type: String, required: true, unique: true },
        company_uuid: { type: String, required: true },
        agent_uuid: { type: String, required: true },
        domain: { type: String, required: true },
        type: { type: String, default: "custom" },
        status: { type: String, enum: ["active", "inactive"], default: "active" },
    },
    {
        collection: "ai_agent_integrations",
        timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    },
);

AiAgentIntegrationSchema.index(
    { company_uuid: 1, agent_uuid: 1, domain: 1 },
    { unique: true },
);

const AiAgentIntegration = mongoose.model<IAiAgentIntegration>(
    "AiAgentIntegration",
    AiAgentIntegrationSchema,
);

export default AiAgentIntegration;
