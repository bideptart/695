"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CoachingTeamRepository = exports.normalizeRecordRule = exports.normalizePeople = void 0;
const crypto_1 = require("crypto");
const sequelize_1 = require("sequelize");
const database_1 = __importDefault(require("../config/database"));
const CoachingTeamModel_1 = require("../models/CoachingTeamModel");
const RECORD_RULES = ["off", "all", "inbound", "outbound"];
/** One {user_uuid, extension, name} per person, whatever shape the screen sent. */
const normalizePeople = (raw) => {
    if (!Array.isArray(raw))
        return [];
    const seen = new Set();
    const out = [];
    for (const item of raw) {
        if (!item || typeof item !== "object")
            continue;
        const p = item;
        const user_uuid = String(p.user_uuid || p.uuid || p.value || "").trim().slice(0, 36);
        const extension = String(p.extension || "").trim().slice(0, 10);
        const name = String(p.name || p.label || "").trim().slice(0, 120);
        if (!user_uuid || seen.has(user_uuid))
            continue;
        seen.add(user_uuid);
        out.push({ user_uuid, extension, name });
    }
    return out;
};
exports.normalizePeople = normalizePeople;
const normalizeRecordRule = (raw) => {
    const v = String(raw || "off").trim().toLowerCase();
    return RECORD_RULES.includes(v) ? v : "off";
};
exports.normalizeRecordRule = normalizeRecordRule;
/**
 * Coaching teams, per tenant. The table is created on first use (sync() with
 * neither force nor alter = CREATE TABLE IF NOT EXISTS), once per tenant per
 * process, so a tenant that never made a team pays nothing.
 */
class CoachingTeamRepository {
    static async model(tenantDbName) {
        const sequelize = (0, database_1.default)(tenantDbName);
        const model = (0, CoachingTeamModel_1.initCoachingTeamModel)(sequelize);
        if (!CoachingTeamRepository.ensured.has(tenantDbName)) {
            await model.sync();
            CoachingTeamRepository.ensured.add(tenantDbName);
        }
        return model;
    }
    static async list(tenantDbName, search = "", page = 1, limit = 100) {
        const model = await this.model(tenantDbName);
        const where = {};
        const needle = String(search || "").trim();
        if (needle)
            where.name = { [sequelize_1.Op.like]: `%${needle}%` };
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
    static async get(tenantDbName, uuid) {
        const model = await this.model(tenantDbName);
        return model.findOne({ where: { uuid } });
    }
    /** Every team this person coaches or is trained in, split by role. */
    static async mine(tenantDbName, userUuid) {
        const model = await this.model(tenantDbName);
        const rows = await model.findAll({ order: [["name", "ASC"]] });
        const coaching = [];
        const training = [];
        for (const row of rows) {
            const team = row.get({ plain: true });
            const isCoach = (0, exports.normalizePeople)(team.coaches).some((p) => p.user_uuid === userUuid);
            const isTrainee = (0, exports.normalizePeople)(team.trainees).some((p) => p.user_uuid === userUuid);
            if (isCoach)
                coaching.push(team);
            if (isTrainee)
                training.push(team);
        }
        return { coaching, training };
    }
    static async save(tenantDbName, actorUuid, input) {
        const model = await this.model(tenantDbName);
        const name = String(input.name || "").trim().slice(0, 100);
        if (!name)
            throw new Error("A coaching team needs a name.");
        const coaches = (0, exports.normalizePeople)(input.coaches);
        const trainees = (0, exports.normalizePeople)(input.trainees);
        if (!coaches.length)
            throw new Error("Add at least one coach.");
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
            record_calls: (0, exports.normalizeRecordRule)(input.record_calls),
            record_screen: input.record_screen === true,
            updated_by: actorUuid || null,
        };
        const uuid = String(input.uuid || "").trim();
        if (uuid) {
            const existing = await model.findOne({ where: { uuid } });
            if (!existing)
                throw new Error("That coaching team no longer exists.");
            await existing.update(values);
            return existing;
        }
        const clash = await model.findOne({ where: { name } });
        if (clash)
            throw new Error("A coaching team with that name already exists.");
        return model.create(Object.assign(Object.assign({}, values), { uuid: (0, crypto_1.randomUUID)(), created_by: actorUuid || null }));
    }
    static async remove(tenantDbName, uuid) {
        const model = await this.model(tenantDbName);
        return model.destroy({ where: { uuid } });
    }
}
exports.CoachingTeamRepository = CoachingTeamRepository;
CoachingTeamRepository.ensured = new Set();
//# sourceMappingURL=CoachingTeamRepository.js.map