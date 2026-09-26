export interface IUserSessionAttributes {
    uuid: string;
    userUuid?: string;
    userId?: string;
    companyUuid?: string;
    agencyUuid?: string;
    siteId?: string | null;
    fullName?: string | null;
    email?: string | null;
    domain?: string | null;
    extension?: string | null;
    onCall?: boolean | null;
    online?: boolean | null;
    webOnline?: boolean | null;
    mobileOnline?: boolean | null;
    desktopOnline?: boolean | null;
    socketId?: string[] | null;
    lastCall?: Date | null;
    lastSeen?: Date | null;
    callId?: string | null;
    deviceType?: string | null;
    status?: string | null;
    timeObj?: Record<string, any> | null;
}
