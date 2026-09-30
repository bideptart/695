type Zone = {
    tz: string;
    split?: boolean;
};
/** NANP area code -> zone. US and Canada; territories as listed. */
export declare const AREA_CODE_ZONES: Record<string, Zone>;
export declare const CALLING_WINDOW_START_HOUR = 8;
export declare const CALLING_WINDOW_END_HOUR = 21;
/** The zone a number is probably in; null when it is not a North American number we know. */
export declare function zoneForNumber(phone: unknown): Zone | null;
export interface LeadWindow {
    open: boolean;
    timezone: string;
    localHour: number;
    /** When the window next opens, in UTC; null when it is open now. */
    nextOpenAt: Date | null;
    reason: string;
}
/**
 * May this number be rung right now? 8 am to 9 pm in the number's own zone
 * (9 am to 8 pm where the area code straddles two zones). Unknown zones use
 * the fallback, normally the campaign's timezone.
 */
export declare function leadWindow(phone: unknown, fallbackTimezone: string, nowUtc?: Date): LeadWindow;
export {};
