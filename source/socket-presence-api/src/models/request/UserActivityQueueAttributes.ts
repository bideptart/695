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
    // deviceToken: string;
    // deviceTokenVoip: string;
    sessionType: string;
    data: any;
    createdAt: Date;
}
