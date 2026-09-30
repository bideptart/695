export declare class LiveCallsWriter {
    private static started;
    private static indexed;
    static start(): Promise<void>;
    private static model;
    static onEvent(subject: string, payload: any): Promise<void>;
}
