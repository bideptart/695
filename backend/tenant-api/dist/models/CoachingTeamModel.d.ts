import { Model, Sequelize } from "sequelize";
/**
 * A coaching team: coaches who look after trainees.
 *
 * The third kind of team next to a group (calls route to it) and a queue
 * (calls wait for it). A coaching team routes nothing - it exists so the
 * people training others can see their trainees' calls, listen in, and have
 * those calls recorded for review, without giving every coach company-wide
 * monitoring rights.
 *
 * `coaches` and `trainees` are JSON arrays of {user_uuid, extension, name},
 * the same shape ring_groups.members uses: the switch matches a call to a
 * trainee by extension, the screens show the name, and the uuid ties it back
 * to the person. `record_calls` is what the switch reads for a trainee's own
 * calls (inbound to them / outbound by them) on top of the company policy.
 *
 * Created on first use per tenant (CREATE TABLE IF NOT EXISTS via sync()),
 * the way voicemail_actions is - no migration run across the tenants.
 */
export type CoachingRecordRule = "off" | "all" | "inbound" | "outbound";
export declare class CoachingTeam extends Model {
    id: number;
    uuid: string;
    name: string;
    description: string | null;
    coaches: any;
    trainees: any;
    record_calls: CoachingRecordRule;
    record_screen: boolean;
    created_by: string | null;
    updated_by: string | null;
    readonly created_at: Date;
    readonly updated_at: Date;
}
export declare const initCoachingTeamModel: (sequelizeInstance: Sequelize) => typeof CoachingTeam;
