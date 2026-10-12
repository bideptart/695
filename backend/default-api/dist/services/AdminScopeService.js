"use strict";
/* Admin scope - the lookups. The rules are in helpers/adminScope.ts (pure).
 *
 * Three things are read, each cached per company for 30 seconds - the same
 * window as the permission tree, so a scope edit reaches the server's decision
 * as fast as a role edit does:
 *
 *   person   users row: site_uuid, the role columns, settings.admin_scope
 *   groups   the tenant's departments (`ring_groups` in the tenant database,
 *            read through tenant-api `department/listing` - the tenantDb()
 *            helper opens a fresh pool per call and must not sit on a
 *            per-request path, see CompanyPolicyService). Members are the
 *            JSON `members` array, one `{ user_uuid, ... }` per person; the
 *            manager is `{ user_uuid }`, counts as a member, and is also kept
 *            on its own (manager_uuid) because a group admin's default reach
 *            is the groups they MANAGE, not the groups they are in. A
 *            SUPERVISOR's reach is the other one: the groups they are a
 *            MEMBER of (memberGroupUuids), and nothing stored changes it.
 *   sites    the company's locations, for validating a scope before writing
 *
 * The caller's scope is read from their ROW, not from req.auth: the session
 * carries the row as it was at login, and a scope set an hour ago must apply
 * now. What is read is the STORED scope; what is used is the EFFECTIVE scope
 * (helpers/adminScope.ts effectiveScope): the role decides the reach and the
 * stored key can only narrow it (or, for a location admin, widen it to the
 * whole company). callerContext() is the one place that turns one into the
 * other, and it says which applied (scope_source) so the report-mode log can.
 *
 * Nothing here decides. decide() gathers and hands to decideScopeAccess;
 * setScope() gathers and hands to decideScopeChange + checkScopeValue.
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
exports.SCOPE_CACHE_MS = void 0;
const sequelize_1 = require("sequelize");
const User_1 = __importDefault(require("../models/User"));
const Site_1 = __importDefault(require("../models/Site"));
const CustomRole_1 = __importDefault(require("../models/CustomRole"));
const RoleResolverService_1 = __importDefault(require("../services/RoleResolverService"));
const TenantApiService_1 = require("../services/TenantApiService");
const roleGuard_1 = require("../helpers/roleGuard");
const adminScope_1 = require("../helpers/adminScope");
exports.SCOPE_CACHE_MS = 30 * 1000;
/** How many pages of departments to walk. 200 per page; 10 pages is 2,000 groups. */
const GROUP_PAGE_SIZE = 200;
const GROUP_MAX_PAGES = 10;
const cache = new Map();
const companyCache = (company_uuid) => {
    let entries = cache.get(company_uuid);
    if (!entries) {
        entries = new Map();
        cache.set(company_uuid, entries);
    }
    return entries;
};
function cached(company_uuid_1, key_1, load_1) {
    return __awaiter(this, arguments, void 0, function* (company_uuid, key, load, now = Date.now()) {
        const entries = companyCache(company_uuid);
        const hit = entries.get(key);
        if (hit && now - hit.at < exports.SCOPE_CACHE_MS)
            return hit.value;
        const value = yield load();
        entries.set(key, { at: now, value });
        return value;
    });
}
const parseJson = (value) => {
    if (typeof value !== "string")
        return value;
    try {
        return JSON.parse(value);
    }
    catch (error) {
        return null;
    }
};
/** The manager's uuid on a department row, or null. */
const managerUuidOf = (row) => {
    var _a;
    const manager = parseJson(row === null || row === void 0 ? void 0 : row.manager);
    const uuid = String((_a = manager === null || manager === void 0 ? void 0 : manager.user_uuid) !== null && _a !== void 0 ? _a : "").trim();
    return uuid && (0, roleGuard_1.isUuidLike)(uuid) ? uuid : null;
};
/** Every member's uuid, the manager included (unchanged: a manager is in their group). */
const memberUuidsOf = (row) => {
    var _a, _b;
    const out = new Set();
    const members = parseJson(row === null || row === void 0 ? void 0 : row.members);
    if (Array.isArray(members)) {
        for (const member of members) {
            const uuid = String((_b = (_a = member === null || member === void 0 ? void 0 : member.user_uuid) !== null && _a !== void 0 ? _a : member === null || member === void 0 ? void 0 : member.uuid) !== null && _b !== void 0 ? _b : "").trim();
            if (uuid && (0, roleGuard_1.isUuidLike)(uuid))
                out.add(uuid);
        }
    }
    const managerUuid = managerUuidOf(row);
    if (managerUuid)
        out.add(managerUuid);
    return Array.from(out);
};
class AdminScopeService {
    /** Forget every cached lookup, or only one company's. */
    static clearCache(company_uuid) {
        if (company_uuid)
            cache.delete(company_uuid);
        else
            cache.clear();
    }
    /** One person's row, as the scope decision needs it. Null when not in this company. */
    static person(company_uuid, uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const id = String(uuid !== null && uuid !== void 0 ? uuid : "").trim();
            if (!id)
                return null;
            return cached(company_uuid, `person:${id}`, () => __awaiter(this, void 0, void 0, function* () {
                var _a, _b, _c;
                const row = yield User_1.default.findOne({
                    where: { uuid: id, company_uuid },
                    attributes: ["uuid", "company_uuid", "site_uuid", "role", "role_uuid", "custom_role_uuid", "settings"],
                    paranoid: false,
                    raw: true,
                });
                if (!row)
                    return null;
                const settings = parseJson(row.settings);
                return {
                    uuid: String(row.uuid),
                    company_uuid: String(row.company_uuid),
                    site_uuid: row.site_uuid ? String(row.site_uuid) : null,
                    role: (_a = row.role) !== null && _a !== void 0 ? _a : null,
                    role_uuid: (_b = row.role_uuid) !== null && _b !== void 0 ? _b : null,
                    custom_role_uuid: (_c = row.custom_role_uuid) !== null && _c !== void 0 ? _c : null,
                    settings: settings && typeof settings === "object" && !Array.isArray(settings) ? settings : null,
                    stored_scope: (0, adminScope_1.scopeFromSettings)(settings),
                };
            }));
        });
    }
    /**
     * Every department of the tenant with its member uuids. Read through
     * tenant-api. A tenant-api failure throws; the guard treats that like any
     * other failed check (through in report mode, refused in enforce).
     */
    static groups(auth) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const company_uuid = String((_a = auth.company_uuid) !== null && _a !== void 0 ? _a : "");
            const db_name = String((_b = auth.db_name) !== null && _b !== void 0 ? _b : "").trim();
            if (!db_name)
                return [];
            return cached(company_uuid, `groups:${db_name}`, () => __awaiter(this, void 0, void 0, function* () {
                var _a, _b, _c, _d;
                const out = [];
                for (let page = 1; page <= GROUP_MAX_PAGES; page += 1) {
                    const response = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "department/listing", "POST", { page, limit: GROUP_PAGE_SIZE }, auth);
                    const result = (_b = (_a = response === null || response === void 0 ? void 0 : response.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result;
                    const rows = Array.isArray(result === null || result === void 0 ? void 0 : result.rows) ? result.rows : [];
                    for (const row of rows) {
                        const uuid = String((_c = row === null || row === void 0 ? void 0 : row.uuid) !== null && _c !== void 0 ? _c : "").trim();
                        if (!uuid)
                            continue;
                        out.push({
                            uuid,
                            name: String((_d = row === null || row === void 0 ? void 0 : row.name) !== null && _d !== void 0 ? _d : ""),
                            member_uuids: memberUuidsOf(row),
                            manager_uuid: managerUuidOf(row),
                        });
                    }
                    if (rows.length < GROUP_PAGE_SIZE)
                        break;
                }
                return out;
            }));
        });
    }
    /** The company's location uuids. */
    static siteUuids(company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            return cached(company_uuid, "sites", () => __awaiter(this, void 0, void 0, function* () {
                const rows = yield Site_1.default.findAll({ where: { company_uuid }, attributes: ["uuid"], raw: true });
                return rows.map((row) => String(row.uuid));
            }));
        });
    }
    /** The groups a person is a MEMBER of (the manager counts as a member).
        A supervisor's reach is exactly this list. */
    static memberGroupUuids(auth, person_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const id = String(person_uuid !== null && person_uuid !== void 0 ? person_uuid : "").trim();
            if (!id)
                return [];
            const groups = yield this.groups(auth);
            return groups.filter((group) => group.member_uuids.includes(id)).map((group) => group.uuid);
        });
    }
    /** The groups a person belongs to. Older name for memberGroupUuids. */
    static groupsOf(auth, uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            return this.memberGroupUuids(auth, uuid);
        });
    }
    /** The groups a person MANAGES (departments whose manager is this person). */
    static managedGroupUuids(auth, person_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const id = String(person_uuid !== null && person_uuid !== void 0 ? person_uuid : "").trim();
            if (!id)
                return [];
            const groups = yield this.groups(auth);
            return groups.filter((group) => group.manager_uuid === id).map((group) => group.uuid);
        });
    }
    /**
     * The caller's role, stored scope and EFFECTIVE scope, from their row (not
     * the session). The owner needs no row. Managed groups are only fetched
     * when the role default will read them (a group admin with no stored
     * group scope), and memberships only for a supervisor, so a location
     * admin costs no tenant-api call.
     */
    static callerContext(auth) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const identity = yield RoleResolverService_1.default.resolveCaller(auth);
            const callerRole = identity.systemRole;
            const callerUuid = String((_a = auth.uuid) !== null && _a !== void 0 ? _a : "");
            const row = callerRole === "ADMIN" ? null : yield this.person(String((_b = auth.company_uuid) !== null && _b !== void 0 ? _b : ""), callerUuid);
            const stored = (_c = row === null || row === void 0 ? void 0 : row.stored_scope) !== null && _c !== void 0 ? _c : null;
            const managed = (0, adminScope_1.defaultsToManagedGroups)(callerRole, stored) ? yield this.managedGroupUuids(auth, callerUuid) : [];
            const members = (0, adminScope_1.defaultsToMemberGroups)(callerRole) ? yield this.memberGroupUuids(auth, callerUuid) : [];
            const { scope, source } = (0, adminScope_1.effectiveScope)({
                role: callerRole,
                stored,
                site_uuid: (_d = row === null || row === void 0 ? void 0 : row.site_uuid) !== null && _d !== void 0 ? _d : null,
                managed_group_uuids: managed,
                member_group_uuids: members,
            });
            return { callerRole, stored_scope: stored, effective_scope: scope, scope_source: source };
        });
    }
    /**
     * May the caller act on this target person, given the caller's scope?
     * A target that is not in the company at all is passed through here: the
     * handler's own "person not found" answers that, and a scope refusal
     * would only leak that the uuid exists elsewhere.
     *
     * `action` (the permission key and the request body) is only read for a
     * group-scoped caller: a group admin owns membership and duty, never
     * identity, so identity keys and identity-field edits are refused for
     * them whoever the target is (helpers/adminScope.ts, GROUP_IDENTITY_*).
     */
    static decide(auth, targetUuid, action) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const caller = yield this.callerContext(auth);
            const { callerRole, effective_scope: scope } = caller;
            const callerUuid = String((_a = auth.uuid) !== null && _a !== void 0 ? _a : "");
            const company_uuid = String((_b = auth.company_uuid) !== null && _b !== void 0 ? _b : "");
            /* Owner, self and company-wide need no target lookup at all. */
            if (callerRole === "ADMIN" || scope.level === "company" || callerUuid === String(targetUuid).trim()) {
                const decision = (0, adminScope_1.decideScopeAccess)({ callerRole, callerUuid, scope, target: { uuid: targetUuid }, action });
                return { decision, context: Object.assign(Object.assign({}, caller), { target: null }) };
            }
            const row = yield this.person(company_uuid, targetUuid);
            if (!row) {
                return { decision: { ok: true, reason: "company" }, context: Object.assign(Object.assign({}, caller), { target: null }) };
            }
            const group_uuids = scope.level === "group" ? yield this.groupsOf(auth, row.uuid) : [];
            const target = { uuid: row.uuid, site_uuid: row.site_uuid, group_uuids };
            const decision = (0, adminScope_1.decideScopeAccess)({ callerRole, callerUuid, scope, target, action });
            return { decision, context: Object.assign(Object.assign({}, caller), { target }) };
        });
    }
    /**
     * What /api/user/list should be narrowed to for this caller. Not applied
     * anywhere yet (UserController is not to be edited today); the People list
     * can call this and add `where` to its query. `where` is a Sequelize where
     * fragment on the users table, or null for "no filter".
     */
    static scopeFilterFor(auth) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { callerRole, effective_scope: scope } = yield this.callerContext(auth);
            let groupMemberUuids = [];
            if (scope.level === "group" && callerRole !== "ADMIN") {
                const groups = yield this.groups(auth);
                groupMemberUuids = groups.filter((g) => scope.group_uuids.includes(g.uuid)).flatMap((g) => g.member_uuids);
            }
            const filter = (0, adminScope_1.scopeFilter)({ callerRole, callerUuid: String((_a = auth.uuid) !== null && _a !== void 0 ? _a : ""), scope, groupMemberUuids });
            switch (filter.kind) {
                case "all":
                    return { filter, where: null };
                case "sites":
                    return { filter, where: { site_uuid: { [sequelize_1.Op.in]: filter.site_uuids } } };
                case "users":
                    return { filter, where: { uuid: { [sequelize_1.Op.in]: filter.user_uuids } } };
                default:
                    /* A scope that covers nobody: only the caller. */
                    return { filter, where: { uuid: String((_b = auth.uuid) !== null && _b !== void 0 ? _b : "") } };
            }
        });
    }
    /**
     * Write a scope on a person. Rules: decideScopeChange (who may, and does
     * the level fit the target's role), then checkScopeValue. The caller is
     * judged on their EFFECTIVE scope: a location admin left at their role
     * default is scoped to one site and so sets nobody's scope; only the owner
     * or a MANAGER the owner made company-wide can.
     */
    static setScope(auth, targetUuid, raw) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            const company_uuid = String((_a = auth.company_uuid) !== null && _a !== void 0 ? _a : "");
            const caller = yield this.callerContext(auth);
            const callerUuid = String((_b = auth.uuid) !== null && _b !== void 0 ? _b : "");
            const target = yield this.person(company_uuid, targetUuid);
            if (!target)
                return { ok: false, status: 404, message: "Person not found." };
            const targetIdentity = yield RoleResolverService_1.default.resolveIdentity({ uuid: target.uuid, role: target.role, role_uuid: target.role_uuid, custom_role_uuid: target.custom_role_uuid }, company_uuid);
            const level = String((_c = raw === null || raw === void 0 ? void 0 : raw.level) !== null && _c !== void 0 ? _c : "").trim().toLowerCase();
            const decision = (0, adminScope_1.decideScopeChange)({
                caller: { uuid: callerUuid, systemRole: caller.callerRole, scope: caller.effective_scope },
                target: { uuid: target.uuid, systemRole: targetIdentity.systemRole },
                level,
            });
            if (!decision.ok)
                return { ok: false, status: decision.status, message: decision.message };
            const known = {
                locations: level === "location" ? yield this.siteUuids(company_uuid) : [],
                groups: level === "group" ? (yield this.groups(auth)).map((group) => group.uuid) : [],
            };
            const { scope, problems } = (0, adminScope_1.checkScopeValue)(raw, known, targetIdentity.systemRole);
            if (!scope || problems.length) {
                return { ok: false, status: 422, message: (_e = (_d = problems[0]) === null || _d === void 0 ? void 0 : _d.message) !== null && _e !== void 0 ? _e : "That scope is not valid.", problems };
            }
            /* Merge into the existing settings blob: never replace the rest of it. */
            /* MCM_ADMIN_SCOPE_HARDENING_V1: who granted it and when, stamped here and nowhere else. */
            const settings = Object.assign(Object.assign({}, ((_f = target.settings) !== null && _f !== void 0 ? _f : {})), { admin_scope: Object.assign(Object.assign({}, scope), { granted_by: callerUuid, granted_at: new Date().toISOString() }) });
            yield User_1.default.update({ settings }, { where: { uuid: target.uuid, company_uuid } });
            companyCache(company_uuid).delete(`person:${target.uuid}`);
            console.log(`AdminScopeService: ${auth.uuid} set scope of ${target.uuid} (company ${company_uuid}) to ${JSON.stringify(scope)}`);
            return { ok: true, uuid: target.uuid, scope };
        });
    }
    /**
     * Every live person's resolved system role, stored scope and EFFECTIVE
     * scope, for the People list and the Admin scope screen. Roles are
     * resolved in memory from one read of the company's custom roles, so a
     * large company costs three queries plus one department listing, not one
     * per person. A tenant-api failure throws, like decide(): a wrong "who
     * they reach" is worse than an error on the screen.
     */
    static listScopes(auth) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const company_uuid = String((_a = auth.company_uuid) !== null && _a !== void 0 ? _a : "");
            const [users, customRoles, { byUuid }, groups] = yield Promise.all([
                User_1.default.findAll({
                    where: { company_uuid },
                    attributes: ["uuid", "site_uuid", "role", "role_uuid", "custom_role_uuid", "settings"],
                    raw: true,
                }),
                CustomRole_1.default.findAll({ where: { company_uuid }, attributes: ["uuid", "role_uuid"], raw: true }),
                RoleResolverService_1.default.systemRoles(),
                this.groups(auth),
            ]);
            const managedBy = new Map();
            const memberOf = new Map();
            for (const group of groups) {
                for (const member of group.member_uuids) {
                    const list = (_b = memberOf.get(member)) !== null && _b !== void 0 ? _b : [];
                    list.push(group.uuid);
                    memberOf.set(member, list);
                }
                if (!group.manager_uuid)
                    continue;
                const list = (_c = managedBy.get(group.manager_uuid)) !== null && _c !== void 0 ? _c : [];
                list.push({ uuid: group.uuid, name: group.name });
                managedBy.set(group.manager_uuid, list);
            }
            const customParent = new Map();
            for (const row of customRoles)
                customParent.set(String(row.uuid), String((_d = row.role_uuid) !== null && _d !== void 0 ? _d : ""));
            const roleOf = (row) => {
                var _a, _b, _c, _d, _e, _f, _g;
                const viaCustom = row.custom_role_uuid ? (_b = byUuid.get((_a = customParent.get(String(row.custom_role_uuid))) !== null && _a !== void 0 ? _a : "")) === null || _b === void 0 ? void 0 : _b.key : null;
                if (viaCustom)
                    return viaCustom;
                const viaRole = row.role_uuid ? (_c = byUuid.get(String(row.role_uuid))) === null || _c === void 0 ? void 0 : _c.key : null;
                if (viaRole)
                    return viaRole;
                const text = String((_d = row.role) !== null && _d !== void 0 ? _d : "").trim();
                if ((0, roleGuard_1.isUuidLike)(text)) {
                    const direct = (_e = byUuid.get(text)) === null || _e === void 0 ? void 0 : _e.key;
                    if (direct)
                        return direct;
                    const parent = (_g = byUuid.get((_f = customParent.get(text)) !== null && _f !== void 0 ? _f : "")) === null || _g === void 0 ? void 0 : _g.key;
                    if (parent)
                        return parent;
                }
                return (0, roleGuard_1.normaliseSystemRole)(text);
            };
            return users.map((row) => {
                var _a, _b;
                const uuid = String(row.uuid);
                const system_role = roleOf(row);
                const admin_scope = (0, adminScope_1.scopeFromSettings)(parseJson(row.settings));
                const site_uuid = row.site_uuid ? String(row.site_uuid) : null;
                const managed_groups = (_a = managedBy.get(uuid)) !== null && _a !== void 0 ? _a : [];
                const managed_group_uuids = managed_groups.map((group) => group.uuid);
                const member_group_uuids = (_b = memberOf.get(uuid)) !== null && _b !== void 0 ? _b : [];
                const { scope, source } = (0, adminScope_1.effectiveScope)({
                    role: system_role,
                    stored: admin_scope,
                    site_uuid,
                    managed_group_uuids,
                    member_group_uuids,
                });
                return {
                    uuid,
                    system_role,
                    admin_scope,
                    site_uuid,
                    effective_scope: scope,
                    scope_source: source,
                    managed_group_uuids,
                    managed_groups,
                    member_group_uuids,
                };
            });
        });
    }
}
exports.default = AdminScopeService;
