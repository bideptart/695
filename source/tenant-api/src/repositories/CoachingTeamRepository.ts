import { randomUUID } from "crypto";
import { Op } from "sequelize";
import getSequelizeInstance from "@/config/database";
import { CoachingRecordRule, initCoachingTeamModel } from "@/models/CoachingTeamModel";

export interface TeamPerson { user_uuid: string; extension: string; name: string }

export interface CoachingTeamInput {
    uuid?: string;
    name: string;
    description?: string | null;
    coaches: TeamPerson[];
    trainees: TeamPerson[];
    record_calls?: CoachingRecordRule;
    record_screen?: boolean;
}

const RECORD_RULES: CoachingRecordRule[] = ["off", "all", "inbound", "outbound"];

/** One {user_uuid, extension, name} per person, whatever shape the screen sent. */
export const normalizePeople = (raw: unknown): TeamPerson[] => {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: TeamPerson[] = [];
    for (const item of raw) {
        if (!item || typeof item !== "object") continue;
        const p = item as Record<string, unknown>;
        const user_uuid = String(p.user_uuid || p.uuid || p.value || "").trim().slice(0, 36);
        const extension = String(p.extension || "").trim().slice(0, 10);
        const name = String(p.name || p.label || "").trim().slice(0, 120);
        if (!user_uuid || seen.has(user_uuid)) continue;
        seen.add(user_uuid);
        out.push({ user_uuid, extension, name });
    }
    return out;
};

export const normalizeRecordRule = (raw: unknown): CoachingRecordRule => {
    const v = String(raw || "off").trim().toLowerCase() as CoachingRecordRule;
    return RECORD_RULES.includes(v) ? v : "off";
};

/**
 * Coaching teams, per tenant. The table is created on first use (sync() with
 * neither force nor alter = CREATE TABLE IF NOT EXISTS), once per tenant per
 * process, so a tenant that never made a team pays nothing.
 */
export class CoachingTeamRepository {
    private static ensured = new Set<string>();

    private static async model(tenantDbName: string) {
        const sequelize = getSequelizeInstance(tenantDbName);
        const model = initCoachingTeamModel(sequelize);
        if (!CoachingTeamRepository.ensured.has(tenantDbName)) {
            await model.sync();
            CoachingTeamRepository.ensured.add(tenantDbName);
        }
        return model;
    }

    static async list(tenantDbName: string, search = "", page = 1, limit = 100) {
        const model = await this.model(tenantDbName);
        const where: any = {};
        const needle = String(search || "").trim();
        if (needle) where.name = { [Op.like]: `%${needle}%` };
        const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
        const safePage = Math.max(Number(page) || 1, 1);
        const { rows, count } = await model.findAndCountAll({
            where,
            order: [["name", "ASC"]],
            limit: safeLimit,
            offset: (safePage - 1) * safeLimit,
        });
        return { rows, count };
    }

    static async get(tenantDbName: string, uuid: string) {
        const model = await this.model(tenantDbName);
        return model.findOne({ where: { uuid } });
    }

    /** Every team this person coaches or is trained in, split by role. */
    static async mine(tenantDbName: string, userUuid: string) {
        const model = await this.model(tenantDbName);
        const rows = await model.findAll({ order: [["name", "ASC"]] });
        const coaching: any[] = [];
        const training: any[] = [];
        for (const row of rows) {
            const team = row.get({ plain: true }) as any;
            const isCoach = normalizePeople(team.coaches).some((p) => p.user_uuid === userUuid);
            const isTrainee = normalizePeople(team.trainees).some((p) => p.user_uuid === userUuid);
            if (isCoach) coaching.push(team);
            if (isTrainee) training.push(team);
        }
        return { coaching, training };
    }

    static async save(tenantDbName: string, actorUuid: string, input: CoachingTeamInput) {
        const model = await this.model(tenantDbName);
        const name = String(input.name || "").trim().slice(0, 100);
        if (!name) throw new Error("A coaching team needs a name.");
        const coaches = normalizePeople(input.coaches);
        const trainees = normalizePeople(input.trainees);
        if (!coaches.length) throw new Error("Add at least one coach.");
        const coachIds = new Set(coaches.map((p) => p.user_uuid));
        const overlap = trainees.filter((p) => coachIds.has(p.user_uuid));
        if (overlap.length) {
            throw new Error(`${overlap[0].name || "A person"} cannot be both a coach and a trainee of the same team.`);
        }
        const values = {
            name,
            description: input.description ? String(input.description).trim().slice(0, 500) : null,
            coaches,
            trainees,
            record_calls: normalizeRecordRule(input.record_calls),
            record_screen: input.record_screen === true,
            updated_by: actorUuid || null,
        };
        const uuid = String(input.uuid || "").trim();
        if (uuid) {
            const existing = await model.findOne({ where: { uuid } });
            if (!existing) throw new Error("That coaching team no longer exists.");
            await existing.update(values);
            return existing;
        }
        const clash = await model.findOne({ where: { name } });
        if (clash) throw new Error("A coaching team with that name already exists.");
        return model.create({ ...values, uuid: randomUUID(), created_by: actorUuid || null });
    }

    static async remove(tenantDbName: string, uuid: string) {
        const model = await this.model(tenantDbName);
        return model.destroy({ where: { uuid } });
    }
}
