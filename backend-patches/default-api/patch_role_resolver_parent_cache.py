"""Stage C (roles), gateway RoleResolverService: two changes in one file.

P4 - cache a custom role's parent for a minute, per company.
    The workday guard (and the admin-scope check behind it) resolve the caller
    on every request. The PREDEFINED roles and the permission trees were
    already cached; custom_roles.findOne for the caller's custom_role_uuid was
    not, so a custom-role caller cost one MySQL query per request on every
    duty / agent-day route. Measured: 1 query per request before; 0 once warm
    after (default-api tests/workdayGuard.integration.test.ts, "P4 ..." case).

P3(c) - a dangling custom role never falls back to the free-text column.
    resolveIdentity read users.role as a key when custom_role_uuid pointed at
    nothing (deleted role, another company's role, or a parent that is not a
    system role). On such a row the text is the custom role's old NAME - that
    is how it used to be written - so a role once named "ADMIN" came back as
    the owner the moment it was deleted. Now: the custom role is tried, then
    role_uuid (an id, still trusted), and if neither resolves the identity is
    unresolved (helpers/roleGuard fails closed; WorkdayPermissionGuard reads
    the AGENT column - see patch_workday_guard_unresolved_custom_role.py).
    Rows with NO custom role keep the text fallback as before (half the live
    rows depend on it). Live sizing 10 Sep (read-only): 4089 users, 23 with a
    custom role, 0 dangling, 0 text-only owners - no live row changes answer.

Applied to the COMPILED dist on the gateway (api2 / default-api):
    dist/services/RoleResolverService.js   four in-place edits

Source of truth: default-api src/services/RoleResolverService.ts as
role-resolver-stagec.src.patch (beside this file) leaves it; the JS below is
what tsc (target es6, commonjs) emits for it.

Usage:  cd /var/www/prod/default-api && python3 patch_role_resolver_parent_cache.py [--check] [ROOT]
Idempotent: each edit reports "already applied" on a second run.
Proved on a copy of the live file (md5 0d7ce4cf6d67f506138da81ffe4be0ba, 10 Sep): ledger N-44-C.
"""
import subprocess
import sys
from pathlib import Path

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
ROOT = Path(ARGS[0]) if ARGS else Path(".")
CHECK = "--check" in sys.argv

FILE = ROOT / "dist/services/RoleResolverService.js"

