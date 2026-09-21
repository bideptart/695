#!/usr/bin/env python3
"""Dist patcher for the API guard truth lane. Two independent, separately named fixes.

  didw-list       POST /api/didw/list gains AuthMiddleware.
                  target: dist/routers/didWRoute.js
  settings-admin  POST /api/tenant/user/company-settings/save gains RequireAdminRole.
                  target: dist/routers/TenantRouter/tenantCompanySettings.js

SAFETY
  * --check is the DEFAULT: reads, reports, writes nothing.
  * The write and its backup happen in the same operation.
  * Refuses a file it was not written for: the expected md5 of the UNPATCHED file
    is pinned, every anchor must match exactly once, and sentinels must be present.
  * Idempotent: an already-patched file is reported and left alone, exit 0.
  * node --check is run after writing; on failure the backup is restored.

Read from the live bytes on 181 (reliablesite, /var/www/prod/default-api) 21 Sep 2026.
"""
import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import time

MARKER = "MCM_API_GUARD_TRUTH_V1"

FIXES = {
    "didw-list": {
        "rel": "routers/didWRoute.js",
        # md5 of the file as it stood on 181 before this patch
        "md5_before": "a6abd6de3db828d4736b3e1c794bb8f7",
        "anchor": 'didRoute.post("/list", (0, responseHelper_1.catchErrors)(list));',
        "replace": (
            '/*' + MARKER + '*/'
            'didRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(list));'
        ),
        # must already be present, or the file is not the one we mean
        "sentinels": [
            "const AuthMiddleware_1 = ",
            'didRoute.post("/create-order", AuthMiddleware_1.default',
            'didRoute.get("/country-list", (0, responseHelper_1.catchErrors)(countryList));',
        ],
        "what": "POST /api/didw/list requires a signed-in caller",
    },
    "settings-admin": {
        "rel": "routers/TenantRouter/tenantCompanySettings.js",
        "md5_before": "f4e1d0f0608908409aad6fab15b8f291",
        "anchor": (
            'tenantCompanySettingsRoute.post("/user/company-settings/save", '
            'AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)'
            '("phone_system_action.action.edit"), '
            '(0, CompanySettingsSectionGuard_1.RequireCompanySectionPermission)(), '
            '(0, responseHelper_1.catchErrors)(save));'
        ),
        # Admin role OR the section's own permission key. A section that carries its own
        # key (campaign_timers, break_reasons, duty_policy) is decided by that key in
        # RequireCompanySectionPermission below, so an AGENT-parent custom role that was
        # granted breaks.reasons.manage on the Roles screen is not refused by role name.
        # Every other section, which has no key at all, still needs an administrator.
        "replace": (
            '/*' + MARKER + '*/'
            'tenantCompanySettingsRoute.post("/user/company-settings/save", '
            'AuthMiddleware_1.default, mcmAdminUnlessSectionKeyed, '
            '(0, PermissionGuard_1.RequirePermission)'
            '("phone_system_action.action.edit"), '
            '(0, CompanySettingsSectionGuard_1.RequireCompanySectionPermission)(), '
            '(0, responseHelper_1.catchErrors)(save));'
        ),
        "sentinels": [
            'const CompanySettingsSectionGuard_1 = ',
            'tenantCompanySettingsRoute.post("/user/company-settings/list"',
            'tenantCompanySettingsRoute.post("/user/company-settings/get"',
        ],
        # this fix also needs an import added; the token is the require line itself,
        # never the bare symbol - the replacement above already contains that symbol.
        "needs_import": (
            'const CompanySettingsSectionGuard_1 = require("../../middlewares/CompanySettingsSectionGuard");',
            'const CompanySettingsSectionGuard_1 = require("../../middlewares/CompanySettingsSectionGuard");\n'
            'const RoleGuard_1 = require("../../middlewares/RoleGuard");\n'
            '/*' + MARKER + '*/const mcmAdminUnlessSectionKeyed = (req, res, next) => '
            '((CompanySettingsSectionGuard_1.SECTION_PERMISSION_KEYS || {})'
            '[String(((req.body || {}).section) || "").trim()] '
            '? next() : RoleGuard_1.RequireAdminRole(req, res, next));',
            'mcmAdminUnlessSectionKeyed =',
        ),
        "what": "only an administrator may save a company settings section",
    },
    "didroute-keys": {
        "rel": "routers/didRoute.js",
        "md5_before": "b6e56b547b736310cc0a9a8dc78c53cf",
        # every occurrence, and the count is pinned
        "replace_all": ("virtual_numbers.access.VIRTUAL_NUMBER.action.", "virtual_numbers.action."),
        "expect_count": 11,
        "sentinels": [
            "PermissionGuard_1.RequirePermission",
            'didRoute.post("/create-order", AuthMiddleware_1.default',
        ],
        "what": "11 Numbers guard keys corrected to the shape the seeded trees store",
    },
    "callqueue-keys": {
        "rel": "routers/callQueueRoute.js",
        "md5_before": "e409dee03a3ed6bf5bbe3fd772c090f4",
        # access.QUEUE stays: it is the boolean area gate. Only the verb path moves.
        "replace_all": ("phone_system_action.access.QUEUE.action", "phone_system_action.action"),
        "expect_count": 5,
        "sentinels": [
            "mcmAddOrEdit",
            "const mcmShadow = { mode: \"report\" }",
        ],
        "what": "Call-queue guard keys corrected (2 live call sites, 3 in dead commented wiring)",
    },
}


