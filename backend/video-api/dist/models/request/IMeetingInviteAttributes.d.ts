export interface IMeetingInviteAttributes {
    _id: string;
    meetingId: string;
    companyId?: string | null;
    siteId?: string | null;
    contactUuid?: string | null;
    user_detail: [
        {
            userId: string;
            contactUuid?: string | null;
            name?: string | null;
            email?: string | null;
            type: "USER" | "AGENT" | "GUEST";
            hash?: string | null;
            sessionId?: string | null;
            joinStatus: "YES" | "NO";
            meetJoined: boolean;
            invited: boolean;
        }
    ];
    source: "INTERNAL" | "EXTERNAL";
    createdAt: Date;
    updatedAt: Date;
}
export declare enum MeetJoineeTypes {
    USER = "USER",
    AGENT = "AGENT",
    GUEST = "GUEST",
    ADMIN = "ADMIN"
}
