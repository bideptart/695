import { Model, Sequelize } from "sequelize";
export declare class AiAgentIntegration extends Model {
    id: number;
    uuid: string;
    company_uuid: string;
    agent_uuid: string;
    domain: string;
    type: string;
    status: "active" | "inactive";
    readonly created_at: Date;
    readonly updated_at: Date;
    readonly deleted_at: Date | null;
}
export declare const initAiAgentIntegrationModel: (sequelizeInstance: Sequelize) => typeof AiAgentIntegration;
export default AiAgentIntegration;
