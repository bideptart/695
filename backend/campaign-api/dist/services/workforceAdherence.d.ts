export declare const ADHERENCE_SOURCE = "published schedules, compared minute by minute with the duty history";
export declare const attachAdherence: (mainDB: any, companyId: string, timezone: string, rows: Array<Record<string, any>>, nowMs: number, categories?: Record<string, string>) => Promise<{
    scheduled_days: number;
    source: string;
}>;
