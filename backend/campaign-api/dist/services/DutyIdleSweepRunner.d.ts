export declare class DutyIdleSweepRunner {
    private static started;
    private static timer;
    static start(): Promise<void>;
    static stop(): void;
    static sweepOnce(): Promise<{
        checked: number;
        signedOut: number;
    }>;
}
