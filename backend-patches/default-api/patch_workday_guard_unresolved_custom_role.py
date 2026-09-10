"""Stage C / P3(c), gateway WorkdayPermissionGuard: a custom role on the
row that resolved to nothing reads the AGENT column and is forwarded as AGENT.

The guard used `context.systemRole ?? auth.role`: when RoleResolverService
could not resolve the caller it fell back to the free-text users.role string,
which on a row that carries a custom_role_uuid is the custom role's old NAME.
With patch_role_resolver_parent_cache.py (which stops the resolver reading
that text for a dangling custom role) this is the other half: the guard
decides on the narrowest column and campaign-api is told "AGENT", never the
text. Rows with no custom role keep the fallback as before.

Applied to the COMPILED dist on the gateway (api2 / default-api):
    dist/middlewares/WorkdayPermissionGuard.js   one in-place edit

The live guard (md5 070f1d63..., 10 Sep) is the 9 Sep build; the same two
lines exist in the newer source (src/middlewares/WorkdayPermissionGuard.ts,
see workday-guard-stagec.src.patch beside this file), so the rule carries
over to whichever build is installed next.

Usage:  cd /var/www/prod/default-api && python3 patch_workday_guard_unresolved_custom_role.py [--check] [ROOT]
Idempotent. Proved on a copy of the live file: ledger N-44-C.
"""
import subprocess
import sys
from pathlib import Path

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
ROOT = Path(ARGS[0]) if ARGS else Path(".")
CHECK = "--check" in sys.argv

FILE = ROOT / "dist/middlewares/WorkdayPermissionGuard.js"
MARKER = "context.customRoleUuid"
OLD = (
    "            systemRole = context.systemRole;\n"
    "            role = (_b = context.systemRole) !== null && _b !== void 0 ? _b : auth.role;\n"
)
NEW = (
    "            systemRole = context.systemRole;\n"
    "            if (!systemRole && context.customRoleUuid) {\n"
    "                /* A custom role on the row that resolved to nothing (deleted,\n"
    "                   another company's, parentless): the narrowest column, and\n"
    "                   AGENT is what is forwarded - never the free-text string,\n"
    "                   which on such a row is the custom role's old name. */\n"
    '                systemRole = "AGENT";\n'
    "            }\n"
    "            role = (_b = systemRole) !== null && _b !== void 0 ? _b : auth.role;\n"
)


def main():
    if not FILE.exists():
        raise SystemExit(f"{FILE}: not found")
    src = FILE.read_text(encoding="utf-8")
    if MARKER in src:
        print(f"{FILE}: already applied")
        return
    n = src.count(OLD)
    if n != 1:
        raise SystemExit(f"{FILE}: anchor matched {n} times, expected 1")
    if CHECK:
        print(f"{FILE}: would apply")
        return
    backup = FILE.with_suffix(".js.bak-stagec")
    backup.write_text(src, encoding="utf-8")
    FILE.write_text(src.replace(OLD, NEW, 1), encoding="utf-8")
    r = subprocess.run(["node", "--check", str(FILE)], capture_output=True, text=True)
    if r.returncode != 0:
        FILE.write_text(backup.read_text(encoding="utf-8"), encoding="utf-8")
        raise SystemExit("node --check failed; file restored:\n" + r.stderr)
    print(f"{FILE}: written (backup {backup})")


if __name__ == "__main__":
    main()
