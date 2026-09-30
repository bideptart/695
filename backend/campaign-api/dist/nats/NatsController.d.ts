export declare class NatsController {
    static init(subscribeToEvents?: boolean): Promise<void>;
    /** Fire-and-forget publish: no reply is waited for, so it never blocks a tick. */
    static publish(subject: string, data: any): void;
    /**
     * Subscribe to a subject (wildcards allowed) and hand every message to the
     * handler. Re-subscribes after a reconnect, because init() replaces the
     * connection object.
     */
    private static rawSubscriptions;
    static subscribe(subject: string, handler: (subject: string, data: any) => void): Promise<void>;
    private static attachRawSubscription;
    private static reattachRawSubscriptions;
    static publishEvent(subject: string, data: any, timeout?: number): Promise<any>;
    private static initJetStream;
    static publishNotificationEvent(data: any): Promise<void>;
}
