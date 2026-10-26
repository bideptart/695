"use strict";
/* Person states: PENDING, ACTIVE, SUSPENDED, REMOVED.
 *
 * users.status ENUM('EXPIRED','ACTIVE','INACTIVE','PENDING') existed, but every
 * tenant-side creation wrote ACTIVE and no tenant screen or API ever changed
 * it, so "invited" and "suspended" did not exist as states a person could be
 * in. Setting INACTIVE by hand stopped the login (AuthController refuses any
 * status but ACTIVE; AuthMiddleware 403s every call) but the phone still
 * registered and rang.
 *
 * What a state means, as of 3 Sep 2026:
 *
 *   PENDING    invited, not yet accepted. Login and API refused (existing
 *              checks: anything but ACTIVE is refused). Phone refused once the
 *              switch patches in backend-patches/person-states are applied.
 *   ACTIVE     normal.
 *   SUSPENDED  an administrator switched them off. Login and API refused, every
 *              session destroyed the moment it is set (the same steps as
 *              logout "all"). Phone refused once the switch patches are
 *              applied. Reversible with one click.
 *   REMOVED    soft-deleted (deleted_at set). Restorable for 72 hours through
 *              services/DeletedUserService.ts. Derived, never stored in status.
 *
 * EXPIRED and INACTIVE stay in the column (platform-admin and expiry crons set
 * them on whole companies) and are shown as "Suspended" to the tenant, since
 * that is what they do to the person.
 *
 * The column is widened on first use (SUSPENDED added to the ENUM) because
 * the migrations in this repository are not reliably run on the live boxes.
 * The check costs one INFORMATION_SCHEMA read per process and is remembered;
 * a failed check is not remembered, so the next request tries again.
 *
 * Who may suspend whom is decided in helpers/roleGuard.ts on resolved system
 * roles, the same way removal is: an administrator, never yourself, never the
 * account owner.
 */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.STATUS_ENUM_VALUES = exports.PERSON_STATES = void 0;
