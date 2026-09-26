import AiAgent from "../models/AiReceptionistModel";
import { AiAgentDeleteRequest, AiAgentAnalyticsRequest, AiAgentListRequest, AiAgentRequest, AiAgentStatusRequest, AiChatAgentRequest, UpdateAiAgentRequest, UpdateAiChatAgentRequest, UpdateDIDToAiAgentRequest } from "../interfaces/requests/AiAgentRequest";
import { AiChatAgent } from "../models/AiChatAgentModel";
type AgentAnalyticsResponse = {
    calls_handled: number;
    average_call_duration: number;
    daily_inbound_call_distribution: Array<{
        date: string;
        calls_handled: number;
        hourly_breakdown: Array<{
            hour: number;
            calls_handled: number;
        }>;
    }>;
    hour_of_day_distribution: Array<{
        hour: number;
        calls_handled: number;
    }>;
    per_receptionist_breakdown: Array<{
        agent_uuid: string;
        agent_name: string | null;
        total_calls: number;
    }>;
};
type KnowledgeChunkRequest = {
    uuid?: string;
    content: string;
    metadata?: Record<string, unknown> | null;
    token_count?: number | null;
    embedding_status?: "pending" | "indexed" | "failed";
    vector_key?: string | null;
};
type KnowledgeBaseCreateRequest = {
    uuid?: string;
    name: string;
    source_type: "text" | "url" | "pdf" | "website";
    source_url?: string | null;
    file_name?: string | null;
    raw_text?: string | null;
    metadata?: Record<string, unknown> | null;
    status?: "processing" | "ready" | "failed";
    chunks?: KnowledgeChunkRequest[];
};
type KnowledgeBaseUpdateRequest = {
    uuid?: string;
    ingestionId?: string;
    knowledge_base_uuid?: string;
    raw_text?: string | null;
    metadata?: Record<string, unknown> | null;
    status?: "processing" | "ready" | "failed";
    chunks?: KnowledgeChunkRequest[];
};
type KnowledgeBaseListRequest = {
    page?: number;
    limit?: number;
    search?: string;
    source_type?: string;
};
type KnowledgeChunkListRequest = {
    knowledge_base_uuids?: string[];
};
type KnowledgeBaseDeleteRequest = {
    uuid?: string;
    ingestionId?: string;
    knowledge_base_uuid?: string;
};
type AgentIntegrationListRequest = {
    page?: number;
    limit?: number;
    search?: string;
};
type AgentIntegrationCreateRequest = {
    domain?: string;
    agentId?: string;
    agent_uuid?: string;
    type?: string;
};
type AgentIntegrationDeleteRequest = {
    domainId?: string;
    uuid?: string;
};
export declare class AiRepository {
    private static normalizeIntegrationDomain;
    private static applyListFilters;
    private static applyDateFilters;
    private static normalizeDidUuidArray;
    static createKnowledgeBase: (tenantDbName: string, tenantCompanyUuid: string, request: KnowledgeBaseCreateRequest) => Promise<any>;
    static updateKnowledgeBase: (tenantDbName: string, tenantCompanyUuid: string, request: KnowledgeBaseUpdateRequest) => Promise<any>;
    static knowledgeBaseList: (tenantDbName: string, tenantCompanyUuid: string, request: KnowledgeBaseListRequest) => Promise<any>;
    static knowledgeChunks: (tenantDbName: string, tenantCompanyUuid: string, request: KnowledgeChunkListRequest) => Promise<any[]>;
    static deleteKnowledgeBase: (tenantDbName: string, tenantCompanyUuid: string, request: KnowledgeBaseDeleteRequest) => Promise<{
        uuid: string;
    }>;
    static createAgent: (tenantDbName: string, tenantCompanyUuid: string, aiAgentData: AiAgentRequest) => Promise<AiAgent | null>;
    static updateAiAgent: (tenantDbName: string, tenantCompanyUuid: string, aiAgentData: UpdateAiAgentRequest) => Promise<null | AiAgent>;
    static updateDIDToAiAgent: (tenantDbName: string, tenantCompanyUuid: string, aiAgentData: UpdateDIDToAiAgentRequest) => Promise<null | boolean>;
    static removeDIDToAiAgent: (tenantDbName: string, tenantCompanyUuid: string, aiAgentData: UpdateDIDToAiAgentRequest) => Promise<null | boolean>;
    static agentList: (tenantDbName: string, tenantCompanyUuid: string, agentData: AiAgentListRequest) => Promise<any | null>;
    static agentAnalytics: (tenantDbName: string, tenantCompanyUuid: string, agentData: AiAgentAnalyticsRequest) => Promise<AgentAnalyticsResponse>;
    static getAgentById: (tenantDbName: string, tenantCompanyUuid: string, agentData: AiAgentDeleteRequest) => Promise<any | null>;
    static agentById: (tenantDbName: string, tenantCompanyUuid: string, agentData: AiAgentDeleteRequest) => Promise<any | null>;
    static deleteAiAgent: (tenantDbName: string, tenantCompanyUuid: string, agentData: AiAgentDeleteRequest) => Promise<any>;
    static createChatAgent: (tenantDbName: string, tenantCompanyUuid: string, aiAgentData: AiChatAgentRequest) => Promise<AiChatAgent | null>;
    static updateAiChatAgent: (tenantDbName: string, tenantCompanyUuid: string, aiAgentData: UpdateAiChatAgentRequest) => Promise<null | AiChatAgent>;
    static updateDIDToAiChatAgent: (tenantDbName: string, tenantCompanyUuid: string, aiAgentData: UpdateDIDToAiAgentRequest) => Promise<null | boolean>;
    static chatAgentList: (tenantDbName: string, tenantCompanyUuid: string, agentData: AiAgentListRequest) => Promise<any | null>;
    static chatAgentById: (tenantDbName: string, tenantCompanyUuid: string, agentData: AiAgentDeleteRequest) => Promise<any | null>;
    static deleteAiChatAgent: (tenantDbName: string, tenantCompanyUuid: string, agentData: AiAgentDeleteRequest) => Promise<any>;
    static agentIntegrationList: (tenantDbName: string, tenantCompanyUuid: string, request: AgentIntegrationListRequest) => Promise<any>;
    static agentIntegrationAdd: (tenantDbName: string, tenantCompanyUuid: string, request: AgentIntegrationCreateRequest) => Promise<any>;
    static agentIntegrationDelete: (tenantDbName: string, tenantCompanyUuid: string, request: AgentIntegrationDeleteRequest) => Promise<any>;
    static getAiAgentData: (tenantDbName: string, requestedData: any) => Promise<any>;
    static updateAiAgentStatus: (tenantDbName: string, tenantCompanyUuid: string, requestedData: AiAgentStatusRequest) => Promise<void>;
}
export {};
