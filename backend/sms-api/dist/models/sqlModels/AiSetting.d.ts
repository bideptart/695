import { Model } from "sequelize";
import { AiSettingAttributes, IAiSetting } from "./request/IAiSetting";
declare class AISetting extends Model<IAiSetting, AiSettingAttributes> implements IAiSetting {
    id: number;
    uuid: string | null;
    company_uuid: string | null;
    agentId: string | null;
    created_by_uuid: string | null;
    name: string | null;
    type: 'AI_ASSISTANT' | 'AI_BOT';
    readonly created_at: Date;
    readonly updated_at: Date;
}
export default AISetting;
