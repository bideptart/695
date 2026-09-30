export declare class ZohoCalendarRepository {
    static calendarEventCreateZoho(requestData: any): Promise<any>;
    static calendarEventGetZoho(requestData: any): Promise<any>;
    static calendarEventDeleteZoho(requestData: any): Promise<any>;
    static calendarEventUpdateZoho(requestData: any): Promise<any>;
    static zohoCalenderCreate: (requestData: any, accessToken: string) => Promise<any>;
    static zohoCalenderEventCreate: (requestData: any, accessToken: string) => Promise<any>;
}
