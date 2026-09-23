#!/usr/bin/env python3
"""default-api: close the unauthenticated people lookup, and put the seat routes under a guard.

Parity sheet rows 29 (People directory) and 33 (Licences / seats), lane C.
Applies to the COMPILED dist on the API host 104.194.8.181 (hostname `reliablesite`):

    dist/routers/userRoute.js

ONE enforcing change, THREE measuring ones. Nothing else is touched.

------------------------------------------------------------------------------
1. POST /api/user/info/via/email  --  ENFORCED, because there is nothing to break
------------------------------------------------------------------------------
Today this route carries no authentication middleware at all. It takes an
e-mail address and returns that person's company record: the company uuid, the
company's *internal database name* (`db_name`, e.g. `mcm_1788249250757`), its
payment status, plan name, plan dates, the amount, the postal address and the
seat count -- plus the whole plan object with its rate-card uuids.

Proven live, 20 Sep 2026, from the public endpoint https://api2.mycountrymobile.com
with no token at all:

    POST /api/user/info/via/email {"email":"<an address that is not a user>"}
        -> HTTP 422 {"message":"Cannot read properties of null (reading 'company_uuid')"}
           (it reached the handler and threw; it was not stopped by a wall)
    POST /api/user/info/via/email {"email":"<the account owner's own address>"}
        -> HTTP 200, company_info incl. db_name, payment_status, address, total_licenses
    CONTROL, same client, same moment:
    POST /api/user/list          -> HTTP 401 {"message":"Authorization header missing"}
           (so the 422 above is not an auth refusal -- the wall exists and this
            route is simply not behind it)

Adding the wall is safe, and that is measured rather than assumed:
  * frontend:  grep for "info/via/email" and "infoViaEmail" across src/ -> 0 files.
               CONTROL: the same grep for "user/list" -> 3+ files. The zero is real.
  * live:      grep across /var/www/prod/default-api/logs/requests-2026-09-1[3-9].log
               and -20 -> 2 hits, both from this session's own two probes above,
               8 days of traffic.
               CONTROL: "/api/user/list" in the same files -> 201,248 hits.

So: no screen calls it, no customer calls it, and it hands out a tenant's
database name to anyone on the internet who knows one e-mail address. It goes
behind AuthMiddleware and stays there.

------------------------------------------------------------------------------
2. POST /api/user/licenses, /revoke-license, /buy-license  --  REPORT MODE
------------------------------------------------------------------------------
All three carry AuthMiddleware and nothing else: no RequireAdminRole, no
RequirePermission, no ScopeListFilter.

  /licenses        returns every licensed colleague's uuid, role, extension,
                   first and last name, e-mail, phone and profile, together with
                   their custom role's full permission JSON -- to any signed-in
                   person in the company, an AGENT included. It is a second,
                   unguarded way to read the People directory, and the scope
                   filter that the owner has decided must govern lists does not
                   run on it.
  /revoke-license  flips `is_license_revoked` on any seat in the caller's company
                   and, when the body carries one, writes `user_uuid` onto that
                   seat WITHOUT checking the target belongs to the company.
  /buy-license     is a purchase. Billing is the owner's lane (docs/BUILD-SCOPE.md
                   section 2), so this patch does NOT touch it. It is named here
                   only so the next reader knows the omission was deliberate.

These three get `{ mode: "report" }` guards, the same shape as the 100 already
running (see patch_permissions_shadow.py and docs/BUILD-SERVICE-HARDENING-2026-09-20.md).
They refuse nobody. They write

    permissionGuard: report mode, would have refused {...}

so the owner's developer can read, from real traffic, exactly who would lose the
seats screen before anything is enforced. Flipping them later is a one-word
change and must be tested attack-and-control, per section 4.6 of that document.

WHY NOT ENFORCE THESE NOW: the built-in permission trees on 181 cannot support
it yet. `account_setting.access.USER.action.view` is true for AGENT, MANAGER and
SUB-ADMIN alike on 14 of the 17 plans, because their `role_features` trees are
identical (and on the Basic plan there are no `role_features` rows at all, so
all three fall through to `roles.permission`, where the blobs are byte-identical,
md5 58d14521348f1ce18c031d9bcfb22a83). Enforcing a key that every role holds
changes nothing; the tree has to be corrected first. That is a data change and
it is written up as a migration, not smuggled into a route patch.

------------------------------------------------------------------------------
MIDDLEWARE CHAIN, named because a Q-2 test once reported three false failures
------------------------------------------------------------------------------
For every route below, after this patch:

    helmet -> express-mongo-sanitize -> hpp -> AppRateLimit (/api/* only)
      -> Logger -> AuditTrail(PEOPLE_RULES)   [userRoute.use, so all of them]
      -> AuthMiddleware
      -> RequirePermission({mode:"report"})   [routes 2 only]
      -> handler

There is no `validate()` on any of these four routes, so nothing can die at a
422 before reaching the gate. That was checked, not assumed.

------------------------------------------------------------------------------
Usage
------------------------------------------------------------------------------
    python3 patch_people_access_holes.py [DIST_DIR]            # CHECKS ONLY (default)
    python3 patch_people_access_holes.py --apply [DIST_DIR]    # actually writes

`--check` is the default on purpose: board P0-21. Five scripts in
backend-patches/fs-xml-api/ still apply on sight; this is not a sixth.

Idempotent: a second --apply run prints ALREADY APPLIED and changes nothing.
Backs up in the same operation, and runs `node --check` on the staged file
before anything is replaced.

Rollback:  python3 patch_people_access_holes.py --rollback [DIST_DIR]

After applying, the owner's developer restarts the service; a file on disk is
not a file in the running process.
"""
import os
import shutil
import subprocess
import sys
import time

