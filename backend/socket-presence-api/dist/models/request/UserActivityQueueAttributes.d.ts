export interface UserActivityQueueAttributes {
    _id?: string;
    userUuid: string;
    userId: string;
    companyUuid: string;
    sessionId: string;
    siteId: string;
    socketId: string;
    fullName: string;
    email: string;
    domain: string;
    extension: string;
    deviceType: string;
    sessionType: string;
    data: any;
    createdAt: Date;
}
