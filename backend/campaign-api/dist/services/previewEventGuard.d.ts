export declare const MAX_ID_LENGTH = 64;
export declare const MAX_SECONDS = 86400;
export declare const MAX_CLOCK_SKEW_MS: number;
export declare const RATE_PER_MINUTE = 120;
export declare const RATE_BURST = 60;
export declare const RATE_MAX_KEYS = 20000;
export interface PreviewEventInput {
    event: string;
    campaign_id: string;
    contact_id: string;
    campaign_number_id: string;
    seconds: number;
    at: Date;
}
export type Validation = {
    ok: true;
    value: PreviewEventInput;
} | {
    ok: false;
    message: string;
};
export declare const validatePreviewEvent: (req: any, nowMs?: number) => Validation;
export declare const campaignBelongsTo: (campaign: {
    company_uuid?: unknown;
} | null | undefined, companyUuid: unknown) => boolean;
export declare class RateLimiter {
    private readonly perMinute;
    private readonly burst;
    private readonly maxKeys;
    private readonly buckets;
    constructor(perMinute?: number, burst?: number, maxKeys?: number);
    allow(key: string, nowMs?: number): boolean;
    refusedToLog(key: string, nowMs?: number): number | null;
    get size(): number;
}
export declare const previewEventLimiter: RateLimiter;
