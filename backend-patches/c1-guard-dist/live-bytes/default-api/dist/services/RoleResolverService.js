"use strict";
/* Turn what a user row (or a request) says about a role into a system role key.
 *
 * `users.role` is free text. Custom roles used to copy their NAME into it, so
 * live rows hold things like "Custom Sub-Admin", "New role" and raw uuids, and
 * a custom role named ADMIN made its holder the account owner. Nothing that
 * decides authorisation may read that column first any more.
 *
 * Resolution order, for a person:
 *   1. custom_role_uuid -> custom_roles.role_uuid -> roles.name  (the parent system role)
 *   2. role_uuid        -> roles.name                            (a system role directly)
 *   3. users.role, only if it is already one of the five keys    (fallback, logged)
 * Anything else resolves to null, and helpers/roleGuard.ts fails closed on null.
 *   (The keys are ADMIN, MANAGER, SUB-ADMIN, AGENT and, since 9 Sep 2026, SUPERVISOR.)
 *
 * The five PREDEFINED roles are cached for a minute: they are shared by every
 * company and never change at runtime.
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
const Role_1 = __importDefault(require("../models/Role"));
const CustomRole_1 = __importDefault(require("../models/CustomRole"));
const roleGuard_1 = require("../helpers/roleGuard");
const SYSTEM_ROLE_CACHE_MS = 60 * 1000;
/* A custom role's parent, per company, for a minute. The workday guard and
   the admin-scope check both resolve the caller on every request, and this
   was the one lookup on that path that still reached the database each time
   (the PREDEFINED roles and the permission trees were already cached). A
   parent change on a custom role therefore takes up to a minute to reach a
   decision - the trees already take half of one. clearCache() drops it. */
