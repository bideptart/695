export declare class NatsController {
    static init(): Promise<void>;
    static subscribeEvent(subject: any, handlerFn: any): Promise<void>;
    static eslPublishConfernceEvents(event: any): Promise<void>;
    static eslPublishCacheEvents(event: any): Promise<void>;
    static eslPublishPresenceEvents(event: any): Promise<void>;
    static publishZohoUserEvents(event: any): Promise<void>;
    static publishAsrUpdateEvents(event: any): Promise<void>;
    static eslOriginateCallEvents(event: any): Promise<void>;
    static publishZohoErrorEvents(event: any): Promise<void>;
    static eslTranscriptEvents(event: any): Promise<void>;
    static publishEvent(subject: string, data: any, timeout?: number): Promise<any>;
}
