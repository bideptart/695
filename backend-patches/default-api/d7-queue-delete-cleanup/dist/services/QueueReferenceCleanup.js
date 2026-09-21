"use strict";
/* Emptying the routing slots that named a contact centre, before it goes.
 *
 * Deleting a queue used to clean up nothing at all: campaign-api's
 * `QueueRepository.delete` is a `findOneAndDelete` on the Mongo `queues`
 * collection and stops there. Everything that pointed at the queue was left
 * pointing at an id that no longer resolves.
 *
 * THE ORDER IS THE DESIGN. The references are emptied FIRST and the queue is
 * deleted LAST, and within the clean-up every store is READ before any store
 * is WRITTEN. Three different databases are involved -- the central MySQL, a
 * per-tenant MySQL schema and Mongo -- and there is no transaction that spans
 * them, so the honest goal is not atomicity but a failure that leaves a state
 * somebody can see and repair.
 *
 * WHAT THIS GUARANTEES
 *   - A read that fails aborts before anything is written, and the queue is
 *     still there. Nothing is lost and nothing dangles.
 *   - A write that fails aborts before the queue is deleted. The queue is
 *     still there, some slots that named it are now empty, and an admin can
 *     see both. Running the delete again finishes the job, because every step
 *     is idempotent: a slot that is already empty reports `changed: false`
 *     and is not written a second time.
 *   - The queue delete runs only after every clean-up write has succeeded, so
 *     "queue gone, references dangling" -- the state that exists on live data
 *     today -- cannot be produced by a mid-way failure.
 *
 * WHAT IT DOES NOT GUARANTEE
 *   - It is NOT atomic and cannot be. If the campaign-api delete fails after
 *     the clean-up succeeded, the queue survives with nothing pointing at it.
 *     That is visible (the queue is in the list, its number pool is empty) and
 *     repairable (delete it again, or point the numbers back).
 *   - It does not touch queue MEMBERSHIP -- Mongo `agents`, `tiers`,
 *     `queue_last_agents`. Those are seats, not routing, and 95 orphaned agent
 *     rows already exist on 104.194.8.181 from earlier deletes. A separate row.
 *   - It does not reach any store outside this company.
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
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.cleanUpQueueReferences = cleanUpQueueReferences;
const database_1 = require("../config/database");
const sequelize_1 = require("sequelize");
const QueueModel_1 = __importDefault(require("../models/QueueModel"));
const queueRemoval_1 = require("../helpers/queueRemoval");
const removalRouting = __importStar(require("../helpers/removalRouting"));
/* The LIVE compiled helper still exports only the old name. Either is taken,
   so a rename can never stop a delete. Same guard the D6 dist blocks use. */
const stripTargetFromNumberRouting = (_a = removalRouting.stripTargetFromNumberRouting) !== null && _a !== void 0 ? _a : removalRouting.stripExtensionFromNumberRouting;
/* The prefilter is a broad text match. The pure strip functions decide which
   slots actually name the queue; SQL only has to narrow the read. */
