"use strict";
/* MCM_TENANT_REPORTS_V1 - whose calls a person may read.
 *
 * One answer for every call report and call list that uses it, derived from
 * the role the gateway sends (x-user-role, upper case) and the person's own
 * row - the same reading as the gateway's helpers/adminScope.ts
 * (effectiveScope) and lib/blockReach.ts:
 *
 *   ADMIN        the whole company.
 *   MANAGER      a stored scope written by the scope route: location -> those
 *                sites, company -> the whole company; otherwise their own
 *                site (users.site_uuid). No site -> their own calls.
 *   SUB-ADMIN    a stored group scope -> those groups; otherwise the groups
 *                (ring_groups) they manage. None -> their own calls.
 *   SUPERVISOR   the groups they are a member of. None -> their own calls.
 *   AGENT, anything else, or a role that cannot be read -> their own calls.
 *
 * Then the call-log permission, when the gateway forwards it (as it does for
 * the call list): a non-ADMIN whose call_report_permission is not "all" is
 * narrowed to their own calls, exactly as the call list narrows them. It never
 * widens past the role's reach.
 *
 * What "a call in a scope" means, as SQL over call_history legs:
 *   own        the person's extension took part: extension, destination_number,
 *              forward_value, or in the rung `members` list.
 *   location   any person at those sites took part (their extensions, as
 *              above), or the call came in on / went out from one of the
 *              sites' numbers, or the leg carries the site.
 *   group      any member took part, or the call was routed to the group
 *              (forward_type GROUP/DEPARTMENT, forward_value = group uuid).
 *   company    every call.
 * The person's own calls are always in their scope.
 *
 * Fails closed: an unreadable row or list narrows to the person's own calls,
 * and a person with no extension and no wider scope sees nothing.
 *
 * Values reach SQL only through sequelize.escape(); nothing is interpolated raw.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.callIdsVisible = exports.scopeWhere = exports.scopeSql = exports.resolveReportScope = exports.computeReach = exports.scopeFromSettings = exports.participantSql = exports.MAX_SCOPE_EXTENSIONS = void 0;
const database_1 = __importDefault(require("../config/database"));
const sequelize_1 = require("sequelize");
const callHistoryFilter_1 = require("../utils/callHistoryFilter");
/** More people than this in one scope is read as "too many to list": the
    scope then fails closed to the person's own calls rather than build an
    unbounded query. Far above any one site or group on the platform today. */