def md5(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def undefined_modules(text):
    """Every `Foo_1.` used must have a `const Foo_1 = require(...)`.

    node --check only proves the file parses; it would happily accept a
    reference to a module that was never imported, and the route would then
    throw at runtime. This catches that.
    """
    import re
    used = set(re.findall(r"\b([A-Za-z][A-Za-z0-9]*_1)\s*\.", text))
    declared = set(re.findall(r"const\s+([A-Za-z][A-Za-z0-9]*_1)\s*=", text))
    return sorted(used - declared)


def node_check(path):
    try:
        subprocess.run(["node", "--check", path], check=True,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        return True, ""
    except FileNotFoundError:
        return True, "node not on PATH; syntax not checked"
    except subprocess.CalledProcessError as exc:
        return False, exc.stderr.decode("utf-8", "replace").strip()


def run_fix(name, fix, root, apply_it):
    path = os.path.join(root, "dist", fix["rel"])
    print(f"\n--- {name}: {fix['what']}")
    print(f"    file: {path}")
    if not os.path.isfile(path):
        print("    REFUSED: file not found")
        return 1

    text = open(path, encoding="utf-8").read()
    digest = md5(path)
    print(f"    md5 now : {digest}")

    if MARKER in text:
        print("    already patched (marker present) - nothing to do")
        return 0

    if digest != fix["md5_before"]:
        print(f"    REFUSED: expected unpatched md5 {fix['md5_before']}")
        print("    The file has drifted from the bytes this patch was written for.")
        return 1

    for sentinel in fix["sentinels"]:
        if sentinel not in text:
            print(f"    REFUSED: sentinel missing -> {sentinel[:60]}")
            return 1
    print(f"    sentinels: {len(fix['sentinels'])}/{len(fix['sentinels'])} present")

    if "replace_all" in fix:
        old, repl = fix["replace_all"]
        count = text.count(old)
        if count != fix["expect_count"]:
            print(f"    REFUSED: found {count} occurrence(s), expected exactly {fix['expect_count']}")
            return 1
        print(f"    occurrences: exactly {count}, as expected")
        new = text.replace(old, repl) + f"\n/*{MARKER}*/\n"
    else:
        count = text.count(fix["anchor"])
        if count != 1:
            print(f"    REFUSED: anchor matched {count} times, expected exactly 1")
            return 1
        print("    anchor  : matched exactly once")
        new = text.replace(fix["anchor"], fix["replace"], 1)
    if "needs_import" in fix:
        find, repl, token = fix["needs_import"]
        if token not in new:
            if new.count(find) != 1:
                print(f"    REFUSED: import anchor matched {new.count(find)} times, expected 1")
                return 1
            new = new.replace(find, repl, 1)
            print("    import  : RoleGuard_1 added")

    missing = undefined_modules(new)
    if missing:
        print(f"    REFUSED: patched text would reference un-imported module(s): {missing}")
        return 1
    print("    imports : every X_1 symbol used is declared")

    if not apply_it:
        print("    DRY RUN - nothing written. Re-run with --apply.")
        return 0

    backup = f"{path}.bak-apiguard-{time.strftime('%Y%m%d-%H%M%S')}"
    shutil.copy2(path, backup)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(new)
    print(f"    backup  : {backup}")
    print(f"    md5 new : {md5(path)}")

    good, why = node_check(path)
    if not good:
        shutil.copy2(backup, path)
        print(f"    SYNTAX ERROR - restored from backup. {why}")
        return 1
    print(f"    node --check: ok{' (' + why + ')' if why else ''}")
    return 0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("root", nargs="?", default="/var/www/prod/default-api")
    parser.add_argument("--apply", action="store_true", help="write (default is a dry run)")
    parser.add_argument("--check", action="store_true", help="explicit dry run (the default)")
    parser.add_argument("--only", choices=sorted(FIXES), help="run one fix only")
    args = parser.parse_args()

    apply_it = args.apply and not args.check
    print(f"root: {args.root}")
    print(f"mode: {'APPLY' if apply_it else 'CHECK (dry run)'}")

    names = [args.only] if args.only else sorted(FIXES)
    bad = 0
    for name in names:
        bad += run_fix(name, FIXES[name], args.root, apply_it)

    print()
    if bad:
        print(f"FAILED: {bad} fix(es) refused or errored. Nothing was reloaded.")
        return 1
    print("OK." if apply_it else "Dry run clean.")
    print("The running process is NOT reloaded by this script.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
