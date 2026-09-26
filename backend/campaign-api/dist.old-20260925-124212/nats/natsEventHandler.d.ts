export declare class NatsEventUtils {
    static sleep(ms: number): Promise<void>;
    static natsEventHandlerMap(subject: string): Function;
}
