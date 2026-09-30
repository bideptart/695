export interface NotificationAttributes {
    _id?: string;
    uuid: string;
    domain: string;
    type: string;
    channel_category?: string | null;
    value: string;
    from: string;
    name: string;
    didNumber: string;
    didName: string;
    time: Date;
    duration: string;
    vmFile: string;
    accountCode: string;
    companyUuid: string;
    extension: string;
    userUuid: string;
    unread: Boolean;
    description: string;
    details: object;
    chatId: string;
    createdAt: Date;
}
