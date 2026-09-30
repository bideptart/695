import { Types } from "mongoose";
export interface INoteEntry {
    note: string;
    name: string;
    extension: string;
    user_uuid: string;
    status: string;
    createdAt: Date | string;
}
export interface IEventTaskAttributes {
    _id: string;
    companyId: string;
    client_uuid: string;
    siteId: string;
    createdById: string;
    name: string;
    startTime: Date;
    startTimeLocal?: string | null;
    endTime: Date;
    timeRange: Number;
    description?: string;
    category: "EVENT" | "TASK";
    schedule_type: "ONE_TIME" | "RECURRING";
    source: "CONTACT" | "LEAD" | "DIALER" | "DEPARTMENT" | "QUEUE" | "CALENDAR" | "APPOINTMENT" | "CALLBACK";
    mode: "CHAT" | "CALL" | "CALENDAR" | "VIDEO" | "AI";
    callerId?: string;
    number?: string;
    didNumber?: string;
    sipCallId?: string;
    contactId?: string;
    reminder: boolean;
    assignTo: Array<object>;
    timezone: string;
    duration: number;
    referenceId: string;
    referenceType: string;
    filename: string;
    reminderStatus: "PENDING" | "SENT";
    status: "PENDING" | "COMPLETED" | "NEW" | "IN_PROGRESS";
    reminderMode: Array<string>;
    details: Object;
    googleEventId?: string | null;
    outlookEventId?: string | null;
    notes: INoteEntry[];
    recurring_task_uuid?: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}
