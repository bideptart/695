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
    startTime: Date;
    startUtc: Date;
    endTime: Date;
    endUtc: Date;
    password: string;
    hostName: string;
    allowHost: "Y" | "N";
    isHostJoined: Boolean;
    recordingFileName: string;
    privateLink: string;
    googleEventId: string;
    outlookEventId: string;
    hubSpotEventId: string;
    zohoEventId: string;
    reminderStatus: boolean;
    createdAt: Date;
    updatedAt: Date;
}
export declare enum MeetingStatus {
    START = "START",
    PENDING = "PENDING",
    COMPLETED = "COMPLETED",
    CANCELED = "CANCELED"
}
export declare enum MeetingType {
    PRIVATE = "PRIVATE",
    SCHEDULED = "SCHEDULED",
    INSTANT = "INSTANT"
}
