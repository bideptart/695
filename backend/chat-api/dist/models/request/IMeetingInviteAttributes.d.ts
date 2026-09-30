export interface IMeetingInviteAttributes {
    _id: string;
    meetingId: string;
    companyId?: string | null;
    createdById?: string | null;
    user_detail: [
        {
            userId: string;
            contactUuid?: string | null;
            name?: string | null;
            email?: string | null;
            type: MeetJoineeTypes;
            hash?: string | null;
            sessionId?: string | null;
            joinStatus: "YES" | "NO";
            meetJoined: boolean;
        }
    ];
    createdAt: Date;
    updatedAt: Date;
}
export declare enum MeetJoineeTypes {
    USER = "USER",
    AGENT = "AGENT",
    GUEST = "GUEST",
    ADMIN = "ADMIN"
}
