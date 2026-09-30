export default class CommonHelper {
    static sanitizePhoneNumber(fetchPhoneNumber: string, fetchPrefix: any): Promise<any>;
    static generateUniqueTimeString(): Promise<string>;
    static ensurePlusPrefix(input: string): Promise<string>;
    static removePlusPrefix(input: string): Promise<string>;
    static localToUTC: (localDateTime: string) => Date;
    static timeZoneView(dateValue: any, timezoneName?: string): Promise<string>;
    static toUtcConversion(dateValue: any, timezoneName?: string): Promise<Date>;
    static convertToUTC(startTime: string, timezone?: string, duration?: number): {
        startUtc: string;
        endUtc: string;
    };
    static convertToLocal(utcTime: Date, timezone?: string): string;
    static generateLengthBasedTimeString(length?: number): Promise<string>;
    static isoToMysqlDatetime(iso: string): string;
}