const CUSTOM_PARENT_CACHE_MS = 60 * 1000;
const customParentCache = new Map();
let cache = null;
class RoleResolverService {
    /** The PREDEFINED roles table rows whose names are system keys. */
    static systemRoles() {
        return __awaiter(this, arguments, void 0, function* (force = false) {
            if (!force && cache && Date.now() - cache.at < SYSTEM_ROLE_CACHE_MS)
                return cache;
            const rows = yield Role_1.default.findAll({
                where: { company_uuid: "PREDEFINED" },
                attributes: ["uuid", "name"],
                raw: true,
            });
            const byUuid = new Map();
            const byKey = new Map();
            for (const row of rows) {
                const key = (0, roleGuard_1.normaliseSystemRole)(row === null || row === void 0 ? void 0 : row.name);
                if (!key)
                    continue;
                const entry = { uuid: String(row.uuid), name: String(row.name), key };
                byUuid.set(entry.uuid, entry);
                if (!byKey.has(key))
                    byKey.set(key, entry);
            }
            cache = { at: Date.now(), byUuid, byKey };
            return cache;
        });
    }
    static clearCache() {
        cache = null;
        customParentCache.clear();
    }
    /** Forget one company's cached custom-role parents (a role was edited), or all of them. */
    static clearCustomRoleCache(company_uuid) {
        if (!company_uuid) {
            customParentCache.clear();
            return;
        }
        const prefix = `${company_uuid}:`;
        for (const key of Array.from(customParentCache.keys())) {
            if (key.startsWith(prefix))
                customParentCache.delete(key);
        }
    }
    /** role_uuid -> system key, or null if it is not one of the PREDEFINED roles. */
    static systemRoleFromRoleUuid(role_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const id = String(role_uuid !== null && role_uuid !== void 0 ? role_uuid : "").trim();
            if (!id)
                return null;
            const { byUuid } = yield this.systemRoles();
            if (byUuid.has(id))
                return byUuid.get(id).key;
            /* Not in the cache: either a stale cache or a company-created row in
               `roles` (the old /role/upsert path). Look once more, uncached. */
            const row = yield Role_1.default.findOne({ where: { uuid: id }, attributes: ["uuid", "name", "company_uuid"], raw: true });
            if (!row)
                return null;
            if (String(row.company_uuid) === "PREDEFINED") {
                this.clearCache();
                return (0, roleGuard_1.normaliseSystemRole)(row.name);
            }
            return null;
        });
    }
    /** The system role a custom role hangs off, scoped to the company.
        Cached per company for a minute (CUSTOM_PARENT_CACHE_MS, note above);
        a miss (no such role in this company) is cached too. */
    static customRoleParent(custom_role_uuid, company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const id = String(custom_role_uuid !== null && custom_role_uuid !== void 0 ? custom_role_uuid : "").trim();
            if (!id)
                return null;
            const cacheKey = `${company_uuid}:${id}`;
            const hit = customParentCache.get(cacheKey);
            if (hit && Date.now() - hit.at < CUSTOM_PARENT_CACHE_MS)
                return hit.value;
            const row = yield CustomRole_1.default.findOne({
                where: { uuid: id, company_uuid },
                attributes: ["uuid", "name", "role_uuid"],
                raw: true,
            });
            const value = !row
                ? null
                : {
                    customRoleUuid: String(row.uuid),
                    name: String((_a = row.name) !== null && _a !== void 0 ? _a : ""),
                    parentRoleUuid: String((_b = row.role_uuid) !== null && _b !== void 0 ? _b : ""),
                    systemRole: yield this.systemRoleFromRoleUuid(row.role_uuid),
                };
            customParentCache.set(cacheKey, { at: Date.now(), value });
            return value;
        });
    }
    /** What a stored person actually is. */
    static resolveIdentity(row, company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            const identity = {
                uuid: String(row.uuid),
                systemRole: null,
                roleUuid: (_a = row.role_uuid) !== null && _a !== void 0 ? _a : null,
                customRoleUuid: (_b = row.custom_role_uuid) !== null && _b !== void 0 ? _b : null,
                status: (_c = row.status) !== null && _c !== void 0 ? _c : null,
            };
            let untrustedText = false;
            if (row.custom_role_uuid) {
                const custom = yield this.customRoleParent(row.custom_role_uuid, company_uuid);
                if (custom === null || custom === void 0 ? void 0 : custom.systemRole) {
                    identity.systemRole = custom.systemRole;
                    return identity;
                }
                /* The custom role is gone, belongs to another company, or hangs
                   off no system role. The free-text column on such a row is the
                   custom role's old NAME (that is how it was written), so it must
                   not be read as a key below: a person whose custom role had been
                   deleted came back as the owner when that name was "ADMIN". */
                untrustedText = true;
            }
            if (row.role_uuid) {
                const key = yield this.systemRoleFromRoleUuid(row.role_uuid);
                if (key) {
                    identity.systemRole = key;
                    return identity;
                }
            }
            if (untrustedText) {
                console.warn(`RoleResolverService: user ${row.uuid} custom_role_uuid ${row.custom_role_uuid} does not resolve in company ${company_uuid}; users.role ("${row.role}") not read`);
                return identity;
            }
            /* About half the live rows carry a role UUID in the text column with
               no role_uuid beside it. Until the data-fix migration has run, read it
               as the id it is (system role, or a custom role of this company). */
            const text = String((_d = row.role) !== null && _d !== void 0 ? _d : "").trim();
            if ((0, roleGuard_1.isUuidLike)(text)) {
                const key = yield this.systemRoleFromRoleUuid(text);
                if (key) {
                    identity.systemRole = key;
                    identity.roleUuid = text;
                    return identity;
                }
                const custom = yield this.customRoleParent(text, company_uuid);
                if (custom === null || custom === void 0 ? void 0 : custom.systemRole) {
                    identity.systemRole = custom.systemRole;
                    identity.roleUuid = custom.parentRoleUuid;
                    identity.customRoleUuid = custom.customRoleUuid;
                    return identity;
                }
            }
            /* Fallback: the free-text column, but only when it already IS a key.
               "Custom Sub-Admin" resolves to nothing. */
            const fallback = (0, roleGuard_1.normaliseSystemRole)(row.role);
            if (fallback) {
                console.warn(`RoleResolverService: user ${row.uuid} resolved from users.role text ("${row.role}") - role_uuid/custom_role_uuid did not resolve`);
                identity.systemRole = fallback;
            }
            return identity;
        });
    }
    static resolveCaller(auth) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            return this.resolveIdentity({
                uuid: auth.uuid,
                role: auth.role,
                role_uuid: (_a = auth.role_uuid) !== null && _a !== void 0 ? _a : null,
                custom_role_uuid: (_b = auth.custom_role_uuid) !== null && _b !== void 0 ? _b : null,
            }, auth.company_uuid);
        });
    }
    /**
     * What a request is asking a person to become. Accepts the shapes the
     * screens send today: custom_role_uuid, role_uuid (a system role, or - for
     * older screens - a custom role's uuid), or a bare `role` name that is one
     * of the five keys. Returns null role when nothing role-like was sent.
     */
    static resolveRequestedRole(input, company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            const customId = String((_a = input.custom_role_uuid) !== null && _a !== void 0 ? _a : "").trim();
            const roleId = String((_b = input.role_uuid) !== null && _b !== void 0 ? _b : "").trim();
            const roleName = String((_c = input.role) !== null && _c !== void 0 ? _c : "").trim();
            if (customId) {
                const custom = yield this.customRoleParent(customId, company_uuid);
                if (!custom)
                    return { ok: false, message: "Custom role does not exist" };
                if (!custom.systemRole)
                    return { ok: false, message: "System role not assigned to custom role" };
                return {
                    ok: true,
                    role: { systemRole: custom.systemRole, roleUuid: custom.parentRoleUuid, customRoleUuid: custom.customRoleUuid, label: custom.name },
                };
            }
            if (roleId) {
                const key = yield this.systemRoleFromRoleUuid(roleId);
                if (key) {
                    const { byKey } = yield this.systemRoles();
                    return { ok: true, role: { systemRole: key, roleUuid: (_e = (_d = byKey.get(key)) === null || _d === void 0 ? void 0 : _d.uuid) !== null && _e !== void 0 ? _e : roleId, customRoleUuid: null, label: key } };
                }
                /* Backward compatibility: a custom role's uuid arriving in role_uuid. */
                const custom = yield this.customRoleParent(roleId, company_uuid);
                if (!custom)
                    return { ok: false, message: "Role does not exist" };
                if (!custom.systemRole)
                    return { ok: false, message: "System role not assigned to custom role" };
                return {
                    ok: true,
                    role: { systemRole: custom.systemRole, roleUuid: custom.parentRoleUuid, customRoleUuid: custom.customRoleUuid, label: custom.name },
                };
            }
            if (roleName) {
                const key = (0, roleGuard_1.normaliseSystemRole)(roleName);
                if (!key)
                    return { ok: false, message: "Role does not exist. Send the role's id, not its name." };
                const { byKey } = yield this.systemRoles();
                const row = byKey.get(key);
                if (!row)
                    return { ok: false, message: `System role ${key} is not configured on this platform.` };
                return { ok: true, role: { systemRole: key, roleUuid: row.uuid, customRoleUuid: null, label: key } };
            }
            return { ok: true, role: null };
        });
    }
}
exports.default = RoleResolverService;
