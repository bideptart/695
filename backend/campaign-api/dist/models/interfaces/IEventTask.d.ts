export interface IEventTask {
    companyId?: string | null;
    siteId?: string | null;
    createdById?: string | null;
    name?: string | null;
    startTime?: Date | null;
    endTime?: Date | null;
    timeRange?: string | null;
    description?: string | null;
    category?: string | null;
    source?: string | null;
    mode?: string | null;
    callerId?: string | null;
    didNumber?: string | null;
    sipCallId?: string | null;
    contactId?: string | null;
    reminder?: boolean | null;
    assignTo?: any[] | null;
    timezone?: string | null;
    duration?: number | null;
    meetingId?: string | null;
    reminderStatus?: string | null;
    reminderMode?: any[] | null;
    details?: Record<string, any> | null;
}
