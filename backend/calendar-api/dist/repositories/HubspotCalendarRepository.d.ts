export declare class HubspotCalendarRepository {
    private static getAzureCredentials;
    private static getMsalClient;
    static calendarEventCreateHubspot(requestData: any): Promise<any>;
    static calendarEventGetHubspot(requestData: any): Promise<any>;
    static calendarEventDeleteHubspot(requestData: any): Promise<any>;
    static calendarEventUpdateHubspot(requestData: any): Promise<any>;
    static hubspotCalenderCreate: (requestData: any) => Promise<any>;
    static getHubspotOwerId: (accessToken: string) => Promise<any>;
    static hubspotCalenderEventCreate: (requestData: any, accessToken: string) => Promise<any>;
}
