import { Model, Sequelize } from "sequelize";
export declare class AiKnowledgeBase extends Model {
    id: number;
    uuid: string;
    company_uuid: string;
    name: string;
    source_type: "text" | "url" | "pdf" | "website";
    source_url: string | null;
    file_name: string | null;
    raw_text: string | null;
    metadata: JSON | null;
    status: "processing" | "ready" | "failed";
    readonly created_at: Date;
    readonly updated_at: Date;
    readonly deleted_at: Date | null;
}
export declare const initAiKnowledgeBaseModel: (sequelizeInstance: Sequelize) => typeof AiKnowledgeBase;
export default AiKnowledgeBase;
