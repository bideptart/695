"use strict";
/* What happens on the switch and in the queues when a person is removed.
 *
 * Removal is `User.destroy({ where: { uuid, company_uuid }, transaction })` in
 * UserController.deleteUser (a soft delete: users is paranoid). That
 * controller is off limits for this change, so the follow-ups hang off the
 * model instead: User.ts registers `afterBulkDestroy` -> this file. It fires
 * for every bulk destroy of users, wherever it is called from, which is what
 * we want: a removed person should always lose their phone and their queue
 * seats.
 *
 * Both follow-ups are best effort and run AFTER the transaction commits
 * (Sequelize's transaction.afterCommit), so a rolled-back removal kicks
 * nobody. They never throw into the delete.
 *
 *   1. RegistrationKickService.kickRegistration(extension, domain)
 *      - drop the phone's registration now rather than at its next REGISTER.
 *   2. QueueMembershipService.setMembership(..., "suspend", reason "removed")
 *      - mark them in every queue so the agent service stops offering them;
 *        the marker keeps a 72-hour restore exact. The purge (DeletedUserService)
 *        turns that into "remove" once the window closes.
 *
 * A destroy whose `where` names no single uuid (a whole-company wipe) is
 * logged and skipped: those paths delete the company's queues as well.
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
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
exports.targetFromWhere = targetFromWhere;
const database_1 = require("../config/database");
const RegistrationKickService_1 = __importStar(require("../services/RegistrationKickService"));
const QueueMembershipService_1 = __importDefault(require("../services/QueueMembershipService"));
/** The one person a `destroy({ where })` names, or null when it names none or many. Pure. */
function targetFromWhere(where) {
    if (!where || typeof where !== "object")
        return null;
    const uuid = where.uuid;
    if (typeof uuid !== "string" || !uuid.trim())
        return null;
    const company = where.company_uuid;
    return { uuid: uuid.trim(), company_uuid: typeof company === "string" && company.trim() ? company.trim() : null };
}
class PersonRemovalHooks {
    /** Sequelize `afterBulkDestroy` hook for the User model. Never throws. */
    static afterBulkDestroy(options) {
        try {
            if ((options === null || options === void 0 ? void 0 : options.hooks) === false)
                return;
            const target = targetFromWhere(options === null || options === void 0 ? void 0 : options.where);
            if (!target) {
                console.log("PersonRemovalHooks: bulk destroy without a single uuid - no phone kick, no queue change");
                return;
            }
            const run = () => {
                void PersonRemovalHooks.onRemoved(target).catch((error) => {
                    console.error("PersonRemovalHooks: follow-ups failed:", (error === null || error === void 0 ? void 0 : error.message) || error);
                });
            };
            const transaction = options === null || options === void 0 ? void 0 : options.transaction;
            if (transaction && typeof transaction.afterCommit === "function")
                transaction.afterCommit(run);
            else
                setImmediate(run);
        }
        catch (error) {
            console.error("PersonRemovalHooks: hook error:", (error === null || error === void 0 ? void 0 : error.message) || error);
        }
    }
    /** Look the removed row up (it is soft-deleted, so plain SQL) and run both follow-ups. */
    static onRemoved(target) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const [rows] = yield database_1.sequelize.query("SELECT u.uuid, u.company_uuid, u.extension, c.db_name FROM users u " +
                "LEFT JOIN companies c ON c.uuid = u.company_uuid WHERE u.uuid = :uuid" +
                (target.company_uuid ? " AND u.company_uuid = :company_uuid" : "") +
                " LIMIT 1", { replacements: { uuid: target.uuid, company_uuid: target.company_uuid } });
            const row = Array.isArray(rows) ? rows[0] : null;
            if (!row) {
                console.log(`PersonRemovalHooks: removed user ${target.uuid} not found for follow-ups`);
                return;
            }
            const company_uuid = String((_b = (_a = row.company_uuid) !== null && _a !== void 0 ? _a : target.company_uuid) !== null && _b !== void 0 ? _b : "");
            const domain = (0, RegistrationKickService_1.domainFromDbName)(row.db_name);
            const context = `(removed, company ${company_uuid})`;
            yield Promise.all([
                RegistrationKickService_1.default.kickRegistration(row.extension, domain, context),
                QueueMembershipService_1.default.setMembership(QueueMembershipService_1.default.systemActor(company_uuid, String((_c = row.db_name) !== null && _c !== void 0 ? _c : ""), domain), target.uuid, "suspend", { extension: row.extension, reason: "removed" }, context),
            ]);
        });
    }
}
exports.default = PersonRemovalHooks;
