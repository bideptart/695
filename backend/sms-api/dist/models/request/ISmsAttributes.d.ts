export interface IDidSmsListAttributes {
    _id?: string;
    to?: string;
    from: string;
    chatId: string;
    fromContactId: string;
    fromContactName: string;
    toContactId: string;
    toContactName: string;
    users: string[];
    metaData: {
        lastMessage: string;
        timestamp: Date;
        assigneeId: string;
        direction: string;
    };
}
export interface IDidMessageListAttributes {
    _id?: string;
    message?: string;
    timestamp?: Date;
    chatId: string;
    direction: string;
    dlrStatus: string;
    status: string;
    delivered_at: Date;
    raw_response: object;
    messageMimeType: string;
    mediaUrl: string;
    userUuid: string;
    senderId: string;
    toName: string;
    toProfilePic: string;
    fromName: string;
    fromProfilePic: string;
    companyId: string;
    messageId: string;
    messageCost: string;
    messageSegments: string;
    chargedSegments: string;
    createdAt: Date;
    userDetails: object;
    destinationCountry: string;
    free_sms_used: number;
}
export interface IOmniDidListAttributes {
    _id?: string;
    to?: string;
    from: string;
    toName: string;
    fromName: string;
    chatId: string;
    aiSessionId: string;
    omniChatId: string;
    companyId: string;
    siteId: string;
    providerType: string;
    users: string[];
    usersDetails: object;
    metaData: {
        lastMessage: string;
        timestamp: Date;
        assigneeId: string;
        direction: string;
    };
}
export interface IOmniChatListAttributes {
    _id?: string;
    message?: string;
    timestamp?: Date;
    chatId: string;
    omniChatId: string;
    aiGenerated: boolean;
    direction: string;
    aiSessionId: string;
    messageMimeType: string;
    senderId: string;
    messageId: string;
    response: object;
}
export interface ISmsLogAttributes {
    _id?: string;
    to?: string;
    from?: string;
    message?: string;
    chatId?: string;
    direction?: string;
    userUuid?: string;
    senderId?: string;
    companyId?: string;
    messageId?: string | null;
    messageCost?: string | number | null;
    messageSegments?: string | number | null;
    chargedSegments?: string | number | null;
    userDetails?: object;
    destinationCountry?: string;
    provider?: string;
    dlrStatus?: string;
    status?: string;
    raw_response?: object;
    createdAt?: Date;
    updatedAt?: Date;
}
