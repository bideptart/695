"use strict";
/*MCM_GATEWAY_ANALYTICS_V3 (20 Oct 2026) - whose AI call data a person may read.
 *
 * POST /api/ai/quality/report filtered only by company, so an agent's "My
 * scorecard" and every location / group admin read the whole company's AI
 * scores; /api/ai/call/recap, /recap/get and /recap/update let anyone in the
 * company generate, read or overwrite the recap of any call by its id.
 *
 * The reach is the call reports' (tenant-api helpers/reportScope.js, ported
 * here line for line so both read a person the same way), from the RESOLVED
 * system role (RoleResolverService; unresolved -> AGENT):
 *   ADMIN       the whole company
 *   MANAGER     a stored location / company scope (users.settings.admin_scope,
 *               written by the scope route), else their own site; no site -> own
 *   SUB-ADMIN   a stored group scope, else the ring groups they manage; none -> own
 *   SUPERVISOR  the ring groups they are a member of; none -> own
 *   anyone else own
 * then the call-log permission narrows a non-ADMIN to own when it is not "all"
 * (as the call list and the call reports do). The person is always in scope.
 *
 * AI quality rows are kept when their agent_uuid is a person in that reach
 * (agent_uuid = the call's agent since the v1 attribution fix; older rows the
 * person who opened the recap - kept as it is). The summary is computed over
 * the kept rows (AiQualityService.getQualityReport, 4th argument).
 * A recap is reachable when a leg of its call (xml_cdr_uuid, sipcall_id,
 * bridge_uuid or b_leg_uuid) is inside the reach - the tenant-api scope SQL.
 *
 * Fails closed: anything unreadable narrows to the person's own rows/calls.
 * Values reach SQL only as replacements or through sequelize.escape().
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
exports.callVisibleTo = exports.scopedQualityReport = exports.scopeSql = exports.resolveAiScope = exports.computeReach = exports.scopeFromSettings = exports.resolveCallLogScope = exports.MAX_SCOPE_PEOPLE = void 0;
const sequelize_1 = require("sequelize");
const database_1 = require("../../config/database");
const Company_1 = __importDefault(require("../../models/Company"));
const RoleResolverService_1 = __importDefault(require("../RoleResolverService"));
const AiQualityService_1 = require("./AiQualityService");
exports.MAX_SCOPE_PEOPLE = 2000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXT = /^[0-9A-Za-z*#+_.-]{1,32}$/;
const CALL_ID = /^[A-Za-z0-9._@:-]{1,100}$/;
const asObject = (value) => {
    if (typeof value === "string") {
        try {
            return asObject(JSON.parse(value));
        }
        catch (_e) {
            return null;
        }
    }
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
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
const cleanUuids = (list) => Array.from(new Set(asArray(list).map((v) => String(v !== null && v !== void 0 ? v : "").trim()).filter((v) => UUID.test(v))));
const cleanExt = (v) => { const s = String(v !== null && v !== void 0 ? v : "").trim(); return EXT.test(s) ? s : ""; };
const digits = (v) => String(v !== null && v !== void 0 ? v : "").replace(/\D/g, "");
const q = (sql, replacements, db) => (db || database_1.sequelize).query(sql, { replacements, type: sequelize_1.QueryTypes.SELECT });
/** tenant-api utils/callHistoryFilter.resolveCallLogScope, the same rule. */
const resolveCallLogScope = (permission, role) => {
    var _a, _b, _c, _d;
    let p = permission;
    if (typeof p === "string") {
        try {
            p = JSON.parse(p);
        }
        catch (_e) {
            p = null;
        }
    }
    const reports = (_a = p === null || p === void 0 ? void 0 : p.plan_features) === null || _a === void 0 ? void 0 : _a.reports;
    const crp = (_c = (_b = reports === null || reports === void 0 ? void 0 : reports.access) === null || _b === void 0 ? void 0 : _b.CALL_LOG) === null || _c === void 0 ? void 0 : _c.call_report_permission;
    const callReportPermission = crp !== null && crp !== void 0 ? crp : (_d = reports === null || reports === void 0 ? void 0 : reports.action) === null || _d === void 0 ? void 0 : _d.call_report_permission;
    if (role === "ADMIN")
        return "all";
    if (role === "AGENT")
        return "own";
    return (callReportPermission === null || callReportPermission === void 0 ? void 0 : callReportPermission.all) === true ? "all" : "own";
};
exports.resolveCallLogScope = resolveCallLogScope;
/** Only a scope the scope route wrote counts (granted_by + granted_at). */
const scopeFromSettings = (settings) => {
    const source = asObject(settings);
    const stored = source ? asObject(source.admin_scope) : null;
    if (!stored || !stored.granted_by || !stored.granted_at)
        return null;
    const level = String(stored.level || "").trim().toLowerCase();
    if (!["company", "location", "group"].includes(level))
        return null;
    return {
        level,
        location_uuids: level === "location" ? cleanUuids(stored.location_uuids) : [],
        group_uuids: level === "group" ? cleanUuids(stored.group_uuids) : [],
    };
};
exports.scopeFromSettings = scopeFromSettings;
/** The pure rule (tenant-api reportScope.computeReach). */
const computeReach = (input) => {
    const role = String(input.role || "").trim().toUpperCase();
    const stored = input.stored || null;
    if (role === "ADMIN")
        return { role, level: "company" };
    if (role === "MANAGER") {
        if ((stored === null || stored === void 0 ? void 0 : stored.level) === "company")
            return { role, level: "company" };
        const sites = (stored === null || stored === void 0 ? void 0 : stored.level) === "location" && stored.location_uuids.length
            ? stored.location_uuids
            : input.site_uuid && UUID.test(String(input.site_uuid)) ? [String(input.site_uuid)] : [];
        return sites.length ? { role, level: "location", site_uuids: sites } : { role, level: "own" };
    }
    if (role === "SUB-ADMIN") {
        const groups = (stored === null || stored === void 0 ? void 0 : stored.level) === "group" && stored.group_uuids.length ? stored.group_uuids : input.managed_group_uuids || [];
        return groups.length ? { role, level: "group", group_uuids: groups } : { role, level: "own" };
    }
    if (role === "SUPERVISOR") {
        const groups = input.member_group_uuids || [];
        return groups.length ? { role, level: "group", group_uuids: groups } : { role, level: "own" };
    }
    return { role: role || "AGENT", level: "own" };
};
exports.computeReach = computeReach;
const systemRoleOf = (auth) => __awaiter(void 0, void 0, void 0, function* () {
    if (!auth || ["guest", "aiBot"].includes(auth.type))
        return "AGENT";
    try {
        return String((yield RoleResolverService_1.default.resolveCaller(auth)).systemRole || "AGENT").toUpperCase();
    }
    catch (_e) {
        return "AGENT";
    }
});
const permissionOf = (userUuid) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const rows = yield q(`SELECT cr.permission AS custom_permission, r.permission AS role_permission
         FROM users u LEFT JOIN roles r ON r.uuid = u.role_uuid LEFT JOIN custom_roles cr ON cr.uuid = u.custom_role_uuid
         WHERE u.uuid = :uuid LIMIT 1`, { uuid: userUuid });
    const row = rows && rows[0];
    return row ? ((_a = row.custom_permission) !== null && _a !== void 0 ? _a : row.role_permission) : null;
});
const dbNameOf = (auth) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const direct = String((auth === null || auth === void 0 ? void 0 : auth.db_name) || "").trim();
    if (direct)
        return direct;
    const c = yield Company_1.default.findOne({ where: { uuid: auth === null || auth === void 0 ? void 0 : auth.company_uuid }, attributes: ["db_name"], raw: true });
    return String((_a = c === null || c === void 0 ? void 0 : c.db_name) !== null && _a !== void 0 ? _a : "").trim();
});
const withTenant = (dbName, fn) => __awaiter(void 0, void 0, void 0, function* () {
    if (!/^[A-Za-z0-9_]{1,64}$/.test(dbName))
        throw new Error("no company database");
    const conn = (0, database_1.tenantDb)(dbName);
    try {
        return yield fn(conn);
    }
    finally {
        try {
            yield conn.close();
        }
        catch (_e) { /* best effort */ }
    }
});
/**
 * The reach of the signed-in person: { role, level, user_uuid, company_uuid,
 * user_uuids (null = whole company), extensions, site_uuids, dids, group_uuids }.
 */