const NEEDLE = (queueId) => `%${queueId}%`;
function cleanUpQueueReferences(request_1) {
    return __awaiter(this, arguments, void 0, function* (request, deps = {}) {
        var _a, _b, _c, _d;
        const db = (_a = deps.sequelize) !== null && _a !== void 0 ? _a : database_1.sequelize;
        const queues = (_b = deps.QueueModel) !== null && _b !== void 0 ? _b : QueueModel_1.default;
        const report = (0, queueRemoval_1.emptyCleanupReport)();
        const queueId = String((_c = request === null || request === void 0 ? void 0 : request.queueId) !== null && _c !== void 0 ? _c : "").trim();
        const company_uuid = String((_d = request === null || request === void 0 ? void 0 : request.company_uuid) !== null && _d !== void 0 ? _d : "").trim();
        if (!queueId || !company_uuid)
            return report;
        const schema = request === null || request === void 0 ? void 0 : request.db_name;
        const tenantUsable = (0, queueRemoval_1.isSafeSchemaName)(schema);
        const writes = [];
        /* ---------- phase 1: read everything, write nothing ---------- */
        const numbers = yield db.query(`
            SELECT uuid, forward_call_actions
            FROM did_numbers
            WHERE company_uuid = :company_uuid
                AND deleted_at IS NULL
                AND forward_call_actions IS NOT NULL
                AND forward_call_actions <> ''
                AND CAST(forward_call_actions AS CHAR) LIKE :needle
        `, { replacements: { company_uuid, needle: NEEDLE(queueId) }, type: sequelize_1.QueryTypes.SELECT });
        for (const row of numbers) {
            const result = stripTargetFromNumberRouting(row.forward_call_actions, queueId);
            if (!result.changed)
                continue;
            const payload = JSON.stringify(result.value);
            writes.push({
                run: () => __awaiter(this, void 0, void 0, function* () {
                    yield db.query(`
                        UPDATE did_numbers
                        SET forward_call_actions = :forward_call_actions
                        WHERE uuid = :uuid AND company_uuid = :company_uuid AND deleted_at IS NULL
                    `, {
                        replacements: { uuid: row.uuid, company_uuid, forward_call_actions: payload },
                        type: sequelize_1.QueryTypes.UPDATE,
                    });
                }),
                note: () => report.numbers.push({ uuid: String(row.uuid), cleared: result.cleared }),
            });
        }
        if (tenantUsable) {
            /* The schema name is an identifier, so it cannot be bound. It comes
               from the signed-in company's own row and is checked against
               [A-Za-z0-9_] before it gets here.
    
               No `deleted_at IS NULL` here, unlike did_numbers: NONE of the 83
               tenant schemas on 104.194.8.181 has a deleted_at column on `ivrs`
               or on `ring_groups` (0 of 83, against a control of 83 schemas that
               have the tables and 1 for did_numbers.deleted_at). Menus and
               departments are hard-deleted, so there are no soft-deleted rows to
               leave alone -- and naming the column would make every clean-up
               throw. */
            const menus = yield db.query(`
                SELECT uuid, ivr_option, generic_keys, settings
                FROM \`${schema}\`.\`ivrs\`
                WHERE CAST(ivr_option AS CHAR) LIKE :needle
                    OR CAST(generic_keys AS CHAR) LIKE :needle
                    OR CAST(settings AS CHAR) LIKE :needle
            `, { replacements: { needle: NEEDLE(queueId) }, type: sequelize_1.QueryTypes.SELECT });
            for (const row of menus) {
                const result = (0, queueRemoval_1.stripTargetFromMenu)(row, queueId);
                if (!result.changed)
                    continue;
                const sets = result.changedColumns.map((column) => `\`${column}\` = :${column}`).join(", ");
                const values = { uuid: row.uuid };
                for (const column of result.changedColumns) {
                    values[column] = JSON.stringify(result[column]);
                }
                writes.push({
                    run: () => __awaiter(this, void 0, void 0, function* () {
                        yield db.query(`UPDATE \`${schema}\`.\`ivrs\` SET ${sets} WHERE uuid = :uuid`, { replacements: values, type: sequelize_1.QueryTypes.UPDATE });
                    }),
                    note: () => report.menus.push({ uuid: String(row.uuid), cleared: result.cleared }),
                });
            }
            const departments = yield db.query(`
                SELECT uuid, forward_call_actions
                FROM \`${schema}\`.\`ring_groups\`
                WHERE forward_call_actions IS NOT NULL
                    AND CAST(forward_call_actions AS CHAR) LIKE :needle
            `, { replacements: { needle: NEEDLE(queueId) }, type: sequelize_1.QueryTypes.SELECT });
            for (const row of departments) {
                const result = (0, queueRemoval_1.stripTargetFromDepartmentRouting)(row.forward_call_actions, queueId);
                if (!result.changed)
                    continue;
                const payload = JSON.stringify(result.value);
                writes.push({
                    run: () => __awaiter(this, void 0, void 0, function* () {
                        yield db.query(`
                            UPDATE \`${schema}\`.\`ring_groups\`
                            SET forward_call_actions = :forward_call_actions
                            WHERE uuid = :uuid
                        `, {
                            replacements: { uuid: row.uuid, forward_call_actions: payload },
                            type: sequelize_1.QueryTypes.UPDATE,
                        });
                    }),
                    note: () => report.departments.push({ uuid: String(row.uuid), cleared: result.cleared }),
                });
            }
        }
        /* Other contact centres in the same company. A queue's own record names
           its own id in several places by design, so it is excluded. */
        const otherQueues = yield queues
            .find({ company_uuid, _id: { $ne: queueId } })
            .select("_id settings")
            .lean();
        for (const row of Array.isArray(otherQueues) ? otherQueues : []) {
            const result = (0, queueRemoval_1.stripTargetFromQueueSettings)(row === null || row === void 0 ? void 0 : row.settings, queueId);
            if (!result.changed)
                continue;
            writes.push({
                run: () => __awaiter(this, void 0, void 0, function* () {
                    yield queues.updateOne({ _id: row._id }, { $set: { settings: result.value } });
                }),
                note: () => report.queues.push({ id: String(row._id), cleared: result.cleared }),
            });
        }
        /* ---------- phase 2: write ---------- */
        for (const write of writes) {
            yield write.run();
            write.note();
        }
        return report;
    });
}
