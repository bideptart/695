export declare class NatsController {
    static init(): Promise<void>;
    static publishEvent(subject: string, data: any, timeout?: number): Promise<any>;
}
