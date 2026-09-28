export interface AdminNotificationAttributes {
    _id?: string;
    uuid: string;
    adminNotificationUuid: string;
    domain: string;
    companyUuid: string;
    userUuid: string;
    type: string;
    time: Date;
    unread: boolean;
    title: string;
    description: string;
    details: object;
    createdAt?: Date;
    updatedAt?: Date;
}
