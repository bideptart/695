import { Model, DataTypes, Sequelize } from "sequelize";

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

export class CoachingTeam extends Model {
    public id!: number;
    public uuid!: string;
    public name!: string;
    public description!: string | null;
    public coaches!: any;
    public trainees!: any;
    public record_calls!: CoachingRecordRule;
    public record_screen!: boolean;
    public created_by!: string | null;
    public updated_by!: string | null;
    public readonly created_at!: Date;
    public readonly updated_at!: Date;
}

export const initCoachingTeamModel = (sequelizeInstance: Sequelize) => {
    CoachingTeam.init(
        {
            id: { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
            uuid: { type: DataTypes.STRING(36), allowNull: false, unique: true },
            name: { type: DataTypes.STRING(100), allowNull: false },
            description: { type: DataTypes.STRING(500), allowNull: true },
            coaches: { type: DataTypes.JSON, allowNull: false },
            trainees: { type: DataTypes.JSON, allowNull: false },
            record_calls: {
                type: DataTypes.ENUM("off", "all", "inbound", "outbound"),
                allowNull: false,
                defaultValue: "off",
            },
            // "Also record the trainees' screens": the browser captures the
            // trainee's screen on every call it records the audio of.
            record_screen: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
            created_by: { type: DataTypes.STRING(36), allowNull: true },
            updated_by: { type: DataTypes.STRING(36), allowNull: true },
        },
        {
            sequelize: sequelizeInstance,
            tableName: "coaching_teams",
            timestamps: true,
            createdAt: "created_at",
            updatedAt: "updated_at",
            indexes: [{ fields: ["name"] }],
        },
    );
    return CoachingTeam;
};
