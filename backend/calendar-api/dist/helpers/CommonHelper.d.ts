type Weekday = "SUN" | "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT";
export default class CommonHelper {
    private static readonly DEFAULT_TIMEZONE;
    private static normalizeTimezone;
    static sanitizePhoneNumber(fetchPhoneNumber: string, fetchPrefix: any): Promise<any>;
    static generateUniqueTimeString(): Promise<string>;
    static ensurePlusPrefix(input: string): Promise<string>;
    static removePlusPrefix(input: string): Promise<string>;
    static generateMeetingUIDWithHyphen(): string;
    static generateMeetingUID(): string;
    static localToUTC: (localDateTime: string) => Date;
    static timeZoneView(dateValue: any, timezoneName?: string): Promise<string>;
    static toUtcConversion(dateValue: any, timezoneName?: string): Promise<Date>;
    static convertToUTC(startTime: string, timezone?: string, duration?: number): {
        startUtc: string;
        endUtc: string;
    };
    static convertToLocal(utcTime?: Date | null, timezone?: string): string;
    static generateLengthBasedTimeString(length?: number): Promise<string>;
    static calculateNextRunAt({ startAt, frequency, interval, byweekday }: {
        startAt: Date;
        frequency: "DAILY" | "WEEKLY" | "MONTHLY" | "CUSTOM";
        interval?: number;
        byweekday?: Weekday[];
    }): Promise<Date>;
}
export {};
