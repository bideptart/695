export declare class CalendarRepository {
    /** Calendar Auth */
    static calendarAuth(requestData: any): Promise<any>;
    static CalenderAccessToken(requestData: any): Promise<any>;
    static getRedirectURL(requestData: {
        origin: string;
    }, redirect_uris: string[]): Promise<any>;
    /**Calendar Event List */
    static calendarEventList(requestData: any): Promise<any>;
    /**Calendar Event Create */
    static calendarEventCreate(requestData: any): Promise<any>;
    /** Calendar Event Update */
    static calendarEventUpdate(requestData: any): Promise<any>;
    /** Calendar Event Delete */
    static calendarEventDelete(requestData: any): Promise<any>;
    /** Calendar Disconnect */
    static calendarDisconnect(requestData: any): Promise<any>;
    /**
     *
     * @param requestData
     * @returns
     */
    static calendarEventCreateHubspot(requestData: any): Promise<any>;
    static calendarEventCreateZoho(requestData: any): Promise<any>;
    static calendarEventCreatePipedrive(requestData: any): Promise<any>;
    static calendarEventGetHubspot(requestData: any): Promise<any>;
    static calendarEventGetZoho(requestData: any): Promise<any>;
    static calendarEventGetPipedrive(requestData: any): Promise<any>;
    static calendarEventDeleteZoho(requestData: any): Promise<any>;
    static calendarEventDeletePipedrive(requestData: any): Promise<any>;
    static calendarEventDeleteHubspot(requestData: any): Promise<any>;
    static calendarEventUpdateHubspot(requestData: any): Promise<any>;
    static calendarEventUpdateZoho(requestData: any): Promise<any>;
    static calendarEventUpdatePipedrive(requestData: any): Promise<any>;
    static zohoCalenderCreate: (requestData: any, accessToken: string) => Promise<any>;
    static hubspotCalenderCreate: (requestData: any) => Promise<any>;
    static getHubspotOwerId: (accessToken: string) => Promise<any>;
    static hubspotCalenderEventCreate: (requestData: any, accessToken: string) => Promise<any>;
    static zohoCalenderEventCreate: (requestData: any, accessToken: string) => Promise<any>;
}