EDITS = [
    (
        "cache constants",
        "CUSTOM_PARENT_CACHE_MS = 60",
        "const SYSTEM_ROLE_CACHE_MS = 60 * 1000;\nlet cache = null;\n",
        "const SYSTEM_ROLE_CACHE_MS = 60 * 1000;\n"
        "/* A custom role's parent, per company, for a minute. The workday guard and\n"
        "   the admin-scope check both resolve the caller on every request, and this\n"
        "   was the one lookup on that path that still reached the database each time\n"
        "   (the PREDEFINED roles and the permission trees were already cached). A\n"
        "   parent change on a custom role therefore takes up to a minute to reach a\n"
        "   decision - the trees already take half of one. clearCache() drops it. */\n"
        "const CUSTOM_PARENT_CACHE_MS = 60 * 1000;\n"
        "const customParentCache = new Map();\n"
        "let cache = null;\n",
    ),
    (
        "clearCache",
        "clearCustomRoleCache(",
        "    static clearCache() {\n        cache = null;\n    }\n",
        "    static clearCache() {\n        cache = null;\n        customParentCache.clear();\n    }\n"
        "    /** Forget one company's cached custom-role parents (a role was edited), or all of them. */\n"
        "    static clearCustomRoleCache(company_uuid) {\n"
        "        if (!company_uuid) {\n            customParentCache.clear();\n            return;\n        }\n"
        "        const prefix = `${company_uuid}:`;\n"
        "        for (const key of Array.from(customParentCache.keys())) {\n"
        "            if (key.startsWith(prefix))\n                customParentCache.delete(key);\n        }\n    }\n",
    ),
    (
        "customRoleParent",
        "const cacheKey = `${company_uuid}:${id}`",
        "    /** The system role a custom role hangs off, scoped to the company. */\n"
        "    static customRoleParent(custom_role_uuid, company_uuid) {\n"
        "        return __awaiter(this, void 0, void 0, function* () {\n"
        "            var _a, _b;\n"
        '            const id = String(custom_role_uuid !== null && custom_role_uuid !== void 0 ? custom_role_uuid : "").trim();\n'
        "            if (!id)\n                return null;\n"
        "            const row = yield CustomRole_1.default.findOne({\n"
        "                where: { uuid: id, company_uuid },\n"
        '                attributes: ["uuid", "name", "role_uuid"],\n'
        "                raw: true,\n            });\n"
        "            if (!row)\n                return null;\n"
        "            return {\n"
        "                customRoleUuid: String(row.uuid),\n"
        '                name: String((_a = row.name) !== null && _a !== void 0 ? _a : ""),\n'
        '                parentRoleUuid: String((_b = row.role_uuid) !== null && _b !== void 0 ? _b : ""),\n'
        "                systemRole: yield this.systemRoleFromRoleUuid(row.role_uuid),\n"
        "            };\n        });\n    }\n",
        "    /** The system role a custom role hangs off, scoped to the company.\n"
        "        Cached per company for a minute (CUSTOM_PARENT_CACHE_MS, note above);\n"
        "        a miss (no such role in this company) is cached too. */\n"
        "    static customRoleParent(custom_role_uuid, company_uuid) {\n"
        "        return __awaiter(this, void 0, void 0, function* () {\n"
        "            var _a, _b;\n"
        '            const id = String(custom_role_uuid !== null && custom_role_uuid !== void 0 ? custom_role_uuid : "").trim();\n'
        "            if (!id)\n                return null;\n"
        "            const cacheKey = `${company_uuid}:${id}`;\n"
        "            const hit = customParentCache.get(cacheKey);\n"
        "            if (hit && Date.now() - hit.at < CUSTOM_PARENT_CACHE_MS)\n                return hit.value;\n"
        "            const row = yield CustomRole_1.default.findOne({\n"
        "                where: { uuid: id, company_uuid },\n"
        '                attributes: ["uuid", "name", "role_uuid"],\n'
        "                raw: true,\n            });\n"
        "            const value = !row\n                ? null\n                : {\n"
        "                    customRoleUuid: String(row.uuid),\n"
        '                    name: String((_a = row.name) !== null && _a !== void 0 ? _a : ""),\n'
        '                    parentRoleUuid: String((_b = row.role_uuid) !== null && _b !== void 0 ? _b : ""),\n'
        "                    systemRole: yield this.systemRoleFromRoleUuid(row.role_uuid),\n"
        "                };\n"
        "            customParentCache.set(cacheKey, { at: Date.now(), value });\n"
        "            return value;\n        });\n    }\n",
    ),
    (
        "resolveIdentity: a dangling custom role does not read the text column",
        "untrustedText",
        "            if (row.custom_role_uuid) {\n"
        "                const custom = yield this.customRoleParent(row.custom_role_uuid, company_uuid);\n"
        "                if (custom === null || custom === void 0 ? void 0 : custom.systemRole) {\n"
        "                    identity.systemRole = custom.systemRole;\n"
        "                    return identity;\n"
        "                }\n"
        "            }\n"
        "            if (row.role_uuid) {\n"
        "                const key = yield this.systemRoleFromRoleUuid(row.role_uuid);\n"
        "                if (key) {\n"
        "                    identity.systemRole = key;\n"
        "                    return identity;\n"
        "                }\n"
        "            }\n",
        "            let untrustedText = false;\n"
        "            if (row.custom_role_uuid) {\n"
        "                const custom = yield this.customRoleParent(row.custom_role_uuid, company_uuid);\n"
        "                if (custom === null || custom === void 0 ? void 0 : custom.systemRole) {\n"
        "                    identity.systemRole = custom.systemRole;\n"
        "                    return identity;\n"
        "                }\n"
        "                /* The custom role is gone, belongs to another company, or hangs\n"
        "                   off no system role. The free-text column on such a row is the\n"
        "                   custom role's old NAME (that is how it was written), so it must\n"
        "                   not be read as a key below: a person whose custom role had been\n"
        "                   deleted came back as the owner when that name was \"ADMIN\". */\n"
        "                untrustedText = true;\n"
        "            }\n"
        "            if (row.role_uuid) {\n"
        "                const key = yield this.systemRoleFromRoleUuid(row.role_uuid);\n"
        "                if (key) {\n"
        "                    identity.systemRole = key;\n"
        "                    return identity;\n"
        "                }\n"
        "            }\n"
        "            if (untrustedText) {\n"
        "                console.warn(`RoleResolverService: user ${row.uuid} custom_role_uuid ${row.custom_role_uuid} does not resolve in company ${company_uuid}; users.role (\"${row.role}\") not read`);\n"
        "                return identity;\n"
        "            }\n",
    ),
]


def main():
    if not FILE.exists():
        raise SystemExit(f"{FILE}: not found")
    src = FILE.read_text(encoding="utf-8")
    todo = []
    for name, marker, old, new in EDITS:
        if marker in src:
            print(f"{FILE}: {name}: already applied")
            continue
        n = src.count(old)
        if n != 1:
            raise SystemExit(f"{FILE}: anchor '{name}' matched {n} times, expected 1")
        todo.append((name, old, new))
    if not todo:
        return
    if CHECK:
        for name, _, _ in todo:
            print(f"{FILE}: {name}: would apply")
        return
    backup = FILE.with_suffix(".js.bak-stagec")
    backup.write_text(src, encoding="utf-8")
    for name, old, new in todo:
        src = src.replace(old, new, 1)
        print(f"{FILE}: {name}: applied")
    FILE.write_text(src, encoding="utf-8")
    r = subprocess.run(["node", "--check", str(FILE)], capture_output=True, text=True)
    if r.returncode != 0:
        FILE.write_text(backup.read_text(encoding="utf-8"), encoding="utf-8")
        raise SystemExit("node --check failed; file restored:\n" + r.stderr)
    print(f"{FILE}: written (backup {backup})")


if __name__ == "__main__":
    main()
