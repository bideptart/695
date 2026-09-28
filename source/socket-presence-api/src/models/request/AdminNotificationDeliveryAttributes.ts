export interface AdminNotificationDeliveryAttributes {
    _id?: string;
    adminNotificationUuid: string;
    companyUuid: string;
    companyDomain: string;
    role: string;
    createdAt?: Date;
    updatedAt?: Date;
}
