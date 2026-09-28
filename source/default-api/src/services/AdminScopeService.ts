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

import { Op } from "sequelize";
import User from "@/models/User";
import Site from "@/models/Site";
import CustomRole from "@/models/CustomRole";
import { IAuth } from "@/interfaces/IRequest";
import RoleResolverService from "@/services/RoleResolverService";
import { TenantApiService } from "@/services/TenantApiService";
import { SystemRoleKey, normaliseSystemRole, isUuidLike } from "@/helpers/roleGuard";
import {
    AdminScope,
    ScopeAction,
    ScopeDecision,
    ScopeFilter,
    ScopeSource,
    checkScopeValue,
    decideScopeAccess,
    decideScopeChange,
    defaultsToManagedGroups,
    defaultsToMemberGroups,
    effectiveScope,
    scopeFilter,
    scopeFromSettings,
} from "@/helpers/adminScope";

export const SCOPE_CACHE_MS = 30 * 1000;

/** How many pages of departments to walk. 200 per page; 10 pages is 2,000 groups. */
const GROUP_PAGE_SIZE = 200;
const GROUP_MAX_PAGES = 10;

interface CacheEntry {
    at: number;
    value: unknown;
}

const cache = new Map<string, Map<string, CacheEntry>>();

const companyCache = (company_uuid: string): Map<string, CacheEntry> => {
    let entries = cache.get(company_uuid);
    if (!entries) {
        entries = new Map();
        cache.set(company_uuid, entries);
    }
    return entries;
};

async function cached<T>(company_uuid: string, key: string, load: () => Promise<T>, now = Date.now()): Promise<T> {
    const entries = companyCache(company_uuid);
    const hit = entries.get(key);
    if (hit && now - hit.at < SCOPE_CACHE_MS) return hit.value as T;
    const value = await load();
    entries.set(key, { at: now, value });
    return value;
}

const parseJson = (value: unknown): any => {
    if (typeof value !== "string") return value;
    try {
        return JSON.parse(value);
    } catch (error) {
        return null;
    }
};

export interface ScopedPerson {
    uuid: string;
    company_uuid: string;
    site_uuid: string | null;
    role: string | null;
    role_uuid: string | null;
    custom_role_uuid: string | null;
    settings: Record<string, unknown> | null;
    /** users.settings.admin_scope as stored; null when nothing is stored. */
    stored_scope: AdminScope | null;
}

export interface GroupRecord {
    uuid: string;
    name: string;
    /** users.uuid of every member, manager included. */
    member_uuids: string[];
    /** users.uuid of the manager (`manager.user_uuid`), or null. */
    manager_uuid: string | null;
}

/** The caller as the scope decision sees them: role, what is stored, what applies. */
export interface CallerScope {
    callerRole: SystemRoleKey | null;
    stored_scope: AdminScope | null;
    effective_scope: AdminScope;
    scope_source: ScopeSource;
}

export interface ScopeContext extends CallerScope {
    target: { uuid: string; site_uuid: string | null; group_uuids: string[] } | null;
}

export type SetScopeResult =
    | { ok: true; uuid: string; scope: AdminScope }
    | { ok: false; status: number; message: string; problems?: { field: string; message: string }[] };

export interface ScopeListRow {
    uuid: string;
    system_role: SystemRoleKey | null;
    /** What is stored on the row (the screen's edit form starts from this). */
    admin_scope: AdminScope | null;
    site_uuid: string | null;
    /** What actually applies (helpers/adminScope.ts effectiveScope). */
    effective_scope: AdminScope;
    scope_source: ScopeSource;
    /** The departments this person manages - a group admin's default reach. */
    managed_group_uuids: string[];
    /** The same, with names, so the screen can say "Sales, Support". */
    managed_groups: { uuid: string; name: string }[];
    /** The departments this person is a member of - a supervisor's whole reach. */
    member_group_uuids: string[];
}

/** The manager's uuid on a department row, or null. */
const managerUuidOf = (row: any): string | null => {
    const manager = parseJson(row?.manager);
    const uuid = String(manager?.user_uuid ?? "").trim();
    return uuid && isUuidLike(uuid) ? uuid : null;
};

