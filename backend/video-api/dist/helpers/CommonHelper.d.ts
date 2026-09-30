export default class CommonHelper {
    static readonly defaultTimezone = "Asia/Kolkata";
    static getTimezoneName(timezone?: string | null): string;
    static getUtcDateRangeFromLocalDates(filterDate: any, timezone?: string | null): {
        fromDate: Date;
        toDate: Date;
    };
    static sanitizePhoneNumber(fetchPhoneNumber: string, fetchPrefix: any): Promise<any>;
    static generateUUIDv5(value: string): string;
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
    static convertToLocal(utcTime: Date, timezone?: string): string;
    static generateLengthBasedTimeString(length?: number): Promise<string>;
}
