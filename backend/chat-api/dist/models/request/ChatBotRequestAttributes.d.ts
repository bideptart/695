export interface ChatUser {
    id: string;
    status: "pending" | "accepted" | "declined";
}
export interface ChatBotRequestAttributes {
    _id?: string;
    chatId: string;
    companyUuid: string;
    agentId: string;
    integrationId: string;
    token: string;
    email: string;
    phone: string;
    name: string;
    users: ChatUser[];
    data?: Record<string, any>;
    status: "abandoned" | "ended" | "pending" | "accepted";
    acceptedAt: Date | null;
    acceptedBy: string;
    endedAt: Date | null;
    endedBy: string;
}
