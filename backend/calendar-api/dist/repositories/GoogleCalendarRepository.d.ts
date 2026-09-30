export declare class GoogleCalendarRepository {
    private static getGoogleWebCredentials;
    static googleRedirectURL(requestData: any): Promise<any>;
    static googleCalenderAuth: (requestData: any) => Promise<any>;
    static googleCalenderAccessTokens: (requestData: any) => Promise<any>;
    static googleCalenderAccessToken: (requestData: any) => Promise<any>;
    static googleCalenderCreate: (requestData: any) => Promise<any>;
    static googleCalenderEventList: (requestData: any) => Promise<any>;
    static googleCalenderEventCreate: (requestData: any) => Promise<any>;
    static googleCalenderEventPatch: (requestData: any) => Promise<any>;
    static googleCalenderEventDelete: (requestData: any) => Promise<any>;
    static googleCalenderDisconnect: (requestData: any) => Promise<any>;
    static googleCalendarExists(requestData: any): Promise<boolean>;
}
