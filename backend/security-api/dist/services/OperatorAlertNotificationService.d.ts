interface OperatorAlertNotificationInput {
    alert: any;
    shouldNotify: boolean;
    actionTriggered?: boolean;
    blockedUntil?: string | null;
}
export declare class OperatorAlertNotificationService {
    static notify(input: OperatorAlertNotificationInput): Promise<any[]>;
    private static sendToRecipient;
    private static buildSmsBody;
    private static buildRecipientLabel;
}
export {};