DEFAULT_DIST = "/var/www/prod/default-api/dist"
REL = "routers/userRoute.js"
MARKER = "/*MCM_PEOPLE_ACCESS_V1*/"

AUTH = "AuthMiddleware_1.default"
CE = "(0, responseHelper_1.catchErrors)"
RP = "(0, PermissionGuard_1.RequirePermission)"
PEOPLE = "account_setting.access.USER.action"
REPORT = '{ mode: "report" }'

# The md5 of routers/userRoute.js as read from 181 on 20 Sep 2026, before this
# patch. Advisory only: the anchor checks below are what actually decide, because
# another patch landing on this file first would change the hash without
# invalidating our anchors.
KNOWN_PREIMAGE_MD5 = "ac41dd7ede656e708d5925be91fea952"

EDITS = [
    # 1. the unauthenticated lookup, enforced.
    (
        'userRoute.post("/info/via/email", %s(Main.infoViaEmail));' % CE,
        MARKER
        + '/* Was reachable with no token at all: an e-mail address in, a company\n'
        + '   record out, including the tenant\'s own database name. No screen and no\n'
        + '   customer has called it in eight days of request logs. */\n'
        + 'userRoute.post("/info/via/email", %s, %s(Main.infoViaEmail));' % (AUTH, CE),
    ),
    # 2. the seat routes, measured.
    (
        'userRoute.post("/licenses", %s, %s(Main.companyLicenseList));' % (AUTH, CE),
        MARKER
        + '/* A second, unguarded read of the People directory: every colleague\'s\n'
        + '   name, e-mail, phone, role and custom-role permission tree. Report mode\n'
        + '   until the role trees can tell an agent from a location admin. */\n'
        + 'userRoute.post("/licenses", %s, %s("%s.view", %s), %s(Main.companyLicenseList));'
        % (AUTH, RP, PEOPLE, REPORT, CE),
    ),
    (
        'userRoute.post("/revoke-license", %s, %s(Main.revokeCompanyLicense));' % (AUTH, CE),
        MARKER
        + '/* Revoking or re-pointing a seat is editing people. Report mode first;\n'
        + '   see the note above about the trees. The unchecked `user_uuid` write in\n'
        + '   the handler is a separate fix and is NOT made here. */\n'
        + 'userRoute.post("/revoke-license", %s, %s("%s.edit", %s), %s(Main.revokeCompanyLicense));'
        % (AUTH, RP, PEOPLE, REPORT, CE),
    ),
]

# RequirePermission has to be required in this file; it is not today.
IMPORT_ANCHOR = 'const PermissionGuard_1 = require("../middlewares/PermissionGuard");'


def read(path):
    with open(path, encoding="utf-8") as handle:
        return handle.read()


