import { Optional } from "sequelize";

export interface IQueue {
    id?: number;
    uuid?: string | null;
    user_uuid?: string | null;
    company_uuid: string | null;
    site_uuid: string | null;
    campaign_uuid: string | null;
    name: string | null;
    extension: string | null;
    manager: JSON | null;
    members: any[] | null;
    domain: string | null;
    type: 'CAMPAIGN' | 'QUEUE';
    script_type: 'text' | 'library';
    script_data: string | null;
    agentDisposition: JSON | null;
    settings: JSON | null;
    created_at: Date;
    updated_at: Date;
}

// Define the optional attributes for creating records
export interface QueueCreationAttributes extends Partial<IQueue> { }