"use strict";
/* MCM_TENANT_REPORTS_V4 - coaching notes (CONTRACT-backend-gaps.md 2).
 *
 *   POST /api/v1/coaching/notes/list    { user_uuid, from?, to?, tz? }
 *   POST /api/v1/coaching/notes/create  { user_uuid, note, sipcall_id?, tags? }
 *   POST /api/v1/coaching/notes/update  { id, note, tags? }
 *   POST /api/v1/coaching/notes/delete  { id }
 *
 * One table per company database, `coaching_notes` (DDL below). The kit's
 * migration step creates it in every company database; a database made later
 * gets it on first use (CREATE TABLE IF NOT EXISTS, once per process), as
 * report_schedules and coaching_teams do.
 *
 * WHO MAY DO WHAT (role = the RESOLVED system role the gateway sends):
 *   write a note about P   ADMIN / MANAGER / SUB-ADMIN / SUPERVISOR when P is
 *                          inside their reach (helpers/reportScope.js: company,
 *                          their sites, their groups), or a coach of a coaching
 *                          team P is a trainee of (coaching_teams coaches /
 *                          trainees JSON), whatever their role.
 *   read P's notes         P themself ("agents read their own notes"), and
 *                          everyone who may write about P.
 *   change / delete a note its author, or ADMIN.
 * P must be a current person of the caller's company. A note's call
 * (sipcall_id) must be a call of that company database P took part in.
 * Refusals: 403 not allowed, 404 no such person / note, 422 bad input.
 *
 * Audit: author_uuid / author_name / created_at, updated_by / updated_by_name /
 * updated_at on every change. Delete removes the row.
 * Values reach SQL only as replacements; the table name is fixed.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.NOTES = exports.CoachingError = exports.TABLE_COMMENT = exports.CREATE_TABLE = void 0;
const crypto_1 = require("crypto");
const sequelize_1 = require("sequelize");
const moment_timezone_1 = __importDefault(require("moment-timezone"));
const database_1 = __importDefault(require("../config/database"));
const reportScope_1 = require("./reportScope");
const callReports_1 = require("./callReports");
/* The kit's rollback drops the table only when it is empty AND carries this comment. */
exports.TABLE_COMMENT = "MCM_TENANT_REPORTS_V4 coaching notes";
exports.CREATE_TABLE = "CREATE TABLE IF NOT EXISTS `coaching_notes` (" +
    "`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, " +
    "`uuid` VARCHAR(36) NOT NULL, " +
    "`user_uuid` VARCHAR(36) NOT NULL, " +
    "`author_uuid` VARCHAR(36) NOT NULL, " +
    "`author_name` VARCHAR(120) NULL, " +
    "`sipcall_id` VARCHAR(128) NULL, " +
    "`note` TEXT NOT NULL, " +
    "`tags` JSON NULL, " +
    "`created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, " +
    "`updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, " +
    "`updated_by` VARCHAR(36) NULL, " +
    "`updated_by_name` VARCHAR(120) NULL, " +
    "PRIMARY KEY (`id`), " +
    "UNIQUE KEY `coaching_notes_uuid` (`uuid`), " +
    "KEY `coaching_notes_person` (`user_uuid`, `created_at`), " +
    "KEY `coaching_notes_call` (`sipcall_id`)" +
    ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='" + exports.TABLE_COMMENT + "'";