exports.MAX_SCOPE_EXTENSIONS = 2000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXT = /^[0-9A-Za-z*#+_.-]{1,32}$/;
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
const cleanExt = (v) => {
    const s = String(v !== null && v !== void 0 ? v : "").trim();
    return EXT.test(s) ? s : "";
};
const digits = (v) => String(v !== null && v !== void 0 ? v : "").replace(/\D/g, "");
/** Only a scope the gateway's scope route wrote counts (granted_by + granted_at). */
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
/** The pure rule (no database), so it can be proved on its own. */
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
const parsePermission = (permission) => {
    if (typeof permission === "string") {
        try {
            return JSON.parse(permission);
        }
        catch (_e) {
            return null;
        }
    }
    return permission && typeof permission === "object" ? permission : null;
};
/**
 * The scope of the signed-in person. `request.permission` is optional; when it
 * is there it is read exactly as the call list reads it.
 */
const resolveReportScope = async (tenantDbName, authUser, request) => {
    var _b;
    const role = String((authUser === null || authUser === void 0 ? void 0 : authUser.roles) || "").trim().toUpperCase();
    const userUuid = String((authUser === null || authUser === void 0 ? void 0 : authUser.userUuid) || "").trim();
    const companyUuid = String((authUser === null || authUser === void 0 ? void 0 : authUser.companyUuid) || "").trim();
    let ownExt = cleanExt(authUser === null || authUser === void 0 ? void 0 : authUser.extension);
    const base = { role, user_uuid: userUuid, company_uuid: companyUuid, own_extension: ownExt };
    if (role === "ADMIN")
        return Object.assign(Object.assign({}, base), { level: "company" });
    const mainDb = (0, database_1.default)(process.env.DB_NAME);
    let stored = null;
    let siteUuid = null;
    try {
        const rows = await mainDb.query("SELECT site_uuid, settings, extension FROM users WHERE uuid = :uuid AND company_uuid = :company LIMIT 1", { replacements: { uuid: userUuid, company: companyUuid }, type: sequelize_1.QueryTypes.SELECT });
        const row = rows && rows[0];
        if (row) {
            stored = (0, exports.scopeFromSettings)(row.settings);
            siteUuid = row.site_uuid ? String(row.site_uuid) : null;
            if (!ownExt)
                ownExt = cleanExt(row.extension);
        }
    }
    catch (error) {
        console.warn("[REPORT_SCOPE] person row unreadable:", (error === null || error === void 0 ? void 0 : error.message) || error);
        return Object.assign(Object.assign({}, base), { own_extension: ownExt, level: "own", note: "person row unreadable" });
    }
    base.own_extension = ownExt;
    const managed = [];
    const member = [];
    if (role === "SUB-ADMIN" || role === "SUPERVISOR") {
        try {
            const groups = await (0, database_1.default)(tenantDbName).query("SELECT uuid, manager, members FROM ring_groups", { type: sequelize_1.QueryTypes.SELECT });
            for (const g of groups || []) {
                const uuid = String((g === null || g === void 0 ? void 0 : g.uuid) || "");
                if (!UUID.test(uuid))
                    continue;
                const manager = asObject(g.manager);
                if (manager && String(manager.user_uuid || "") === userUuid)
                    managed.push(uuid);
                if (asArray(g.members).some((m) => { var _b; return String((_b = m === null || m === void 0 ? void 0 : m.user_uuid) !== null && _b !== void 0 ? _b : m === null || m === void 0 ? void 0 : m.uuid) === userUuid; }))
                    member.push(uuid);
            }
        }
        catch (error) {
            console.warn("[REPORT_SCOPE] groups unreadable:", (error === null || error === void 0 ? void 0 : error.message) || error);
        }
    }
    let reach = (0, exports.computeReach)({ role, stored, site_uuid: siteUuid, managed_group_uuids: managed, member_group_uuids: member });
    /* The call-log permission narrows, never widens (see the header). */
    const permission = parsePermission(request === null || request === void 0 ? void 0 : request.permission);
    if (permission && reach.level !== "own" && (0, callHistoryFilter_1.resolveCallLogScope)(permission, authUser) === "own") {
        reach = { role, level: "own", note: "call-log permission is own calls only" };
    }
    if (reach.level === "own")
        return Object.assign(Object.assign(Object.assign({}, base), reach), { extensions: ownExt ? [ownExt] : [] });
    if (reach.level === "company")
        return Object.assign(Object.assign({}, base), reach);
    try {
        if (reach.level === "location") {
            const people = await mainDb.query("SELECT uuid, extension FROM users WHERE company_uuid = :company AND site_uuid IN (:sites) AND extension IS NOT NULL AND extension <> ''", { replacements: { company: companyUuid, sites: reach.site_uuids }, type: sequelize_1.QueryTypes.SELECT });
            const numbers = await mainDb.query("SELECT did_number FROM did_numbers WHERE company_uuid = :company AND site_uuid IN (:sites)", { replacements: { company: companyUuid, sites: reach.site_uuids }, type: sequelize_1.QueryTypes.SELECT });
            const extensions = Array.from(new Set([ownExt, ...people.map((p) => cleanExt(p.extension))].filter(Boolean)));
            const userUuids = Array.from(new Set([userUuid, ...people.map((p) => String(p.uuid || ""))].filter(Boolean)));
            const dids = Array.from(new Set(numbers.map((n) => digits(n.did_number)).filter((d) => d.length >= 5)));
            if (extensions.length > exports.MAX_SCOPE_EXTENSIONS)
                throw new Error(`${extensions.length} people in scope`);
            return Object.assign(Object.assign(Object.assign({}, base), reach), { extensions, user_uuids: userUuids, dids });
        }
        /* group */
        const groups = await (0, database_1.default)(tenantDbName).query("SELECT uuid, members FROM ring_groups WHERE uuid IN (:groups)", { replacements: { groups: reach.group_uuids }, type: sequelize_1.QueryTypes.SELECT });
        const memberUuids = new Set();
        const memberExts = new Set();
        for (const g of groups || []) {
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
        }
        const uuids = Array.from(memberUuids);
        if (uuids.length) {
            const people = await mainDb.query("SELECT uuid, extension FROM users WHERE company_uuid = :company AND uuid IN (:uuids)", { replacements: { company: companyUuid, uuids }, type: sequelize_1.QueryTypes.SELECT });
            people.forEach((p) => { const e = cleanExt(p.extension); if (e)
                memberExts.add(e); });
        }
        if (ownExt)
            memberExts.add(ownExt);
        const extensions = Array.from(memberExts);
        if (extensions.length > exports.MAX_SCOPE_EXTENSIONS)
            throw new Error(`${extensions.length} people in scope`);
        return Object.assign(Object.assign(Object.assign({}, base), reach), { extensions, user_uuids: Array.from(new Set([userUuid, ...uuids].filter(Boolean))), group_uuids: reach.group_uuids });
    }
    catch (error) {
        console.warn("[REPORT_SCOPE] scope lists unreadable, narrowing to own calls:", (error === null || error === void 0 ? void 0 : error.message) || error);
        return Object.assign(Object.assign({}, base), { level: "own", extensions: ownExt ? [ownExt] : [], note: "scope lists unreadable" });
    }
};
exports.resolveReportScope = resolveReportScope;
/** "One of these extensions took part in this leg", as SQL. `col` prefixes the columns (e.g. "ch."). */
const participantSql = (sequelize, extensions, col = "") => {
    const list = (extensions || []).map(cleanExt).filter(Boolean);
    if (!list.length)
        return "1 = 0";
    const inList = list.map((e) => sequelize.escape(e)).join(", ");
    const members = list.map((e) => `FIND_IN_SET(${sequelize.escape(e)}, ${col}members) > 0`).join(" OR ");
    return `(${col}extension IN (${inList}) OR ${col}destination_number IN (${inList}) OR ${col}forward_value IN (${inList}) OR ${members})`;
};
exports.participantSql = participantSql;
/** The scope as one SQL condition over call_history legs ("1 = 1" for the whole company). */
const scopeSql = (sequelize, scope, col = "") => {
    if (!scope)
        return "1 = 0";
    if (scope.level === "company")
        return "1 = 1";
    const parts = [(0, exports.participantSql)(sequelize, scope.extensions, col)];
    if (scope.level === "location") {
        if ((scope.site_uuids || []).length)
            parts.push(`${col}site_uuid IN (${scope.site_uuids.map((s) => sequelize.escape(s)).join(", ")})`);
        if ((scope.dids || []).length) {
            const d = scope.dids.map((s) => sequelize.escape(s)).join(", ");
            parts.push(`REGEXP_REPLACE(COALESCE(${col}caller_destination, ''), '[^0-9]', '') IN (${d})`);
            parts.push(`(${col}direction = 'Outbound' AND REGEXP_REPLACE(COALESCE(${col}caller_id_number, ''), '[^0-9]', '') IN (${d}))`);
        }
    }
    if (scope.level === "group" && (scope.group_uuids || []).length) {
        parts.push(`(${col}forward_type IN ('GROUP', 'DEPARTMENT') AND ${col}forward_value IN (${scope.group_uuids.map((g) => sequelize.escape(g)).join(", ")}))`);
    }
    return `(${parts.join(" OR ")})`;
};
exports.scopeSql = scopeSql;
/** The same condition as a Sequelize where fragment. */
const scopeWhere = (sequelize, scope) => (0, sequelize_1.literal)((0, exports.scopeSql)(sequelize, scope));
exports.scopeWhere = scopeWhere;
/** Is any leg of this call inside the scope? (for the by-id endpoints) */
const callIdsVisible = async (sequelize, scope, sipcallId) => {
    if (!scope)
        return false;
    if (scope.level === "company")
        return true;
    const rows = await sequelize.query(`SELECT 1 AS ok FROM call_history WHERE sipcall_id = :id AND ${(0, exports.scopeSql)(sequelize, scope)} LIMIT 1`, { replacements: { id: String(sipcallId || "") }, type: sequelize_1.QueryTypes.SELECT });
    return !!(rows && rows.length);
};
exports.callIdsVisible = callIdsVisible;
