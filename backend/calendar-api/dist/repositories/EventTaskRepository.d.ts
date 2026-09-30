export declare class EventTaskRepository {
    private static normalizeModeFilter;
    private static buildEventTaskFilterByKey;
    private static getPendingTaskCountForUser;
    private static emitTaskCountUpdateForUsers;
    private static resolveEventTaskEndTime;
    private static getCalendarAccessForUser;
    private static syncEventTaskToCalendars;
    private static removeEventTaskFromCalendars;
    static sendEventTaskReminder(): Promise<any>;
    static updateEventTaskReminderStatus(requestData: any): Promise<any>;
    static removeEventTaskReminderLogs(requestData: any): Promise<any>;
    static saveEventTask(requestData: any, userData: any): Promise<any>;
    static eventTaskList(requestData: any, userData: any): Promise<any>;
    static eventTaskSummary(requestData: any, userData: any): Promise<any>;
    static clientTaskCount(requestData: any, userData: any): Promise<any>;
    static eventTaskDetailById(queryParams: any): Promise<any>;
    static eventTaskRemove(requestData: any): Promise<any>;
    static updateEventTaskStatus(requestData: any, userData: any): Promise<any>;
    static assignEventTaskMembers(requestData: any, userData: any): Promise<any>;
    static saveAccessToken(requestData: any, userData: any): Promise<any>;
    static getCalendarAccess(userData: any): Promise<any>;
    static getMeetingAccess(userData: any): Promise<any>;
    static getCalendarEventList(requestData: any, userData: any): Promise<any>;
    static calendarEventUpdateUserData(requestData: any, userData: any): Promise<any>;
}
