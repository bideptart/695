export interface AiAgentRequest {
    agent_uuid: string;
    widgetKey?: string;
    agentName: string;
    company: string;
    role: string;
    description: string;
    agentType: string;
    systemPrompt: string;
    additionalSystemPrompt: string;
    firstMessage: string;
    language: string;
    agentVoice: string;
    useMessageExactly: boolean;
    text_uuid: any;
    url_uuid: any;
    pdf_uuid: any;
    site_uuid: string;
    forward_call_actions: JSON;
}
export interface UpdateAiAgentRequest extends AiAgentRequest {
    agent_uuid: string;
}
export interface UpdateDIDToAiAgentRequest {
    did_uuid: string;
    agent_uuid: string;
}
export interface FilterDate {
    from?: Date | string;
    to?: Date | string;
}
export interface AiAgentListRequest {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    type?: string;
    search?: string;
    filter?: any[];
    filters?: Array<{
        key: string;
        value: any;
    }>;
    filter_date?: FilterDate;
    date_filters?: FilterDate;
}
export interface AiAgentDeleteRequest {
    uuid: string;
    widgetKey?: string;
    widget_key?: string;
    domain?: string;
}
export interface AiAgentStatusRequest {
    agentType: "voice" | "chat";
    agentId: string;
    status: "active" | "inactive";
}
export interface AiAgentAnalyticsRequest {
    agent_uuid?: string | null;
}
export interface AiChatAgentRequest {
    agent_uuid: string;
    integration_uuid: string;
    widgetKey?: string;
    agentName: string;
    agentType: string;
    company: string;
    role: string;
    description: string;
    firstMessage: string;
    systemPrompt: string;
    language: string;
    useMessageExactly?: boolean;
    additionalSystemPrompt?: string;
    agentVoice: string;
    text_uuid: any;
    url_uuid: any;
    pdf_uuid: any;
    site_uuid?: string;
    did_uuid?: string | null;
    forward_call_actions?: any;
    temperature?: string;
    detailsToCollect?: any[];
    agentAudioRecording?: boolean | string;
    agentTranscript?: boolean | string;
    idleReminder?: number | string;
    max_duration?: string;
    ingestionIds?: string[];
    widgetHeaderColor?: string;
    widgetBubbleBackground?: string;
    widgetBubbleTextColor?: string;
    widgetIconColor?: string;
    widgetSendButtonColor?: string;
    widgetLoaderColor?: string;
}
export interface UpdateAiChatAgentRequest extends AiChatAgentRequest {
    agent_uuid: string;
}