exports.stateOf = stateOf;
exports.enumValues = enumValues;
exports.widenStatement = widenStatement;
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const User_1 = __importDefault(require("../models/User"));
const DeviceSecurityModel_1 = __importDefault(require("../models/DeviceSecurityModel"));
const QueueAgentModel_1 = __importDefault(require("../models/QueueAgentModel"));
const SocketApiService_1 = require("../services/SocketApiService");
const RoleResolverService_1 = __importDefault(require("../services/RoleResolverService"));
const roleGuard_1 = require("../helpers/roleGuard");
const removalRouting_1 = require("../helpers/removalRouting");
const RegistrationKickService_1 = __importDefault(require("../services/RegistrationKickService"));
const QueueMembershipService_1 = __importDefault(require("../services/QueueMembershipService"));
exports.PERSON_STATES = ["PENDING", "ACTIVE", "SUSPENDED", "REMOVED"];
/** The ENUM the column must hold. Same list as the migration of the same name. */
exports.STATUS_ENUM_VALUES = ["EXPIRED", "ACTIVE", "INACTIVE", "PENDING", "SUSPENDED"];
/** What a stored row is, in the four words the product uses. Pure. */
function stateOf(row) {
    var _a;
    if (!row)
        return "REMOVED";
    if (row.deleted_at)
        return "REMOVED";
    const status = String((_a = row.status) !== null && _a !== void 0 ? _a : "").trim().toUpperCase();
    if (status === "ACTIVE")
        return "ACTIVE";
    if (status === "PENDING")
        return "PENDING";
    /* SUSPENDED, and the two platform-side values that do the same thing. */
    return "SUSPENDED";
}
/** "enum('A','B')" -> ["A","B"]; anything else -> null. */
function enumValues(columnType) {
    const m = /^enum\((.*)\)$/i.exec(String(columnType !== null && columnType !== void 0 ? columnType : "").trim());
    if (!m)
        return null;
    return m[1].split(",").map((part) => part.trim().replace(/^'(.*)'$/, "$1").replace(/''/g, "'"));
}
/** The MODIFY that adds the missing values and keeps nullability and default. */
function widenStatement(column) {
    const current = enumValues(column.COLUMN_TYPE);
    if (!current)
        return null;
    const missing = exports.STATUS_ENUM_VALUES.filter((v) => !current.includes(v));
    if (!missing.length)
        return null;
    const list = current.concat(missing).map((v) => `'${v.replace(/'/g, "''")}'`).join(",");
    const nullable = String(column.IS_NULLABLE).toUpperCase() === "YES" ? "NULL" : "NOT NULL";
    const def = column.COLUMN_DEFAULT === null || column.COLUMN_DEFAULT === undefined
        ? nullable === "NULL" ? " DEFAULT NULL" : ""
        : ` DEFAULT '${String(column.COLUMN_DEFAULT).replace(/'/g, "''")}'`;
    return `ALTER TABLE \`users\` MODIFY COLUMN \`status\` ENUM(${list}) ${nullable}${def}`;
}
let columnChecked = false;
class PersonStateService {
    /** Make sure users.status can hold SUSPENDED. Once per process; a failure is retried next time. */
    static ensureStatusColumn() {
        return __awaiter(this, void 0, void 0, function* () {
            if (columnChecked)
                return;
            const [rows] = yield database_1.sequelize.query("SELECT COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT FROM INFORMATION_SCHEMA.COLUMNS " +
                "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'status'");
            const column = Array.isArray(rows) ? rows[0] : null;
            if (!column)
                throw new Error("users.status column not found");
            const sql = widenStatement(column);
            if (sql) {
                console.log(`PersonStateService: widening users.status - ${sql}`);
                yield database_1.sequelize.query(sql);
            }
            columnChecked = true;
        });
    }
    /** For tests and for a process that must re-check after a rollback. */
    static resetColumnCheck() {
        columnChecked = false;
    }
    /** One person's state, removed people included. Null when no such person in this company. */
    static stateOf(company_uuid, uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const row = yield User_1.default.findOne({
                where: { uuid, company_uuid },
                attributes: ["uuid", "status", "deleted_at"],
                paranoid: false,
                raw: true,
            });
            if (!row)
                return null;
            return this.toRow(row);
        });
    }
    /** Every person in the company: the live ones plus those removed within the window. */
    static statesForCompany(company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const cutoff = new Date(Date.now() - removalRouting_1.RESTORE_WINDOW_HOURS * 60 * 60 * 1000);
            const rows = yield User_1.default.findAll({
                where: {
                    company_uuid,
                    [sequelize_1.Op.or]: [{ deleted_at: null }, { deleted_at: { [sequelize_1.Op.gte]: cutoff } }],
                },
                attributes: ["uuid", "status", "deleted_at"],
                paranoid: false,
                raw: true,
            });
            return rows.map((row) => this.toRow(row));
        });
    }
    static toRow(row) {
        var _a, _b;
        const state = stateOf(row);
        const out = {
            uuid: String(row.uuid),
            state,
            status: (_a = row.status) !== null && _a !== void 0 ? _a : null,
            deleted_at: (_b = row.deleted_at) !== null && _b !== void 0 ? _b : null,
        };
        if (state === "REMOVED" && row.deleted_at) {
            out.restore_until = new Date(new Date(row.deleted_at).getTime() + removalRouting_1.RESTORE_WINDOW_HOURS * 60 * 60 * 1000);
        }
        return out;
    }
    /**
     * Switch a person off. Their sessions are destroyed the same way logout
     * "all" does it (AuthController.logOutUser with type "all" - a static on
     * the controller, so the steps are repeated here rather than the controller
     * imported into a service): tell the socket service, delete the sessions,
     * and mark them logged out of every queue.
     */
    static suspend(caller, uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const company_uuid = caller.company_uuid;
            const target = yield User_1.default.findOne({ where: { uuid, company_uuid } });
            if (!target)
                return { ok: false, status: 404, message: "Person not found." };
            const decision = (0, roleGuard_1.decidePersonSuspend)({
                caller: yield RoleResolverService_1.default.resolveCaller(caller),
                target: yield RoleResolverService_1.default.resolveIdentity(target, company_uuid),
            });
            if (!decision.ok)
                return { ok: false, status: decision.status, message: decision.message };
            const previous = stateOf(target);
            if (previous === "SUSPENDED" && String(target.status).toUpperCase() === "SUSPENDED") {
                return { ok: true, state: "SUSPENDED", previous, sessions_ended: 0, message: "That person is already suspended." };
            }
            yield this.ensureStatusColumn();
            yield User_1.default.update({ status: "SUSPENDED" }, { where: { uuid, company_uuid } });
            const sessions_ended = yield this.endAllSessions(uuid);
            const followups = yield this.afterSuspend(caller, target, `(suspended by ${caller.uuid})`);
            console.log(`PersonStateService: ${caller.uuid} suspended ${uuid} (company ${company_uuid}, was ${previous}, ${sessions_ended} session(s) ended, phone ${followups.phone_flushed ? "flushed" : "not flushed"}, ${followups.queues_touched} queue(s) marked)`);
            return Object.assign({ ok: true, state: "SUSPENDED", previous,
                sessions_ended, message: "Person suspended. They are signed out everywhere and cannot sign in." }, followups);
        });
    }
    /** Switch a person back on: SUSPENDED (or PENDING, INACTIVE) -> ACTIVE. */
    static reactivate(caller, uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const company_uuid = caller.company_uuid;
            const decision = (0, roleGuard_1.decideAdminAction)({ caller: yield RoleResolverService_1.default.resolveCaller(caller) });
            if (!decision.ok)
                return { ok: false, status: decision.status, message: decision.message };
            const target = yield User_1.default.findOne({ where: { uuid, company_uuid }, paranoid: false });
            if (!target)
                return { ok: false, status: 404, message: "Person not found." };
            if (target.deleted_at) {
                return { ok: false, status: 409, message: "That person was removed. Restore them from the Removed tab instead." };
            }
            const previous = stateOf(target);
            if (previous === "ACTIVE") {
                return { ok: true, state: "ACTIVE", previous, sessions_ended: 0, message: "That person is already active." };
            }
            if (String(target.status).toUpperCase() === "EXPIRED") {
                return {
                    ok: false,
                    status: 409,
                    message: "That account expired with the company plan. Renew the plan to bring people back.",
                };
            }
            yield this.ensureStatusColumn();
            yield User_1.default.update({ status: "ACTIVE" }, { where: { uuid, company_uuid } });
            /* Best effort: restore their queue seats exactly as they were marked. */
            const membership = yield QueueMembershipService_1.default.setMembership(caller, uuid, "restore", { extension: target.extension }, `(reactivated by ${caller.uuid})`);
            console.log(`PersonStateService: ${caller.uuid} reactivated ${uuid} (company ${company_uuid}, was ${previous}, ${membership.queues_touched} queue(s) restored)`);
            return {
                ok: true,
                state: "ACTIVE",
                previous,
                sessions_ended: 0,
                message: "Person reactivated. They can sign in again.",
                queues_touched: membership.queues_touched,
            };
        });
    }
    /**
     * After the row says SUSPENDED and the sessions are gone: drop the phone's
     * registration off the switch and take them out of every queue's agent
     * list. Both best effort, both capped at 3 s, run side by side, never
     * thrown. The person is suspended whatever these return.
     */
    static afterSuspend(caller, target, context) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const [kick, membership] = yield Promise.all([
                RegistrationKickService_1.default.kickRegistration(target === null || target === void 0 ? void 0 : target.extension, caller.domain, context),
                QueueMembershipService_1.default.setMembership(caller, String((_a = target === null || target === void 0 ? void 0 : target.uuid) !== null && _a !== void 0 ? _a : ""), "suspend", { extension: target === null || target === void 0 ? void 0 : target.extension, reason: "suspended" }, context),
            ]);
            return { phone_flushed: kick.ok, queues_touched: membership.queues_touched };
        });
    }
    /** The "all" branch of AuthController.logOutUser, step for step. Returns how many sessions went. */
    static endAllSessions(user_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const whereCond = { user_uuid };
            const sessions = yield DeviceSecurityModel_1.default.findAll({ where: whereCond });
            if (sessions.length) {
                try {
                    yield SocketApiService_1.SocketApiService.callSocketApi("publish-event", "POST", sessions);
                }
                catch (error) {
                    /* The sessions are still destroyed below; the socket just is not told. */
                    console.error("PersonStateService: socket publish-event failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
                }
            }
            yield DeviceSecurityModel_1.default.destroy({ where: whereCond });
            const escaped = user_uuid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const mcmDutyDone = yield require("./McmDutyAutoV1").signedOut(user_uuid); /*MCM_GATEWAY_DUTY_AGENTS_V1 MCM_DUTY_STATE_V1 (Analytics fix P6): every session ended - the duty rule, with a history row */
            if (!mcmDutyDone) /*MCM_GATEWAY_DUTY_AGENTS_V1: the old write only if the rule failed */
            try {
                yield QueueAgentModel_1.default.updateMany({
                    $or: [
                        { "user_detail.user_uuid": user_uuid },
                        { user_detail: { $type: "string", $regex: escaped } },
                    ],
                }, { $set: { status: "Logged Out", state: "Logged Out" } });
            }
            catch (error) {
                console.error("PersonStateService: queue agent logout failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
            }
            return sessions.length;
        });
    }
}
exports.default = PersonStateService;