const resolveAiScope = (auth) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const role = yield systemRoleOf(auth);
    const userUuid = String((auth === null || auth === void 0 ? void 0 : auth.uuid) || "").trim();
    const companyUuid = String((auth === null || auth === void 0 ? void 0 : auth.company_uuid) || "").trim();
    let ownExt = cleanExt(auth === null || auth === void 0 ? void 0 : auth.extension);
    const base = { role, user_uuid: userUuid, company_uuid: companyUuid };
    const own = (note) => (Object.assign(Object.assign({}, base), { level: "own", user_uuids: userUuid ? [userUuid] : [], extensions: ownExt ? [ownExt] : [], note }));
    if (role === "ADMIN")
        return Object.assign(Object.assign({}, base), { level: "company", user_uuids: null });
    let stored = null, siteUuid = null;
    try {
        const rows = yield q("SELECT site_uuid, settings, extension FROM users WHERE uuid = :uuid AND company_uuid = :company LIMIT 1", { uuid: userUuid, company: companyUuid });
        const row = rows && rows[0];
        if (!row)
            return own("person row not found");
        stored = (0, exports.scopeFromSettings)(row.settings);
        siteUuid = row.site_uuid ? String(row.site_uuid) : null;
        if (!ownExt)
            ownExt = cleanExt(row.extension);
    }
    catch (error) {
        console.warn("[AI_SCOPE] person row unreadable:", (error === null || error === void 0 ? void 0 : error.message) || error);
        return own("person row unreadable");
    }
    try {
        const dbName = yield dbNameOf(auth);
        return yield withTenant(dbName, (tenant) => __awaiter(void 0, void 0, void 0, function* () {
            var _b;
            const managed = [], member = [];
            let groupRows = [];
            if (role === "SUB-ADMIN" || role === "SUPERVISOR") {
                groupRows = yield q("SELECT uuid, manager, members FROM ring_groups", {}, tenant);
                for (const g of groupRows || []) {
                    const uuid = String((g === null || g === void 0 ? void 0 : g.uuid) || "");
                    if (!UUID.test(uuid))
                        continue;
                    const manager = asObject(g.manager);
                    if (manager && String(manager.user_uuid || "") === userUuid)
                        managed.push(uuid);
                    if (asArray(g.members).some((m) => { var _c; return String((_c = m === null || m === void 0 ? void 0 : m.user_uuid) !== null && _c !== void 0 ? _c : m === null || m === void 0 ? void 0 : m.uuid) === userUuid; }))
                        member.push(uuid);
                }
            }
            let reach = (0, exports.computeReach)({ role, stored, site_uuid: siteUuid, managed_group_uuids: managed, member_group_uuids: member });
            if (reach.level !== "own" && (0, exports.resolveCallLogScope)(yield permissionOf(userUuid), role) === "own")
                reach = { role, level: "own" };
            if (reach.level === "own")
                return own();
            if (reach.level === "company")
                return Object.assign(Object.assign({}, base), { level: "company", user_uuids: null });
            if (reach.level === "location") {
                const people = yield q("SELECT uuid, extension FROM users WHERE company_uuid = :company AND site_uuid IN (:sites)", { company: companyUuid, sites: reach.site_uuids });
                const numbers = yield q("SELECT did_number FROM did_numbers WHERE company_uuid = :company AND site_uuid IN (:sites)", { company: companyUuid, sites: reach.site_uuids });
                const user_uuids = Array.from(new Set([userUuid, ...people.map((p) => String(p.uuid || ""))].filter(Boolean)));
                const extensions = Array.from(new Set([ownExt, ...people.map((p) => cleanExt(p.extension))].filter(Boolean)));
                if (user_uuids.length > exports.MAX_SCOPE_PEOPLE)
                    throw new Error(`${user_uuids.length} people in scope`);
                return Object.assign(Object.assign({}, base), { level: "location", user_uuids, extensions, site_uuids: reach.site_uuids, dids: Array.from(new Set(numbers.map((n) => digits(n.did_number)).filter((d) => d.length >= 5))) });
            }
            /* group: the members of those groups (by uuid, or by extension for an extension-only member) */
            const wanted = new Set(reach.group_uuids);
            const rows = groupRows.length ? groupRows.filter((g) => wanted.has(String(g.uuid))) : yield q("SELECT uuid, members FROM ring_groups WHERE uuid IN (:groups)", { groups: reach.group_uuids }, tenant);
            const memberUuids = new Set(), memberExts = new Set();
            for (const g of rows || [])
                for (const m of asArray(g.members)) {
                    const u = String((_b = m === null || m === void 0 ? void 0 : m.user_uuid) !== null && _b !== void 0 ? _b : "").trim();
                    if (UUID.test(u))
                        memberUuids.add(u);
                    else {
                        const e = cleanExt(m === null || m === void 0 ? void 0 : m.value);
                        if (e)
                            memberExts.add(e);
                    }
                }
            const byUuid = memberUuids.size ? yield q("SELECT uuid, extension FROM users WHERE company_uuid = :company AND uuid IN (:uuids)", { company: companyUuid, uuids: Array.from(memberUuids) }) : [];
            byUuid.forEach((p) => { const e = cleanExt(p.extension); if (e)
                memberExts.add(e); });
            const extOnly = Array.from(memberExts);
            const byExt = extOnly.length ? yield q("SELECT uuid FROM users WHERE company_uuid = :company AND extension IN (:exts)", { company: companyUuid, exts: extOnly }) : [];
            if (ownExt)
                memberExts.add(ownExt);
            const user_uuids = Array.from(new Set([userUuid, ...memberUuids, ...byExt.map((p) => String(p.uuid))].filter(Boolean)));
            if (user_uuids.length > exports.MAX_SCOPE_PEOPLE)
                throw new Error(`${user_uuids.length} people in scope`);
            return Object.assign(Object.assign({}, base), { level: "group", user_uuids, extensions: Array.from(memberExts), group_uuids: reach.group_uuids });
        }));
    }
    catch (error) {
        console.warn("[AI_SCOPE] scope lists unreadable, narrowing to own:", (error === null || error === void 0 ? void 0 : error.message) || error);
        return own("scope lists unreadable");
    }
});
exports.resolveAiScope = resolveAiScope;
/** tenant-api reportScope.scopeSql: the reach as one condition over call_history legs. */
const scopeSql = (sequelize, scope) => {
    if (!scope)
        return "1 = 0";
    if (scope.level === "company")
        return "1 = 1";
    const list = (scope.extensions || []).map(cleanExt).filter(Boolean);
    const parts = [];
    if (list.length) {
        const inList = list.map((e) => sequelize.escape(e)).join(", ");
        const members = list.map((e) => `FIND_IN_SET(${sequelize.escape(e)}, members) > 0`).join(" OR ");
        parts.push(`(extension IN (${inList}) OR destination_number IN (${inList}) OR forward_value IN (${inList}) OR ${members})`);
    }
    else
        parts.push("1 = 0");
    if (scope.level === "location") {
        if ((scope.site_uuids || []).length)
            parts.push(`site_uuid IN (${scope.site_uuids.map((s) => sequelize.escape(s)).join(", ")})`);
        if ((scope.dids || []).length) {
            const d = scope.dids.map((s) => sequelize.escape(s)).join(", ");
            parts.push(`REGEXP_REPLACE(COALESCE(caller_destination, ''), '[^0-9]', '') IN (${d})`);
            parts.push(`(direction = 'Outbound' AND REGEXP_REPLACE(COALESCE(caller_id_number, ''), '[^0-9]', '') IN (${d}))`);
        }
    }
    if (scope.level === "group" && (scope.group_uuids || []).length)
        parts.push(`(forward_type IN ('GROUP', 'DEPARTMENT') AND forward_value IN (${scope.group_uuids.map((g) => sequelize.escape(g)).join(", ")}))`);
    return `(${parts.join(" OR ")})`;
};
exports.scopeSql = scopeSql;
/** POST /api/ai/quality/report for this person: same answer shape, rows (and so the summary) in reach. */
const scopedQualityReport = (auth, from, to) => __awaiter(void 0, void 0, void 0, function* () {
    const companyUuid = String((auth === null || auth === void 0 ? void 0 : auth.company_uuid) || "").trim();
    const scope = yield (0, exports.resolveAiScope)(auth);
    return (0, AiQualityService_1.getQualityReport)(companyUuid, from, to, scope.level === "company" ? undefined : scope.user_uuids || []);
});
exports.scopedQualityReport = scopedQualityReport;
/** May this person generate / read / edit the recap of this call? */
const callVisibleTo = (auth, callUuid) => __awaiter(void 0, void 0, void 0, function* () {
    const id = String(callUuid || "").trim();
    const scope = yield (0, exports.resolveAiScope)(auth);
    if (scope.level === "company")
        return true;
    if (!CALL_ID.test(id))
        return false;
    try {
        const dbName = yield dbNameOf(auth);
        return yield withTenant(dbName, (tenant) => __awaiter(void 0, void 0, void 0, function* () {
            const rows = yield q(`SELECT 1 AS ok FROM call_history WHERE (xml_cdr_uuid = :id OR sipcall_id = :id OR bridge_uuid = :id OR b_leg_uuid = :id) AND ${(0, exports.scopeSql)(tenant, scope)} LIMIT 1`, { id }, tenant);
            return !!(rows && rows.length);
        }));
    }
    catch (error) {
        console.warn("[AI_SCOPE] call visibility unreadable, refusing:", (error === null || error === void 0 ? void 0 : error.message) || error);
        return false;
    }
});
exports.callVisibleTo = callVisibleTo;
