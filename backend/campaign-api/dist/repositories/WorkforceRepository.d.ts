import { BaseTenantRepository } from "@/repositories/BaseTenantRepository";
export declare class WorkforceRepository extends BaseTenantRepository {
    private static models;
    /** Which people the caller may see: themselves when AGENT, else the asked-for list (or everyone). */
    private static scopeUsers;
    static listSchedules(auth: any, body: {
        date_from: string;
        date_to: string;
        user_uuids?: string[];
    }): Promise<{
        rows: any;
        range: {
            date_from: string;
            date_to: string;
            days: number;
        };
    }>;
    static saveSchedules(auth: any, body: {
        timezone: string;
        publish?: boolean;
        rows: Array<{
            user_uuid: string;
            date: string;
            blocks: any[];
        }>;
    }): Promise<{
        written: number;
        published: boolean;
    }>;
    static publishSchedules(auth: any, body: {
        date_from: string;
        date_to: string;
        user_uuids?: string[];
    }): Promise<{
        published: any;
    }>;
    static listTimeOff(auth: any, body: {
        status?: string;
        user_uuid?: string;
    }): Promise<{
        rows: any;
    }>;
    static requestTimeOff(auth: any, body: {
        code: string;
        date_from: string;
        date_to: string;
        note?: string;
        user_uuid?: string;
    }): Promise<{
        id: string;
        status: string;
    }>;
    static decideTimeOff(auth: any, body: {
        id: string;
        decision: "approved" | "declined";
        note?: string;
        timezone?: string;
    }): Promise<{
        id: string;
        status: any;
        days: number;
    }>;
    /** Coverage for one day: scheduled on-queue heads per half hour against the need from the last four same weekdays of campaign calls. */
    static coverage(auth: any, body: {
        date: string;
        timezone: string;
        handle_seconds?: number;
        occupancy?: number;
    }): Promise<{
        date: string;
        timezone: string;
        weeks_used: number;
        handle_seconds: number;
        occupancy: number;
        scheduled_people: number;
        buckets: import("@/services/workforce").CoverageBucket[];
        note: string;
    }>;
}
