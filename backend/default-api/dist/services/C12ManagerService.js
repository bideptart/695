"use strict";
/* Who a person reports to.
 *
 * WHY THIS IS NOT A FIELD ON /api/user/update
 *
 * `UserController.update` destructures a fixed list - first_name, last_name,
 * profile, job_title, settings, greetings, caller_id, role_uuid,
 * custom_role_uuid, call_forwarding - builds an object from it and REPLACES
 * the record. Eight other callers share that route. Widening the list means
 * every one of them can now write manager_uuid, including the ones that send a
 * whole person object back and would blank it by omission. `obj["profile"] =
 * profile ?? null` in that same handler is what that looks like when it goes
 * wrong: a caller that does not send a profile erases one.
 *
 * So the manager gets its own endpoint, PUT /api/user/:uuid/manager, whose
 * body is one field. Nothing else on the person can move through it, and
 * nothing that moves through /api/user/update can touch the manager.
 *
 * THE RULES ARE NOT HERE. lib/c12/managerLine.ts is a byte-identical twin of
 * src/lib/manager-line.ts in the frontend repository: same company, no self,
 * no cycle of any length, a suspended manager refused. This file reads the
 * company's people, asks that module, and writes one column.
 *
 * REMOVING A MANAGER NEVER REMOVES THEIR REPORTS. `orphanedReports` returns the
 * REPORTS, and the only thing done with them is to null one column. Anything
 * that cascaded from here would delete a team because their boss left.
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
exports.peopleOf = peopleOf;
exports.peopleWithSites = peopleWithSites;
exports.setManager = setManager;
exports.groupsFor = groupsFor;
exports.releaseReports = releaseReports;
exports.searchManagers = searchManagers;
const database_1 = require("../config/database");
const User_1 = __importDefault(require("../models/User"));
const managerLine_1 = require("../lib/c12/managerLine");
const nameOf = (row) => { var _a; return [row === null || row === void 0 ? void 0 : row.first_name, row === null || row === void 0 ? void 0 : row.last_name].filter(Boolean).join(" ").trim() || String((_a = row === null || row === void 0 ? void 0 : row.email) !== null && _a !== void 0 ? _a : "somebody"); };
/** Everybody in the company, in the shape the decision module wants. */
function peopleOf(company_uuid, transaction) {
    return __awaiter(this, void 0, void 0, function* () {
        const rows = yield User_1.default.findAll({
            where: { company_uuid },
            attributes: ["uuid", "first_name", "last_name", "email", "status", "company_uuid", "manager_uuid", "site_uuid"],
            raw: true,
            transaction,
        });
        return rows.map((row) => {
            var _a, _b, _c;
            return ({
                uuid: row.uuid,
                name: nameOf(row),
                manager_uuid: (_a = row.manager_uuid) !== null && _a !== void 0 ? _a : null,
                company_uuid: (_b = row.company_uuid) !== null && _b !== void 0 ? _b : null,
                status: (_c = row.status) !== null && _c !== void 0 ? _c : null,
            });
        });
    });
}
/** The same rows with site_uuid kept, which the scope check needs. */
function peopleWithSites(company_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        const rows = yield User_1.default.findAll({
            where: { company_uuid },
            attributes: ["uuid", "first_name", "last_name", "email", "status", "company_uuid", "manager_uuid", "site_uuid"],
            raw: true,
        });
        return rows.map((row) => {
            var _a, _b, _c, _d;
            return ({
                uuid: row.uuid,
                name: nameOf(row),
                manager_uuid: (_a = row.manager_uuid) !== null && _a !== void 0 ? _a : null,
                company_uuid: (_b = row.company_uuid) !== null && _b !== void 0 ? _b : null,
                status: (_c = row.status) !== null && _c !== void 0 ? _c : null,
                site_uuid: (_d = row.site_uuid) !== null && _d !== void 0 ? _d : null,
            });
        });
    });
}
/**
 * Set or clear one person's manager.
 *
 * The read and the write are in one transaction so a cycle cannot be built by
 * two requests closing a loop from both ends at once: A -> B and B -> A
 * arriving together would each pass a check taken before the other's write.
 */
function setManager(company_uuid, person_uuid, manager_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        return database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const people = yield peopleOf(company_uuid, transaction);
            const person = people.find((entry) => entry.uuid === person_uuid);
            if (!person) {
                return { ok: false, code: "NOT_FOUND", message: "That person is not in this company." };
            }
            const wanted = manager_uuid ? String(manager_uuid).trim() : null;
            const verdict = (0, managerLine_1.checkManager)(person, wanted, people);
            if (!verdict.ok)
                return verdict;
            yield User_1.default.update({ manager_uuid: wanted }, { where: { uuid: person_uuid, company_uuid }, transaction });
            const manager = wanted ? people.find((entry) => entry.uuid === wanted) : undefined;
            return { ok: true, manager_uuid: wanted, manager_name: (_a = manager === null || manager === void 0 ? void 0 : manager.name) !== null && _a !== void 0 ? _a : null };
        }));
    });
}
/**
 * The people list grouped by manager, with the Unassigned bucket.
 *
 * The bucket is the whole point: a grouping built by walking managers never
 * produces a group for people who have none, so they vanish from a list that
 * says it shows everybody.
 */
