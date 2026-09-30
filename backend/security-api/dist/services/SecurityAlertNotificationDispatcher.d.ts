interface SecurityAlertNotificationInput {
    recipient: {
        name: string;
        email?: string | null;
        phone?: string | null;
    };
    alert: any;
    title: string;
    description: string;
    actionUrl: string;
    sendEmail: boolean;
    sendSms: boolean;
    smsBody?: string | null;
}
export declare class SecurityAlertNotificationDispatcher {
    static send(input: SecurityAlertNotificationInput): Promise<any>;
    private static sendDirect;
    private static sendThroughMcmMain;
    private static postJson;
}
export {};
