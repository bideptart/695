import { Optional } from "sequelize";

export interface IAiSetting {
    id: number;
    uuid: string;
    company_uuid?: string;
    agentId?: string;
    created_by_uuid?: string;
    name?: string;
    type?: 'AI_ASSISTANT' | 'AI_BOT';
    created_at?: Date;
    updated_at?: Date;
}

export interface AiSettingAttributes extends Optional<IAiSetting, "id" | "created_at" | "updated_at"> { }