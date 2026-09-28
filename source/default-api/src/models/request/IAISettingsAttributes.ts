import {  Optional } from "sequelize";

export interface IAISettingsAttributes {
  id: number;
  company_uuid?: string | null;
  agentId?: string | null;
  created_by_uuid?: string | null;
  name?: string | null;
  type?: "AI_ASSISTANT" | "AI_BOT" | null;
  created_at?: Date;
}


export interface AISettingsCreationAttributes extends Optional<IAISettingsAttributes, "id"> {}