/** Every member's uuid, the manager included (unchanged: a manager is in their group). */
const memberUuidsOf = (row: any): string[] => {
    const out = new Set<string>();
    const members = parseJson(row?.members);
    if (Array.isArray(members)) {
        for (const member of members) {
            const uuid = String(member?.user_uuid ?? member?.uuid ?? "").trim();
            if (uuid && isUuidLike(uuid)) out.add(uuid);
        }
    }
    const managerUuid = managerUuidOf(row);
    if (managerUuid) out.add(managerUuid);
    return Array.from(out);
};

export default class AdminScopeService {
    /** Forget every cached lookup, or only one company's. */
    static clearCache(company_uuid?: string): void {
        if (company_uuid) cache.delete(company_uuid);
        else cache.clear();
    }

    /** One person's row, as the scope decision needs it. Null when not in this company. */
    static async person(company_uuid: string, uuid: string): Promise<ScopedPerson | null> {
        const id = String(uuid ?? "").trim();
        if (!id) return null;
        return cached(company_uuid, `person:${id}`, async () => {
            const row: any = await User.findOne({
                where: { uuid: id, company_uuid },
                attributes: ["uuid", "company_uuid", "site_uuid", "role", "role_uuid", "custom_role_uuid", "settings"],
                paranoid: false,
                raw: true,
            });
            if (!row) return null;
            const settings = parseJson(row.settings);
            return {
                uuid: String(row.uuid),
                company_uuid: String(row.company_uuid),
                site_uuid: row.site_uuid ? String(row.site_uuid) : null,
                role: row.role ?? null,
                role_uuid: row.role_uuid ?? null,
                custom_role_uuid: row.custom_role_uuid ?? null,
                settings: settings && typeof settings === "object" && !Array.isArray(settings) ? settings : null,
                stored_scope: scopeFromSettings(settings),
            } as ScopedPerson;
        });
    }

    /**
     * Every department of the tenant with its member uuids. Read through
     * tenant-api. A tenant-api failure throws; the guard treats that like any
     * other failed check (through in report mode, refused in enforce).
     */
    static async groups(auth: IAuth): Promise<GroupRecord[]> {
        const company_uuid = String(auth.company_uuid ?? "");
        const db_name = String(auth.db_name ?? "").trim();
        if (!db_name) return [];
        return cached(company_uuid, `groups:${db_name}`, async () => {
            const out: GroupRecord[] = [];
            for (let page = 1; page <= GROUP_MAX_PAGES; page += 1) {
                const response = await TenantApiService.callTenantApi(
                    db_name,
                    "department/listing",
                    "POST",
                    { page, limit: GROUP_PAGE_SIZE },
                    auth,
                );
                const result = response?.data?.data?.result;
                const rows: any[] = Array.isArray(result?.rows) ? result.rows : [];
                for (const row of rows) {
                    const uuid = String(row?.uuid ?? "").trim();
                    if (!uuid) continue;
                    out.push({
                        uuid,
                        name: String(row?.name ?? ""),
                        member_uuids: memberUuidsOf(row),
                        manager_uuid: managerUuidOf(row),
                    });
                }
                if (rows.length < GROUP_PAGE_SIZE) break;
            }
            return out;
        });
    }

    /** The company's location uuids. */
    static async siteUuids(company_uuid: string): Promise<string[]> {
        return cached(company_uuid, "sites", async () => {
            const rows: any[] = await Site.findAll({ where: { company_uuid }, attributes: ["uuid"], raw: true });
            return rows.map((row) => String(row.uuid));
        });
    }

    /** The groups a person is a MEMBER of (the manager counts as a member).
        A supervisor's reach is exactly this list. */
    static async memberGroupUuids(auth: IAuth, person_uuid: string): Promise<string[]> {
        const id = String(person_uuid ?? "").trim();
        if (!id) return [];
        const groups = await this.groups(auth);
        return groups.filter((group) => group.member_uuids.includes(id)).map((group) => group.uuid);
    }

    /** The groups a person belongs to. Older name for memberGroupUuids. */
    static async groupsOf(auth: IAuth, uuid: string): Promise<string[]> {
        return this.memberGroupUuids(auth, uuid);
    }

    /** The groups a person MANAGES (departments whose manager is this person). */
    static async managedGroupUuids(auth: IAuth, person_uuid: string): Promise<string[]> {
        const id = String(person_uuid ?? "").trim();
        if (!id) return [];
        const groups = await this.groups(auth);
        return groups.filter((group) => group.manager_uuid === id).map((group) => group.uuid);
    }

