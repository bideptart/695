import { Model, Sequelize } from "sequelize";
export declare class AiKnowledgeChunk extends Model {
    id: number;
    uuid: string;
    company_uuid: string;
    knowledge_base_uuid: string;
    chunk_index: number;
    content: string;
    metadata: JSON | null;
    token_count: number | null;
    embedding_status: "pending" | "indexed" | "failed";
    vector_key: string | null;
    readonly created_at: Date;
    readonly updated_at: Date;
    readonly deleted_at: Date | null;
}
export declare const initAiKnowledgeChunkModel: (sequelizeInstance: Sequelize) => typeof AiKnowledgeChunk;
export default AiKnowledgeChunk;