const WRITER_ROLES = ["ADMIN", "MANAGER", "SUB-ADMIN", "SUPERVISOR"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CALL_ID = /^[A-Za-z0-9._@:-]{1,128}$/;
const MAX_NOTE = 4000, MAX_TAGS = 10, MAX_TAG = 40, MAX_ROWS = 500;
class CoachingError extends callReports_1.ReportInputError {
    constructor(message, status = 422) {
        super(message);
        this.status = status;
    }
}
exports.CoachingError = CoachingError;
const ensured = new Set();
const ensureTable = async (tenantDbName) => {
    const sequelize = (0, database_1.default)(tenantDbName);
    if (ensured.has(tenantDbName))
        return sequelize;
    try {
        await sequelize.query(exports.CREATE_TABLE);
    }
    catch (error) {
        /* A session that may not run DDL is fine when the table is there already. */
        const rows = await sequelize.query("SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'coaching_notes'", { type: sequelize_1.QueryTypes.SELECT });
        if (!Number(rows && rows[0] && rows[0].n))
            throw error;
    }
    ensured.add(tenantDbName);
    return sequelize;
};
const asArray = (value) => {
    if (typeof value === "string") {
        try {
            return asArray(JSON.parse(value));
        }
        catch (_e) {
            return [];
        }
    }
    return Array.isArray(value) ? value : [];
};
const nameOf = (row) => `${(row === null || row === void 0 ? void 0 : row.first_name) || ""} ${(row === null || row === void 0 ? void 0 : row.last_name) || ""}`.trim() || null;
const mainDb = () => (0, database_1.default)(process.env.DB_NAME);
/** The caller: role, reach, own row; and the database must be their company's. */
const callerOf = async (tenantDbName, authUser) => {
    const role = String((authUser === null || authUser === void 0 ? void 0 : authUser.roles) || "").trim().toUpperCase();
    const uuid = String((authUser === null || authUser === void 0 ? void 0 : authUser.userUuid) || "").trim();
    const company = String((authUser === null || authUser === void 0 ? void 0 : authUser.companyUuid) || "").trim();
    if (!UUID.test(uuid) || !company)
        throw new CoachingError("Not allowed.", 403);
    const [owns, me] = await Promise.all([
        mainDb().query("SELECT 1 AS ok FROM companies WHERE uuid = :c AND db_name = :db LIMIT 1", { replacements: { c: company, db: String(tenantDbName || "") }, type: sequelize_1.QueryTypes.SELECT }),
        mainDb().query("SELECT uuid, first_name, last_name, extension FROM users WHERE uuid = :u AND company_uuid = :c AND deleted_at IS NULL LIMIT 1", { replacements: { u: uuid, c: company }, type: sequelize_1.QueryTypes.SELECT }),
    ]);
    if (!owns.length || !me.length)
        throw new CoachingError("Not allowed.", 403);
    return { role, uuid, company, name: nameOf(me[0]), row: me[0] };
};
const personOf = async (company, uuid) => {
    const id = String(uuid !== null && uuid !== void 0 ? uuid : "").trim();
    if (!UUID.test(id))
        throw new CoachingError("user_uuid must be a person's uuid.");
    const rows = await mainDb().query("SELECT uuid, first_name, last_name, extension FROM users WHERE uuid = :u AND company_uuid = :c AND deleted_at IS NULL LIMIT 1", { replacements: { u: id, c: company }, type: sequelize_1.QueryTypes.SELECT });
    if (!rows.length)
        throw new CoachingError("Person not found.", 404);
    return { uuid: String(rows[0].uuid), extension: String(rows[0].extension || ""), name: nameOf(rows[0]) };
};
/** Is `me` a coach of a coaching team `person` is a trainee of? (no table = no teams) */
const coachesPerson = async (sequelize, me, person) => {
    let teams = [];
    try {
        teams = await sequelize.query("SELECT coaches, trainees FROM coaching_teams", { type: sequelize_1.QueryTypes.SELECT });
    }
    catch (_e) {
        return false;
    }
    const has = (list, uuid) => asArray(list).some((p) => String((p === null || p === void 0 ? void 0 : p.user_uuid) || (p === null || p === void 0 ? void 0 : p.uuid) || "").trim() === uuid);
    return teams.some((t) => has(t.coaches, me) && has(t.trainees, person));
};
const inReach = (scope, person) => {
    if (!scope)
        return false;
    if (scope.level === "company")
        return true;
    if (person.uuid === scope.user_uuid)
        return true;
    if ((scope.user_uuids || []).includes(person.uuid))
        return true;
    return !!person.extension && (scope.extensions || []).includes(person.extension);
};
/** { read, write, why } for this caller and person. */
const access = async (tenantDbName, sequelize, caller, person, authUser) => {
    if (WRITER_ROLES.includes(caller.role)) {
        const scope = await (0, reportScope_1.resolveReportScope)(tenantDbName, authUser, {});
        if (inReach(scope, person))
            return { read: true, write: true, why: "reach" };
    }
    if (await coachesPerson(sequelize, caller.uuid, person.uuid))
        return { read: true, write: true, why: "coach" };
    if (caller.uuid === person.uuid)
        return { read: true, write: false, why: "own" };
    return { read: false, write: false, why: "none" };
};
const cleanNote = (value) => {
    if (typeof value !== "string")
        throw new CoachingError("note must be text.");
    const note = value.trim();
    if (!note)
        throw new CoachingError("note is required.");
    if (note.length > MAX_NOTE)
        throw new CoachingError(`note may be at most ${MAX_NOTE} characters.`);
    return note;
};
const cleanTags = (value) => {
    if (value === undefined || value === null)
        return [];
    if (!Array.isArray(value))
        throw new CoachingError("tags must be a list.");
    const out = Array.from(new Set(value.map((t) => (typeof t === "string" ? t.trim() : null))));
    if (out.some((t) => t === null))
        throw new CoachingError("tags must be text.");
    const tags = out.filter(Boolean);
    if (tags.length > MAX_TAGS)
        throw new CoachingError(`at most ${MAX_TAGS} tags.`);
    if (tags.some((t) => t.length > MAX_TAG))
        throw new CoachingError(`a tag may be at most ${MAX_TAG} characters.`);
    return tags;
};
const iso = (v) => (v ? moment_timezone_1.default.utc(v).toISOString() : null);
const rowOut = (r) => ({
    id: r.uuid,
    user_uuid: r.user_uuid,
    author_uuid: r.author_uuid,
    author_name: r.author_name || null,
    sipcall_id: r.sipcall_id || null,
    note: r.note,
    tags: asArray(r.tags).map(String),
    created_at: iso(r.created_at),
    updated_at: iso(r.updated_at),
    updated_by: r.updated_by || null,
    updated_by_name: r.updated_by_name || null,
});
const COLUMNS = "uuid, user_uuid, author_uuid, author_name, sipcall_id, note, tags, created_at, updated_at, updated_by, updated_by_name";
const noteById = async (sequelize, id) => {
    const key = String(id !== null && id !== void 0 ? id : "").trim();
    if (!UUID.test(key))
        throw new CoachingError("id must be a note's id.");
    const rows = await sequelize.query(`SELECT ${COLUMNS} FROM coaching_notes WHERE uuid = :id LIMIT 1`, { replacements: { id: key }, type: sequelize_1.QueryTypes.SELECT });
    if (!rows.length)
        throw new CoachingError("Note not found.", 404);
    return rows[0];
};
/* ------------------------------------------------------------------ handlers */
const list = async (tenantDbName, body, authUser) => {
    const caller = await callerOf(tenantDbName, authUser);
    const person = await personOf(caller.company, body === null || body === void 0 ? void 0 : body.user_uuid);
    const sequelize = await ensureTable(tenantDbName);
    const may = await access(tenantDbName, sequelize, caller, person, authUser);
    if (!may.read)
        throw new CoachingError("Not allowed to read this person's coaching notes.", 403);
    let range = null;
    if ((body === null || body === void 0 ? void 0 : body.from) || (body === null || body === void 0 ? void 0 : body.to))
        range = (0, callReports_1.planRange)({ from: body.from || body.to, to: body.to || body.from, tz: body.tz || body.timezone });
    const where = range ? " AND created_at BETWEEN :f AND :t" : "";
    const repl = Object.assign({ u: person.uuid }, range ? { f: range.utcFrom, t: range.utcTo } : {});
    const [rows, count] = await Promise.all([
        sequelize.query(`SELECT ${COLUMNS} FROM coaching_notes WHERE user_uuid = :u${where} ORDER BY created_at DESC, id DESC LIMIT ${MAX_ROWS}`, { replacements: repl, type: sequelize_1.QueryTypes.SELECT }),
        sequelize.query(`SELECT COUNT(*) AS n FROM coaching_notes WHERE user_uuid = :u${where}`, { replacements: repl, type: sequelize_1.QueryTypes.SELECT }),
    ]);
    return {
        user_uuid: person.uuid,
        access: { write: may.write, as: may.why },
        range: range ? { from: range.from, to: range.to, tz: range.tz } : null,
        total: Number(count && count[0] && count[0].n) || 0,
        rows: rows.map(rowOut),
    };
};
const create = async (tenantDbName, body, authUser) => {
    const caller = await callerOf(tenantDbName, authUser);
    const person = await personOf(caller.company, body === null || body === void 0 ? void 0 : body.user_uuid);
    const note = cleanNote(body === null || body === void 0 ? void 0 : body.note);
    const tags = cleanTags(body === null || body === void 0 ? void 0 : body.tags);
    const rawCall = body === null || body === void 0 ? void 0 : body.sipcall_id;
    const sipcallId = rawCall === undefined || rawCall === null || rawCall === "" ? null : String(rawCall).trim();
    if (sipcallId !== null && !CALL_ID.test(sipcallId))
        throw new CoachingError("sipcall_id is not a call id.");
    const sequelize = await ensureTable(tenantDbName);
    const may = await access(tenantDbName, sequelize, caller, person, authUser);
    if (!may.write)
        throw new CoachingError("Not allowed to write coaching notes for this person.", 403);
    if (sipcallId !== null) {
        const hit = await sequelize.query(`SELECT 1 AS ok FROM call_history WHERE sipcall_id = :id AND is_deleted = 'N' AND ${(0, reportScope_1.participantSql)(sequelize, [person.extension])} LIMIT 1`, { replacements: { id: sipcallId }, type: sequelize_1.QueryTypes.SELECT });
        if (!hit.length)
            throw new CoachingError("That call is not one of this person's calls.");
    }
    const uuid = (0, crypto_1.randomUUID)();
    await sequelize.query("INSERT INTO coaching_notes (uuid, user_uuid, author_uuid, author_name, sipcall_id, note, tags) VALUES (:uuid, :u, :a, :an, :s, :n, :t)", { replacements: { uuid, u: person.uuid, a: caller.uuid, an: caller.name, s: sipcallId, n: note, t: JSON.stringify(tags) } });
    return { row: rowOut(await noteById(sequelize, uuid)) };
};
const mayChange = (caller, row) => caller.role === "ADMIN" || String(row.author_uuid) === caller.uuid;
const update = async (tenantDbName, body, authUser) => {
    const caller = await callerOf(tenantDbName, authUser);
    const sequelize = await ensureTable(tenantDbName);
    const row = await noteById(sequelize, body === null || body === void 0 ? void 0 : body.id);
    if (!mayChange(caller, row))
        throw new CoachingError("Only the note's author or the account owner may change it.", 403);
    const note = cleanNote(body === null || body === void 0 ? void 0 : body.note);
    const keepTags = (body === null || body === void 0 ? void 0 : body.tags) === undefined;
    const tags = keepTags ? null : cleanTags(body.tags);
    await sequelize.query(`UPDATE coaching_notes SET note = :n${keepTags ? "" : ", tags = :t"}, updated_by = :b, updated_by_name = :bn WHERE uuid = :id`, { replacements: { n: note, t: JSON.stringify(tags || []), b: caller.uuid, bn: caller.name, id: row.uuid } });
    return { row: rowOut(await noteById(sequelize, row.uuid)) };
};
const remove = async (tenantDbName, body, authUser) => {
    const caller = await callerOf(tenantDbName, authUser);
    const sequelize = await ensureTable(tenantDbName);
    const row = await noteById(sequelize, body === null || body === void 0 ? void 0 : body.id);
    if (!mayChange(caller, row))
        throw new CoachingError("Only the note's author or the account owner may delete it.", 403);
    await sequelize.query("DELETE FROM coaching_notes WHERE uuid = :id", { replacements: { id: row.uuid } });
    return { deleted: row.uuid };
};
exports.NOTES = { list, create, update, delete: remove };
