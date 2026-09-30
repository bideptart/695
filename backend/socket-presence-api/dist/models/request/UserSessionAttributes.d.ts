export interface UserSessionAttributes {
    _id?: string;
    userUuid: string;
    agencyUuid: string;
    userId: string;
    companyUuid: string;
    siteId: string;
    fullName: string;
    email: string;
    domain: string;
    extension: string;
    onCall: boolean;
    online: boolean;
    webOnline: boolean;
    mobileOnline: boolean;
    desktopOnline: boolean;
    socketId: Array<any>;
    lastCall: Date;
    lastSeen: Date;
    callId: string;
    sipCallId: string;
    deviceType: string;
    callMetadata: object;
    status: string;
    timeObj: object;
    createdAt: Date;
}
