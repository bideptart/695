"use strict";
/* Removed people: the 72-hour window, the list, restore, and the purge.
 *
 * Removing a person is a soft delete (users is a paranoid model: deleted_at is
 * set, the row stays). That is unchanged. What was missing:
 *
 *   - nothing ever freed the e-mail: users.email is UNIQUE and the removed row
 *     kept it, so the address could never be used for a new person;
 *   - there was no way to see who was removed, or to bring them back.
 *
 * So: a removed person can be listed and restored for RESTORE_WINDOW_HOURS.
 * After that the row is purged - it stays for reports that join on it, but its
 * e-mail is rewritten to a tombstone and its phone cleared, which frees both.
 * The purge is lazy (run on the paths that care: add person, validate, list,
 * restore) so it needs no cron and is safe on a box that runs no crons.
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
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const User_1 = __importDefault(require("../models/User"));
const CompanyLicense_1 = __importDefault(require("../models/CompanyLicense"));
const Company_1 = __importDefault(require("../models/Company"));
const removalRouting_1 = require("../helpers/removalRouting");
const QueueMembershipService_1 = __importDefault(require("../services/QueueMembershipService"));
const RegistrationKickService_1 = require("../services/RegistrationKickService");
class DeletedUserService {
    /** Rewrite the e-mail and clear the phone of rows removed longer ago than the window. */
    static purgeExpired(company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const cutoff = new Date(Date.now() - removalRouting_1.RESTORE_WINDOW_HOURS * 60 * 60 * 1000);
            const rows = yield User_1.default.findAll({
                where: {
                    company_uuid,
                    deleted_at: { [sequelize_1.Op.ne]: null, [sequelize_1.Op.lt]: cutoff },
                },
                attributes: ["uuid", "email", "phone", "deleted_at"],
                paranoid: false,
                raw: true,
            });
            let purged = 0;
            /* Their queue seats go for good with the e-mail: a restore is no longer
               possible, so the suspended_member markers left by the removal are
               turned into removals. Best effort, one call per person. */
            const company = rows.length
                ? yield Company_1.default.findOne({ where: { uuid: company_uuid }, attributes: ["uuid", "db_name"], raw: true })
                : null;
            for (const row of rows) {
                if ((0, removalRouting_1.isTombstonedEmail)(row.email))
                    continue;
                if (company === null || company === void 0 ? void 0 : company.db_name) {
                    yield QueueMembershipService_1.default.setMembership(QueueMembershipService_1.default.systemActor(company_uuid, String(company.db_name), (0, RegistrationKickService_1.domainFromDbName)(company.db_name)), String(row.uuid), "remove", { reason: "purged" }, "(72-hour purge)");
                }
                const email = (0, removalRouting_1.tombstoneEmail)(String((_a = row.email) !== null && _a !== void 0 ? _a : ""), String(row.uuid));
                yield User_1.default.update({ email, phone: null, first_name: "Removed", last_name: "person", job_title: null, profile: null, caller_id: null }, { where: { uuid: row.uuid, company_uuid }, paranoid: false, hooks: false });
                console.log(`DeletedUserService: purged user ${row.uuid} (removed ${new Date(row.deleted_at).toISOString()}) - e-mail freed`);
                purged++;
            }
            return purged;
        });
    }
    /** The nightly job: every company with removed people past the window (People module, 10 Sep 2026). */
    static purgeEverywhere() {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const cutoff = new Date(Date.now() - removalRouting_1.RESTORE_WINDOW_HOURS * 60 * 60 * 1000);
            const rows = yield User_1.default.findAll({
                where: { deleted_at: { [sequelize_1.Op.ne]: null, [sequelize_1.Op.lt]: cutoff }, email: { [sequelize_1.Op.notLike]: "deleted+%" } },
                attributes: ["company_uuid"], group: ["company_uuid"], paranoid: false, raw: true,
            });
            let total = 0;
            for (const row of rows) {
                const company_uuid = String((_a = row === null || row === void 0 ? void 0 : row.company_uuid) !== null && _a !== void 0 ? _a : "").trim();
                if (!company_uuid)
                    continue;
                try {
                    total += yield this.purgeExpired(company_uuid);
                }
                catch (error) {
                    console.error(`DeletedUserService.purgeEverywhere: company ${company_uuid}:`, (error === null || error === void 0 ? void 0 : error.message) || error);
                }
            }
            console.log(`DeletedUserService: nightly purge anonymised ${total} removed people across ${rows.length} companies`);
            return total;
        });
    }
    /** People removed within the window, newest first. */
    static listDeleted(company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            yield this.purgeExpired(company_uuid);
            const cutoff = new Date(Date.now() - removalRouting_1.RESTORE_WINDOW_HOURS * 60 * 60 * 1000);
            const rows = yield User_1.default.findAll({
                where: {
                    company_uuid,
                    deleted_at: { [sequelize_1.Op.ne]: null, [sequelize_1.Op.gte]: cutoff },
                },
                attributes: [
                    "uuid", "first_name", "last_name", "email", "phone", "extension",
                    "role", "role_uuid", "custom_role_uuid", "site_uuid", "deleted_at",
                ],
                order: [["deleted_at", "DESC"]],
                paranoid: false,
                raw: true,
            });
            return rows
                .filter((row) => !(0, removalRouting_1.isTombstonedEmail)(row.email))
                .map((row) => (Object.assign(Object.assign({}, row), { restore_until: (0, removalRouting_1.restoreDeadline)(row.deleted_at) })));
        });
    }
    /**
     * Bring a removed person back. Restores the row, gives them a licence
     * (a free one if there is one, otherwise a new one if the plan has room).
     * Routing that was cleared when they were removed is NOT put back - it was
     * removed from other people's records, and there is no copy of it.
     */
    static restore(company_uuid, uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            yield this.purgeExpired(company_uuid);
            const row = yield User_1.default.findOne({
                where: { uuid, company_uuid },
                paranoid: false,
            });
            if (!row || !row.deleted_at) {
                return { ok: false, status: 404, message: "No removed person with that id was found." };
            }
            if ((0, removalRouting_1.isTombstonedEmail)(row.email) || !(0, removalRouting_1.isWithinRestoreWindow)(row.deleted_at)) {
                return { ok: false, status: 410, message: `That person was removed more than ${removalRouting_1.RESTORE_WINDOW_HOURS} hours ago and can no longer be restored. Add them again as a new person.` };
            }
            /* Their e-mail and extension are still theirs (the soft-deleted row kept
               both, and both are unique), so nothing else can have taken them. */
            const company = yield Company_1.default.findOne({ where: { uuid: company_uuid }, attributes: ["uuid", "licenses", "db_name"], raw: true });
            const activeUsers = yield User_1.default.count({ where: { company_uuid } });
            const licences = Number((_a = company === null || company === void 0 ? void 0 : company.licenses) !== null && _a !== void 0 ? _a : 0);
            const freeLicence = yield CompanyLicense_1.default.findOne({
                where: { company_uuid, user_uuid: null },
            });
            if (!freeLicence && activeUsers >= licences) {
                return {
                    ok: false,
                    status: 409,
                    message: `No free licence: ${activeUsers} of ${licences} in use. Buy a licence or remove somebody else first.`,
                };
            }
            const transaction = yield database_1.sequelize.transaction();
            try {
                yield row.restore({ transaction });
                let licence;
                if (freeLicence) {
                    yield freeLicence.update({ user_uuid: uuid, is_license_revoked: false }, { transaction });
                    licence = "reused";
                }
                else {
                    yield CompanyLicense_1.default.create({ user_uuid: uuid, company_uuid }, { transaction });
                    licence = "created";
                }
                yield transaction.commit();
                const restored = yield User_1.default.findOne({
                    where: { uuid, company_uuid },
                    attributes: ["uuid", "first_name", "last_name", "email", "extension", "role", "role_uuid", "custom_role_uuid", "status"],
                    raw: true,
                });
                /* Their queue seats come back with them, exactly as the removal marked
                   them (best effort; the log says how many). */
                const membership = yield QueueMembershipService_1.default.setMembership(QueueMembershipService_1.default.systemActor(company_uuid, String((_b = company === null || company === void 0 ? void 0 : company.db_name) !== null && _b !== void 0 ? _b : ""), (0, RegistrationKickService_1.domainFromDbName)(company === null || company === void 0 ? void 0 : company.db_name)), uuid, "restore", { extension: restored === null || restored === void 0 ? void 0 : restored.extension }, "(restored from Removed)");
                console.log(`DeletedUserService: restored user ${uuid} for company ${company_uuid} (licence ${licence}, ${membership.queues_touched} queue seat(s) restored)`);
                return { ok: true, user: restored, licence };
            }
            catch (error) {
                yield transaction.rollback();
                return { ok: false, status: 500, message: (error === null || error === void 0 ? void 0 : error.message) || "Restore failed" };
            }
        });
    }
}
exports.default = DeletedUserService;
