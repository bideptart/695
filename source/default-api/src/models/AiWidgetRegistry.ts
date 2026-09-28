import mongoose, { Schema, Document } from "mongoose";

export interface IAiWidgetRegistry extends Document {
    widget_key: string;
    company_uuid: string;
    db_name: string;
    website_uuid?: string | null;
    agent_uuid: string;
    agent_record_uuid?: string | null;
    agent_type: string;
    status: "active" | "inactive";
}

const AiWidgetRegistrySchema = new Schema<IAiWidgetRegistry>(
    {
        widget_key: { type: String, required: true, unique: true },
        company_uuid: { type: String, required: true },
        db_name: { type: String, required: true },
        website_uuid: { type: String, default: null },
        agent_uuid: { type: String, required: true },
        agent_record_uuid: { type: String, default: null },
        agent_type: { type: String, required: true },
        status: {
            type: String,
            enum: ["active", "inactive"],
            default: "active",
        },
    },
    {
        collection: "ai_widget_registry",
        timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    },
);

AiWidgetRegistrySchema.index({ company_uuid: 1, agent_uuid: 1 });
AiWidgetRegistrySchema.index({ widget_key: 1, status: 1 });

const AiWidgetRegistry = mongoose.model<IAiWidgetRegistry>(
    "AiWidgetRegistry",
    AiWidgetRegistrySchema,
);

export default AiWidgetRegistry;
