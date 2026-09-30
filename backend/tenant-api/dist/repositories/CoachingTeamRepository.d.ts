import { CoachingRecordRule } from "../models/CoachingTeamModel";
export interface TeamPerson {
    user_uuid: string;
    extension: string;
    name: string;
}
export interface CoachingTeamInput {
    uuid?: string;
    name: string;
    description?: string | null;
    coaches: TeamPerson[];
    trainees: TeamPerson[];
    record_calls?: CoachingRecordRule;
    record_screen?: boolean;
}
/** One {user_uuid, extension, name} per person, whatever shape the screen sent. */
export declare const normalizePeople: (raw: unknown) => TeamPerson[];
export declare const normalizeRecordRule: (raw: unknown) => CoachingRecordRule;
/**
 * Coaching teams, per tenant. The table is created on first use (sync() with
 * neither force nor alter = CREATE TABLE IF NOT EXISTS), once per tenant per
 * process, so a tenant that never made a team pays nothing.
 */
export declare class CoachingTeamRepository {
    private static ensured;
    private static model;
    static list(tenantDbName: string, search?: string, page?: number, limit?: number): Promise<{
        rows: import("../models/CoachingTeamModel").CoachingTeam[];
        count: number;
    }>;
    static get(tenantDbName: string, uuid: string): Promise<import("../models/CoachingTeamModel").CoachingTeam>;
    /** Every team this person coaches or is trained in, split by role. */
    static mine(tenantDbName: string, userUuid: string): Promise<{
        coaching: any[];
        training: any[];
    }>;
    static save(tenantDbName: string, actorUuid: string, input: CoachingTeamInput): Promise<import("../models/CoachingTeamModel").CoachingTeam>;
    static remove(tenantDbName: string, uuid: string): Promise<number>;
}
