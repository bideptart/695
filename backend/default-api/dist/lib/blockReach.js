"use strict";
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
exports.reachAllows = exports.blockReachFor = exports.computeReach = exports.lineFromDid = void 0;
/* Who may block a caller for which numbers.
 *
 * The reference products derive it from the role: a person blocks for the
 * numbers that ring them; whoever runs a shared line (a department's number)
 * blocks for that line; the account owner blocks for the whole company. Our
 * admin-scope rule (helpers/adminScope.ts, the 9 Sep 2026 decision) already
 * says which locations and departments each role reaches, so a person's
 * blocking reach is simply the company's numbers inside that scope:
 *
 *   ADMIN        every number, and "the whole company" as a line of its own
 *   MANAGER      the numbers at the locations they reach (stored scope, or
 *                their own location); a stored company scope = the owner's reach
 *   SUB-ADMIN    the numbers routed to the departments they run
 *   SUPERVISOR   the numbers routed to the departments they belong to
 *   AGENT        their own numbers, which the personal line already covers
 *
 * Fails closed: an unreadable scope or list reaches nothing beyond the
 * person's own line, and the message says so.
 */
const DIDNumber_1 = __importDefault(require("../models/DIDNumber"));
const User_1 = __importDefault(require("../models/User"));
const TenantApiService_1 = require("../services/TenantApiService");
const digitsOf = (value) => String(value !== null && value !== void 0 ? value : "").replace(/\D/g, "");
const GROUP_ROUTE_TYPES = new Set(["GROUP", "DEPARTMENT", "RING_GROUP", "RINGGROUP", "RING GROUP"]);
const parseJson = (value) => {
    if (typeof value === "string") {
        try {
            return JSON.parse(value);
        }
        catch (_a) {
            return null;
        }
    }
    return value !== null && value !== void 0 ? value : null;
};
/** One number of the company as a reach line, from its did_numbers row. */
const lineFromDid = (row) => {
    var _a, _b;
    const actions = parseJson(row === null || row === void 0 ? void 0 : row.forward_call_actions) || {};
    const bh = ((_a = actions === null || actions === void 0 ? void 0 : actions.call_handling) === null || _a === void 0 ? void 0 : _a.business_hours) || {};
    return {
        number: String((row === null || row === void 0 ? void 0 : row.did_number) || ""),
        label: String((row === null || row === void 0 ? void 0 : row.label) || (row === null || row === void 0 ? void 0 : row.did_name) || (bh === null || bh === void 0 ? void 0 : bh.label) || "").trim(),
        site_uuid: (row === null || row === void 0 ? void 0 : row.site_uuid) ? String(row.site_uuid) : null,
        user_uuid: (row === null || row === void 0 ? void 0 : row.user_uuid) ? String(row.user_uuid) : null,
        route: String((bh === null || bh === void 0 ? void 0 : bh.type) || "").toUpperCase(),
        route_value: String((_b = bh === null || bh === void 0 ? void 0 : bh.value) !== null && _b !== void 0 ? _b : ""),
    };
};
exports.lineFromDid = lineFromDid;
/** The pure rule, so it can be proved without a database. */
const computeReach = (input) => {
    const role = String(input.role || "").toUpperCase();
    const stored = input.stored_scope || null;
    const dids = input.dids || [];
    if (role === "ADMIN") {
        return { role, level: "company", lines: dids, message: "You can block a caller for the whole company, or for any of its numbers." };
    }
    if (role === "MANAGER") {
        if ((stored === null || stored === void 0 ? void 0 : stored.level) === "company") {
            return { role, level: "company", lines: dids, message: "You can block a caller for the whole company, or for any of its numbers." };
        }
        const sites = (stored === null || stored === void 0 ? void 0 : stored.level) === "location" && Array.isArray(stored.location_uuids) && stored.location_uuids.length
            ? stored.location_uuids.map(String)
            : input.site_uuid ? [String(input.site_uuid)] : [];
        const lines = dids.filter((line) => line.site_uuid && sites.includes(line.site_uuid));
        return { role, level: "lines", lines, message: lines.length ? "You can block a caller for the numbers at your location, or for your own numbers." : "You can block a caller for your own numbers. Your location has no numbers to block on." };
    }
    if (role === "SUB-ADMIN" || role === "SUPERVISOR") {
        const groups = role === "SUB-ADMIN"
            ? ((stored === null || stored === void 0 ? void 0 : stored.level) === "group" && Array.isArray(stored.group_uuids) && stored.group_uuids.length ? stored.group_uuids.map(String) : input.managed_group_uuids || [])
            : input.member_group_uuids || [];
        const lines = dids.filter((line) => GROUP_ROUTE_TYPES.has(line.route) && groups.includes(line.route_value));
        const who = role === "SUB-ADMIN" ? "the departments you run" : "your departments";
        return { role, level: "lines", lines, message: lines.length ? `You can block a caller for the lines of ${who}, or for your own numbers.` : `You can block a caller for your own numbers. No number rings ${who} yet.` };
    }
    const own = dids.filter((line) => line.user_uuid && line.user_uuid === input.own_uuid);
    return { role: role || "AGENT", level: "own", lines: own, message: "You can block a caller for your own numbers. Ask an admin to block one for the company." };
};
exports.computeReach = computeReach;
/** The reach of the signed-in person, from their row, the numbers and the departments. */
const blockReachFor = (auth) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c;
    const company_uuid = String((auth === null || auth === void 0 ? void 0 : auth.company_uuid) || "");
    const own_uuid = String((auth === null || auth === void 0 ? void 0 : auth.uuid) || "");
    const role = String((auth === null || auth === void 0 ? void 0 : auth.role) || "").toUpperCase();
    let stored_scope = null;
    let site_uuid = (auth === null || auth === void 0 ? void 0 : auth.site_uuid) ? String(auth.site_uuid) : null;
    let dids = [];
    let managed = [];
    let members = [];
    try {
        const row = yield User_1.default.findOne({ where: { uuid: own_uuid, company_uuid }, attributes: ["site_uuid", "settings"], paranoid: false, raw: true });
        const settings = parseJson(row === null || row === void 0 ? void 0 : row.settings);
        /* MCM_ADMIN_SCOPE_HARDENING_V1: the same trusted reading as every other scope check. */
        stored_scope = require("../helpers/adminScope").scopeFromSettings(settings);
        if (row === null || row === void 0 ? void 0 : row.site_uuid)
            site_uuid = String(row.site_uuid);
    }
    catch (error) {
        console.warn("[BLOCK_REACH] person row unreadable:", (error === null || error === void 0 ? void 0 : error.message) || error);
    }
    try {
        const rows = yield DIDNumber_1.default.findAll({ where: { company_uuid, status: "A" }, attributes: ["did_number", "user_uuid", "site_uuid", "forward_call_actions"], raw: true });
        dids = rows.map(exports.lineFromDid).filter((line) => line.number);
    }
    catch (error) {
        console.warn("[BLOCK_REACH] numbers unreadable:", (error === null || error === void 0 ? void 0 : error.message) || error);
    }
    if (role === "SUB-ADMIN" || role === "SUPERVISOR") {
        try {
            const response = yield TenantApiService_1.TenantApiService.callTenantApi(String((auth === null || auth === void 0 ? void 0 : auth.db_name) || ""), "department/listing", "POST", { page: 1, limit: 200 }, auth);
            const rows = ((_c = (_b = (_a = response === null || response === void 0 ? void 0 : response.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) === null || _c === void 0 ? void 0 : _c.rows) || [];
            for (const group of rows) {
                const uuid = String((group === null || group === void 0 ? void 0 : group.uuid) || "");
                if (!uuid)
                    continue;
                const manager = parseJson(group === null || group === void 0 ? void 0 : group.manager);
                if (String((manager === null || manager === void 0 ? void 0 : manager.user_uuid) || "") === own_uuid)
                    managed.push(uuid);
                const list = parseJson(group === null || group === void 0 ? void 0 : group.members);
                if (Array.isArray(list) && list.some((m) => { var _a, _b; return String((_b = (_a = m === null || m === void 0 ? void 0 : m.user_uuid) !== null && _a !== void 0 ? _a : m === null || m === void 0 ? void 0 : m.uuid) !== null && _b !== void 0 ? _b : "") === own_uuid; }))
                    members.push(uuid);
            }
        }
        catch (error) {
            console.warn("[BLOCK_REACH] departments unreadable:", (error === null || error === void 0 ? void 0 : error.message) || error);
        }
    }
    return (0, exports.computeReach)({ role, own_uuid, stored_scope, site_uuid, managed_group_uuids: managed, member_group_uuids: members, dids });
});
exports.blockReachFor = blockReachFor;
/** Whether this reach allows a block on `line` for `dids`. */
const reachAllows = (reach, line, dids) => {
    if (line === "company") {
        if (reach.level === "company")
            return { ok: true };
        return { ok: false, message: `Only the account owner can block a caller for the whole company. ${reach.message}` };
    }
    if (line === "shared") {
        const wanted = (Array.isArray(dids) ? dids : []).map(digitsOf).filter(Boolean);
        if (!wanted.length)
            return { ok: false, message: "Choose at least one line to block this number on." };
        const allowed = new Set(reach.lines.map((l) => digitsOf(l.number)));
        const outside = wanted.filter((d) => !allowed.has(d));
        if (outside.length)
            return { ok: false, message: `You cannot block for +${outside.join(", +")}. ${reach.message}` };
        return { ok: true };
    }
    return { ok: true };
};
exports.reachAllows = reachAllows;
