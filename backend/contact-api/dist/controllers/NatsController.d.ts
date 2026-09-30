export declare class NatsController {
    static getConnection(): Promise<any>;
    static connect(): Promise<any>;
    static startCampaignSubscriber(): Promise<void>;
    static publishEvent(subject: string, data: any, timeout?: number): Promise<{
        status: number;
        success: boolean;
        data?: undefined;
    } | {
        status: number;
        success: boolean;
        data: any[];
    }>;
    static requestEvent(subject: string, data: any, timeout?: number): Promise<unknown>;
}
