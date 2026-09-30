export declare class NatsController {
    static init(): Promise<void>;
    static eslPublishConfernceEvents(event: unknown): Promise<void>;
    static eslPublishCacheEvents(event: unknown): Promise<void>;
    static eslPublishPresenceEvents(event: unknown): Promise<void>;
    static publishZohoUserEvents(event: unknown): Promise<void>;
    static publishAsrUpdateEvents(event: unknown): Promise<void>;
    static eslOriginateCallEvents(event: unknown): Promise<void>;
    static publishZohoErrorEvents(event: unknown): Promise<void>;
    static eslTranscriptEvents(event: unknown): Promise<void>;
    static publishEvent(subject: string, data: any, timeout?: number): Promise<any>;
}
