export interface IEventTaskInviteAttributes {
    _id: string;
    eventTaskId: string;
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
        }
    ];
    joinStatus: "YES" | "NO";
    source: "INTERNAL" | "EXTERNAL";
    createdAt: Date;
    updatedAt: Date;
}