    /**
     * The caller's role, stored scope and EFFECTIVE scope, from their row (not
     * the session). The owner needs no row. Managed groups are only fetched
     * when the role default will read them (a group admin with no stored
     * group scope), and memberships only for a supervisor, so a location
     * admin costs no tenant-api call.
     */
    static async callerContext(auth: IAuth): Promise<CallerScope> {
        const identity = await RoleResolverService.resolveCaller(auth);
        const callerRole = identity.systemRole;
        const callerUuid = String(auth.uuid ?? "");
        const row = callerRole === "ADMIN" ? null : await this.person(String(auth.company_uuid ?? ""), callerUuid);
        const stored = row?.stored_scope ?? null;
        const managed = defaultsToManagedGroups(callerRole, stored) ? await this.managedGroupUuids(auth, callerUuid) : [];
        const members = defaultsToMemberGroups(callerRole) ? await this.memberGroupUuids(auth, callerUuid) : [];
        const { scope, source } = effectiveScope({
            role: callerRole,
            stored,
            site_uuid: row?.site_uuid ?? null,
            managed_group_uuids: managed,
            member_group_uuids: members,
        });
        return { callerRole, stored_scope: stored, effective_scope: scope, scope_source: source };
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
    static async decide(
        auth: IAuth,
        targetUuid: string,
        action?: ScopeAction | null,
    ): Promise<{ decision: ScopeDecision; context: ScopeContext }> {
        const caller = await this.callerContext(auth);
        const { callerRole, effective_scope: scope } = caller;
        const callerUuid = String(auth.uuid ?? "");
        const company_uuid = String(auth.company_uuid ?? "");

        /* Owner, self and company-wide need no target lookup at all. */
        if (callerRole === "ADMIN" || scope.level === "company" || callerUuid === String(targetUuid).trim()) {
            const decision = decideScopeAccess({ callerRole, callerUuid, scope, target: { uuid: targetUuid }, action });
            return { decision, context: { ...caller, target: null } };
        }

        const row = await this.person(company_uuid, targetUuid);
        if (!row) {
            return { decision: { ok: true, reason: "company" }, context: { ...caller, target: null } };
        }
        const group_uuids = scope.level === "group" ? await this.groupsOf(auth, row.uuid) : [];
        const target = { uuid: row.uuid, site_uuid: row.site_uuid, group_uuids };
        const decision = decideScopeAccess({ callerRole, callerUuid, scope, target, action });
        return { decision, context: { ...caller, target } };
    }

    /**
     * What /api/user/list should be narrowed to for this caller. Not applied
     * anywhere yet (UserController is not to be edited today); the People list
     * can call this and add `where` to its query. `where` is a Sequelize where
     * fragment on the users table, or null for "no filter".
     */
    static async scopeFilterFor(auth: IAuth): Promise<{ filter: ScopeFilter; where: Record<string, unknown> | null }> {
        const { callerRole, effective_scope: scope } = await this.callerContext(auth);
        let groupMemberUuids: string[] = [];
        if (scope.level === "group" && callerRole !== "ADMIN") {
            const groups = await this.groups(auth);
            groupMemberUuids = groups.filter((g) => scope.group_uuids.includes(g.uuid)).flatMap((g) => g.member_uuids);
        }
        const filter = scopeFilter({ callerRole, callerUuid: String(auth.uuid ?? ""), scope, groupMemberUuids });
        switch (filter.kind) {
            case "all":
                return { filter, where: null };
            case "sites":
                return { filter, where: { site_uuid: { [Op.in]: filter.site_uuids } } };
            case "users":
                return { filter, where: { uuid: { [Op.in]: filter.user_uuids } } };
            default:
                /* A scope that covers nobody: only the caller. */
                return { filter, where: { uuid: String(auth.uuid ?? "") } };
        }
    }

    /**
     * Write a scope on a person. Rules: decideScopeChange (who may, and does
     * the level fit the target's role), then checkScopeValue. The caller is
     * judged on their EFFECTIVE scope: a location admin left at their role
     * default is scoped to one site and so sets nobody's scope; only the owner
     * or a MANAGER the owner made company-wide can.
     */
    static async setScope(auth: IAuth, targetUuid: string, raw: unknown): Promise<SetScopeResult> {
        const company_uuid = String(auth.company_uuid ?? "");
        const caller = await this.callerContext(auth);
        const callerUuid = String(auth.uuid ?? "");

        const target = await this.person(company_uuid, targetUuid);
        if (!target) return { ok: false, status: 404, message: "Person not found." };
        const targetIdentity = await RoleResolverService.resolveIdentity(
            { uuid: target.uuid, role: target.role, role_uuid: target.role_uuid, custom_role_uuid: target.custom_role_uuid },
            company_uuid,
        );

        const level = String((raw as any)?.level ?? "").trim().toLowerCase();
        const decision = decideScopeChange({
            caller: { uuid: callerUuid, systemRole: caller.callerRole, scope: caller.effective_scope },
            target: { uuid: target.uuid, systemRole: targetIdentity.systemRole },
            level,
        });
        if (!decision.ok) return { ok: false, status: decision.status, message: decision.message };

        const known = {
            locations: level === "location" ? await this.siteUuids(company_uuid) : [],
            groups: level === "group" ? (await this.groups(auth)).map((group) => group.uuid) : [],
        };
        const { scope, problems } = checkScopeValue(raw, known, targetIdentity.systemRole);
        if (!scope || problems.length) {
            return { ok: false, status: 422, message: problems[0]?.message ?? "That scope is not valid.", problems };
        }

        /* Merge into the existing settings blob: never replace the rest of it. */
        const settings = { ...(target.settings ?? {}), admin_scope: scope };
        await User.update({ settings } as any, { where: { uuid: target.uuid, company_uuid } });
        companyCache(company_uuid).delete(`person:${target.uuid}`);

        console.log(
            `AdminScopeService: ${auth.uuid} set scope of ${target.uuid} (company ${company_uuid}) to ${JSON.stringify(scope)}`,
        );
        return { ok: true, uuid: target.uuid, scope };
    }

    /**
     * Every live person's resolved system role, stored scope and EFFECTIVE
     * scope, for the People list and the Admin scope screen. Roles are
     * resolved in memory from one read of the company's custom roles, so a
     * large company costs three queries plus one department listing, not one
     * per person. A tenant-api failure throws, like decide(): a wrong "who
     * they reach" is worse than an error on the screen.
     */
    static async listScopes(auth: IAuth): Promise<ScopeListRow[]> {
        const company_uuid = String(auth.company_uuid ?? "");
        const [users, customRoles, { byUuid }, groups] = await Promise.all([
            User.findAll({
                where: { company_uuid },
                attributes: ["uuid", "site_uuid", "role", "role_uuid", "custom_role_uuid", "settings"],
                raw: true,
            }) as Promise<any[]>,
            CustomRole.findAll({ where: { company_uuid }, attributes: ["uuid", "role_uuid"], raw: true }) as Promise<any[]>,
            RoleResolverService.systemRoles(),
            this.groups(auth),
        ]);
        const managedBy = new Map<string, { uuid: string; name: string }[]>();
        const memberOf = new Map<string, string[]>();
        for (const group of groups) {
            for (const member of group.member_uuids) {
                const list = memberOf.get(member) ?? [];
                list.push(group.uuid);
                memberOf.set(member, list);
            }
            if (!group.manager_uuid) continue;
            const list = managedBy.get(group.manager_uuid) ?? [];
            list.push({ uuid: group.uuid, name: group.name });
            managedBy.set(group.manager_uuid, list);
        }
        const customParent = new Map<string, string>();
        for (const row of customRoles) customParent.set(String(row.uuid), String(row.role_uuid ?? ""));

        const roleOf = (row: any): SystemRoleKey | null => {
            const viaCustom = row.custom_role_uuid ? byUuid.get(customParent.get(String(row.custom_role_uuid)) ?? "")?.key : null;
            if (viaCustom) return viaCustom;
            const viaRole = row.role_uuid ? byUuid.get(String(row.role_uuid))?.key : null;
            if (viaRole) return viaRole;
            const text = String(row.role ?? "").trim();
            if (isUuidLike(text)) {
                const direct = byUuid.get(text)?.key;
                if (direct) return direct;
                const parent = byUuid.get(customParent.get(text) ?? "")?.key;
                if (parent) return parent;
            }
            return normaliseSystemRole(text);
        };

        return users.map((row) => {
            const uuid = String(row.uuid);
            const system_role = roleOf(row);
            const admin_scope = scopeFromSettings(parseJson(row.settings));
            const site_uuid = row.site_uuid ? String(row.site_uuid) : null;
            const managed_groups = managedBy.get(uuid) ?? [];
            const managed_group_uuids = managed_groups.map((group) => group.uuid);
            const member_group_uuids = memberOf.get(uuid) ?? [];
            const { scope, source } = effectiveScope({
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
    }
}
