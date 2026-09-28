import { Optional } from "sequelize";

export interface IAiAgentType {
    id?: number;
    uuid?: string | null;
    label?: string | null;
    value?: string | null;
    welcome_greeting?: string | null;
    systemPrompt?: string | null;
    voicePrompt?: string | null;
    chatPrompt?: string | null;
    active: boolean;
    created_at: Date;
    updated_at: Date;
}

export interface AiAgentTypeCreationAttributes
    extends Optional<IAiAgentType, "id" | "uuid" | "created_at" | "updated_at"> { }