def resolve(argv):
    args = [a for a in argv if not a.startswith("--")]
    return args[0] if args else DEFAULT_DIST


def rollback(dist):
    path = os.path.join(dist, REL)
    backups = sorted(
        p for p in os.listdir(os.path.dirname(path))
        if p.startswith(os.path.basename(path) + ".bak-peopleaccess-")
    )
    if not backups:
        print("no backup from this patch found beside", path)
        return 3
    newest = os.path.join(os.path.dirname(path), backups[-1])
    if MARKER not in read(path):
        print("not applied (no marker); nothing to roll back:", path)
        return 0
    if MARKER in read(newest):
        print("REFUSING: the newest backup already carries the marker:", newest)
        return 3
    shutil.copy2(path, path + ".pre-rollback-%s" % time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(newest, path)
    after = read(path)
    if MARKER in after:
        print("rollback did NOT remove the marker - check by hand")
        return 4
    for old, _new in EDITS:
        if after.count(old) != 1:
            print("rollback restored a file that does not match the original anchors:", old[:60])
            return 4
    print("rolled back from", newest)
    print("the original is proven restored: marker gone, all 3 anchors back exactly once")
    print("restart default-api for it to take effect")
    return 0


def main():
    apply = "--apply" in sys.argv
    if "--rollback" in sys.argv:
        return rollback(resolve(sys.argv[1:]))

    dist = resolve(sys.argv[1:])
    path = os.path.join(dist, REL)
    if not os.path.isfile(path):
        print("no such file:", path)
        return 2

    text = read(path)

    if MARKER in text:
        missing = [old for old, new in EDITS if new not in text]
        if missing:
            print("PARTIAL state - the marker is present but %d edit(s) are not. Refusing." % len(missing))
            for old in missing:
                print("   missing:", old[:70])
            return 3
        print("ALREADY APPLIED:", path)
        print("nothing changed")
        return 0

    for old, _new in EDITS:
        found = text.count(old)
        if found != 1:
            print("ANCHOR found %d times (need exactly 1): %r" % (found, old[:80]))
            return 3

    if IMPORT_ANCHOR in text:
        print("note: PermissionGuard is already required in this file; the import will not be added again")
    elif 'const RoleGuard_1 = require("../middlewares/RoleGuard");' not in text:
        print("cannot find a place to add the PermissionGuard require - refusing")
        return 3

    if apply:
        staged = text
        if IMPORT_ANCHOR not in staged:
            staged = staged.replace(
                'const RoleGuard_1 = require("../middlewares/RoleGuard");',
                'const RoleGuard_1 = require("../middlewares/RoleGuard");\n' + MARKER + IMPORT_ANCHOR,
                1,
            )
        for old, new in EDITS:
            staged = staged.replace(old, new, 1)

        tmp = path + ".peopleaccess.tmp.js"
        with open(tmp, "w", encoding="utf-8") as handle:
            handle.write(staged)
        if subprocess.call(["node", "--check", tmp]) != 0:
            os.remove(tmp)
            print("node --check FAILED on the staged file; nothing was replaced")
            return 4

        stamp = time.strftime("%Y%m%d-%H%M%S")
        backup = "%s.bak-peopleaccess-%s" % (path, stamp)
        shutil.copy2(path, backup)
        os.replace(tmp, path)
        print("applied:", path)
        print("backup :", backup)
        print("RESTART default-api, then confirm behaviourally:")
        print('  curl -s -o /dev/null -w "%{http_code}\\n" -X POST https://api2.mycountrymobile.com/api/user/info/via/email \\')
        print("       -H 'Content-Type: application/json' -d '{\"email\":\"anything@example.invalid\"}'   # expect 401")
        print("  and the SAME request with a valid Authorization header                                  # expect 422/200, not 401")
        return 0

    print("CHECK ONLY (pass --apply to write). Target:", path)
    print("  preimage md5 :", subprocess.run(["md5sum", path], capture_output=True, text=True).stdout.split()[0])
    print("  expected     :", KNOWN_PREIMAGE_MD5, "(advisory)")
    print("  marker       : absent")
    print("  anchors      : all %d found exactly once" % len(EDITS))
    print("  import       :", "already present" if IMPORT_ANCHOR in text else "will be added")
    print("nothing was written")
    return 0


if __name__ == "__main__":
    sys.exit(main())
