export interface AiChatAgentAttributes {
    id: number;
    uuid: string;
    company_uuid: string;
    agent_uuid: string | null;
    integration_uuid: string | null;
    widgetKey?: string | null;
    did_uuid?: JSON | null;
    agentName: string | null;
    agentType: string | null;
    company: string | null;
    role: string | null;
    description: string | null;
    status: "active" | "inactive";
    systemPrompt: string | null;
    additionalSystemPrompt?: string | null;
    firstMessage: string | null;
    widgetHeaderColor?: string | null;
    widgetBubbleBackground?: string | null;
    widgetBubbleTextColor?: string | null;
    widgetIconColor?: string | null;
    widgetSendButtonColor?: string | null;
    widgetLoaderColor?: string | null;
    language: string | null;
    agentVoice: string | null;
    useMessageExactly?: boolean;
    text_uuid?: JSON | null;
    url_uuid?: JSON | null;
    pdf_uuid?: JSON | null;
    site_uuid?: string | null;
    forward_call_actions?: JSON | null;
    created_at?: Date;
    updated_at?: Date;
    deleted_at?: Date | null;
}
export interface AiChatAgentInterfaceAttributes extends Omit<AiChatAgentAttributes, "id" | "status" | "created_at" | "updated_at" | "deleted_at"> {
}