function groupsFor(company_uuid) {
    return __awaiter(this, void 0, void 0, function* () {
        const people = yield peopleOf(company_uuid);
        const groups = (0, managerLine_1.groupByManager)(people);
        const listed = groups.reduce((sum, group) => sum + group.people.length, 0);
        /* If these ever differ, somebody has been dropped from a list that claims
           to be everybody. Loud, because silence here is the failure. */
        if (listed !== people.length) {
            console.error(`[c12 manager] grouping lost ${people.length - listed} of ${people.length} people in ${company_uuid}`);
        }
        return { groups, unassigned_label: managerLine_1.UNASSIGNED_LABEL, total: people.length };
    });
}
/**
 * Somebody is leaving or being suspended: clear them off their reports, and
 * leave the reports alone otherwise.
 *
 * Called from the delete and suspend paths. It returns how many people were
 * touched so the caller can say "3 people now report to nobody" rather than
 * changing three records silently.
 */
function releaseReports(company_uuid, gone_uuid, transaction) {
    return __awaiter(this, void 0, void 0, function* () {
        const people = yield peopleOf(company_uuid, transaction);
        const reports = (0, managerLine_1.orphanedReports)(gone_uuid, people);
        if (!reports.length)
            return { released: 0, names: [] };
        yield User_1.default.update({ manager_uuid: null }, { where: { company_uuid, manager_uuid: gone_uuid }, transaction });
        return { released: reports.length, names: reports.map((person) => person.name) };
    });
}
/**
 * Who a manager picker may offer for ONE person, narrowed by what was typed.
 *
 * The picker never loads the company's people list: a company with 4000 people
 * would ship 4000 rows to draw one field. It searches, the server answers, and
 * the answer is already filtered by `eligibleManagers` - same company, usable,
 * not the person, no loop - so the list cannot offer something the save then
 * refuses. The save re-checks anyway: a picker is a convenience, never a guard.
 *
 * The person's CURRENT manager is always included even when the term does not
 * match them, because a field that cannot show its own value is a field that
 * looks empty when it is not.
 */
function searchManagers(company_uuid_1, person_uuid_1, term_1) {
    return __awaiter(this, arguments, void 0, function* (company_uuid, person_uuid, term, limit = 20) {
        var _a;
        const rows = yield User_1.default.findAll({
            where: { company_uuid },
            attributes: ["uuid", "first_name", "last_name", "email", "status", "company_uuid", "manager_uuid"],
            raw: true,
        });
        const people = rows.map((row) => {
            var _a, _b, _c;
            return ({
                uuid: row.uuid,
                name: nameOf(row),
                manager_uuid: (_a = row.manager_uuid) !== null && _a !== void 0 ? _a : null,
                company_uuid: (_b = row.company_uuid) !== null && _b !== void 0 ? _b : null,
                status: (_c = row.status) !== null && _c !== void 0 ? _c : null,
            });
        });
        const emails = new Map(rows.map((row) => { var _a; return [row.uuid, (_a = row.email) !== null && _a !== void 0 ? _a : null]; }));
        const person = people.find((entry) => entry.uuid === person_uuid);
        if (!person)
            return { candidates: [], total: 0, truncated: false };
        const currentUuid = (_a = person.manager_uuid) !== null && _a !== void 0 ? _a : null;
        const needle = String(term !== null && term !== void 0 ? term : "").trim().toLowerCase();
        const matches = (entry) => {
            var _a;
            return !needle
                || entry.name.toLowerCase().includes(needle)
                || String((_a = emails.get(entry.uuid)) !== null && _a !== void 0 ? _a : "").toLowerCase().includes(needle);
        };
        const eligible = (0, managerLine_1.eligibleManagers)(person, people).filter(matches);
        /* The current manager first, then by name, so the field's own value is
           never below the fold of a truncated list. */
        eligible.sort((a, b) => {
            if (a.uuid === currentUuid)
                return -1;
            if (b.uuid === currentUuid)
                return 1;
            return a.name.localeCompare(b.name);
        });
        const capped = Math.max(1, Math.min(Number(limit) || 20, 50));
        return {
            candidates: eligible.slice(0, capped).map((entry) => {
                var _a, _b;
                return ({
                    uuid: entry.uuid,
                    name: entry.name,
                    email: (_a = emails.get(entry.uuid)) !== null && _a !== void 0 ? _a : null,
                    status: (_b = entry.status) !== null && _b !== void 0 ? _b : null,
                    is_current: entry.uuid === currentUuid,
                });
            }),
            total: eligible.length,
            truncated: eligible.length > capped,
        };
    });
}
exports.default = { peopleOf, peopleWithSites, setManager, groupsFor, releaseReports, searchManagers };
