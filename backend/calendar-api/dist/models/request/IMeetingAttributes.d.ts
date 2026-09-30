export interface IMeetingAttributes {
    _id: string;
    meetingId: string;
    eventCalendarId: string;
    companyId: string;
    siteId: string;
    createdById: string;
    name: string;
    status: "START" | "PENDING" | "COMPLETED" | "CANCELED";
    type: "OPEN" | "PRIVATE" | "SCHEDULED" | "INSTANT";
    timezone: string;
    duration: number;
    startUtc: Date;
    endUtc: Date;
    password: string;
    hostName: string;
    allowHost: "Y" | "N";
    isHostJoined: Boolean;
    recordingFileName: string;
    privateLink: string;
    googleEventId: string;
    outlookEventId: string;
    reminderStatus: boolean;
    createdAt: Date;
    updatedAt: Date;
}
