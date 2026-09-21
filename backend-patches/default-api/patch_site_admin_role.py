"""TS-1b - offices are managed by administrators, like every other /policy route.

Applied to the COMPILED dist on 181 (104.194.8.181, hostname reliablesite):
    dist/routers/siteRoute.js

SEPARATE FROM THE TENANT SCOPING ON PURPOSE
-------------------------------------------
patch_site_tenant_scope.py closes the cross-tenant hole on its own: once the
controller scopes by company, no uuid from another tenant can be renamed or
deleted, whatever role the caller holds. THIS patch is about a different
question, inside one company: may a non-administrator who has been given the
SITE box on the Roles screen add, rename or delete the company's offices?

That is a product decision, not a security bug, so it ships as its own script
and its own approval. Do not run it because the other one was approved.

WHAT IT CHANGES
---------------
Live bytes, siteRoute.js md5 628695f002cbc64388e27a6b0134f9f0, 20 Sep 2026:

    :19  upsert  AuthMiddleware + RequirePermission(..., {mode:"report"})
    :20  delete  AuthMiddleware + RequirePermission(..., {mode:"report"})
    :23+ every /policy/* route carries RequireAdminRole    <- CONTROL

Report mode does not refuse, so today those two lines are `AuthMiddleware` and
nothing that says no. This patch adds `RequireAdminRole` to both, which is what
the fourteen /policy/* lines below them already do.

`RequireAdminRole` (middlewares/RoleGuard.js) admits ADMIN, MANAGER and
SUB-ADMIN on the caller's RESOLVED system role. AGENT and SUPERVISOR are
refused - helpers/roleGuard.js is explicit that a supervisor "configures
nothing".

WHO THIS COULD AFFECT, STATED PLAINLY
-------------------------------------
Anyone who is not ADMIN, MANAGER or SUB-ADMIN but whose custom role has
`account_setting.access.SITE.action.add/edit/delete` ticked would stop being
able to manage offices. Whether such a person exists on any of the 82 tenants
was NOT measured - reading the databases on 181 was refused by this session's
sandbox. Measure it before approving:

    SELECT ... FROM roles/custom_roles WHERE permission tree contains
    account_setting.access.SITE.action.edit AND parent system role
    NOT IN ('ADMIN','MANAGER','SUB-ADMIN');

If the answer is zero, this patch changes nothing any real person does today
and is pure hardening. If it is not zero, it is a deliberate removal of
something those people can do now, and the owner decides.

NOT TOUCHED
-----------
No guard MODE is changed. The two report-mode RequirePermission calls stay
exactly as they are - that is the security engineer's lane. This patch only
adds a role check in front of them.

Usage
-----
    python3 patch_site_admin_role.py [DIST_ROOT]            # dry run. THE DEFAULT.
    python3 patch_site_admin_role.py --apply [DIST_ROOT]    # the only form that writes

`--check` is accepted and means the same as the default: nothing is written.

Idempotent: a second run prints ALREADY APPLIED and leaves the md5 unchanged.
"""

import hashlib
import io
import os
import shutil
import sys
import time

DIST_DEFAULT = "/var/www/prod/default-api/dist"
TARGET_REL = "routers/siteRoute.js"
MARKER = "MCM_SITE_ADMIN_ROLE_V1"

OLD_UPSERT = """siteRoute.post("/upsert/:uuid?", AuthMiddleware_1.default, (req, res, next) => (0, PermissionGuard_1.RequirePermission)"""
NEW_UPSERT = """/*MCM_SITE_ADMIN_ROLE_V1 - offices are administered, like every /policy route below.*/
siteRoute.post("/upsert/:uuid?", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (req, res, next) => (0, PermissionGuard_1.RequirePermission)"""

OLD_DELETE = """siteRoute.delete("/delete/:uuid", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)"""
NEW_DELETE = """/*MCM_SITE_ADMIN_ROLE_V1*/
siteRoute.delete("/delete/:uuid", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequirePermission)"""

CONTROLS = (
    'const RoleGuard_1 = require("../middlewares/RoleGuard");',   # already imported
    'siteRoute.post("/list", AuthMiddleware_1.default,',          # list stays ungated
    'mode: "report"',                                             # modes must not move
)


def md5(path):
    return hashlib.md5(io.open(path, "rb").read()).hexdigest()


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    # Dry run is the DEFAULT. Writing needs --apply; --check is its old
    # spelling and still means the same thing.
    check_only = "--apply" not in sys.argv
    path = os.path.join(args[0] if args else DIST_DEFAULT, TARGET_REL)

    if not os.path.exists(path):
        raise SystemExit("ABORT: missing file: %s" % path)
    source = io.open(path, encoding="utf-8").read()
    print("file: %s" % path)
    print("md5 before: %s" % md5(path))

    if MARKER in source:
        print("ALREADY APPLIED - marker %s found %d time(s). Nothing written."
              % (MARKER, source.count(MARKER)))
        print("md5 after:  %s  (unchanged)" % md5(path))
        return 0

    modes_before = source.count('mode: "report"')
    admin_before = source.count("RoleGuard_1.RequireAdminRole")

    for label, anchor in (("upsert", OLD_UPSERT), ("delete", OLD_DELETE)):
        n = source.count(anchor)
        if n != 1:
            raise SystemExit(
                "ABORT: %s anchor matched %d times, expected exactly 1 - the compiled "
                "router has drifted; re-read it on 181." % (label, n))
    for control in CONTROLS:
        if control not in source:
            raise SystemExit("ABORT: control %r missing - wrong file?" % control)
    print("OK    both anchors matched once, %d controls present "
          "(%d /policy routes already use RequireAdminRole)" % (len(CONTROLS), admin_before))

    patched = source.replace(OLD_UPSERT, NEW_UPSERT, 1).replace(OLD_DELETE, NEW_DELETE, 1)

    if patched == source:
        raise SystemExit("ABORT: replacement produced no change")
    if patched.count("RoleGuard_1.RequireAdminRole") != admin_before + 2:
        raise SystemExit("ABORT: expected exactly 2 new RequireAdminRole call sites")
    if patched.count('mode: "report"') != modes_before:
        raise SystemExit("ABORT: this patch changed a guard MODE; it must not")
    if 'siteRoute.post("/list", AuthMiddleware_1.default, RoleGuard' in patched:
        raise SystemExit("ABORT: the role guard landed on /list; only upsert and delete")
    print("OK    post-conditions: +2 RequireAdminRole, %d report modes unchanged, /list ungated"
          % modes_before)

    if check_only:
        print("\n--check: the patch fits. NOTHING WRITTEN, NOTHING RELOADED.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path + ".bak-siteadminrole-" + stamp
    shutil.copy2(path, backup)        # backup and rewrite, one operation
    io.open(path, "w", encoding="utf-8").write(patched)
    print("backup: %s" % backup)
    print("PATCHED. md5 after: %s" % md5(path))
    return 0


if __name__ == "__main__":
    sys.exit(main())
