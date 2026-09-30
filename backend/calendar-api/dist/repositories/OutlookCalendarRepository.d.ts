export declare class OutlookCalendarRepository {
    private static getGoogleWebCredentials;
    private static getAzureCredentials;
    private static getMsalClient;
    static outlookCalenderAuth: (requestData: any) => Promise<any>;
    static outlookCalenderAccessTokens: (requestData: any) => Promise<any>;
    static outlookCalenderAccessToken: (requestData: any) => Promise<any>;
    static outlookCalenderCreate: (requestData: any) => Promise<any>;
    static outlookCalenderList: (requestData: any) => Promise<any>;
    static outlookCalenderEventList: (requestData: any) => Promise<any>;
    static outlookCalenderEventCreate: (requestData: any) => Promise<any>;
    static outlookCalenderEventPatch: (requestData: any) => Promise<any>;
    static outlookCalenderEventDelete: (requestData: any) => Promise<any>;
    static outlookCalenderDisconnect: () => Promise<any>;
}
