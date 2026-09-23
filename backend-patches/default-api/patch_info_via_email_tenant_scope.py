#!/usr/bin/env python3
"""default-api: scope POST /api/user/info/via/email to the CALLER's own company.

THIS IS THE HALF THAT WAS MISSING. Read this before running anything.

`patch_people_access_holes.py` (commit f01817c) put AuthMiddleware on this
route. An independent audit rejected that as incomplete and was right:

    Authentication is not authorisation.

Adding the wall stops an anonymous caller off the internet. It does NOT stop a
signed-in user of company A asking for a person in company B. The handler
resolved the target company from the e-mail address in the request body and
never read `req.auth` at all:

    const { email } = req.body;
    let user = (yield User_1.default.findOne({ where: { email } }));
    const model = yield Company_1.default.findOne({
        where: { uuid: user.company_uuid }, ... });

...and then answers with that company's uuid, payment_status, `db_name` (the
tenant's own internal database name, e.g. mcm_1788249250757), plan, plan dates,
amount, postal address and seat count. `db_name` is the key tenant-api takes,
and tenant-api authenticates nobody.

Evidence the absence is real and not a failed grep, control of the same shape:
`req.auth` appears 20 times in this same compiled controller -- including
`list()`, the very next method, which opens by destructuring
`req.auth.company_uuid` -- and 0 times inside `infoViaEmail`. Same file, same
class, same request object.

Measured on 104.194.8.181 (hostname `reliablesite`), 20 Sep 2026, read-only:
  dist/controllers/UserController.js   md5 b346ec0601c72e79bf94fdd17a98aa4d
  dist/routers/userRoute.js            md5 ac41dd7ede656e708d5925be91fea952
                                       (still the unpatched preimage: f01817c
                                        has NOT been applied to the live box)

------------------------------------------------------------------------------
WHAT THIS SCRIPT CHANGES -- one method, one file
------------------------------------------------------------------------------
`company_uuid` goes into the `User.findOne` WHERE clause, so the query itself
excludes other companies rather than a check running after the row is fetched.
Two refusals are added:

  * no caller company on the request      -> 403
  * no user matching e-mail AND company   -> 403

Both return exactly the same body. "That person is not in your company" and
"there is no such person" are deliberately indistinguishable: telling them apart
would turn this route into an address-enumeration oracle across all 82 tenants.

It also replaces the current behaviour for an unknown address, which is to
dereference null and return 422 carrying the internal string
"Cannot read properties of null (reading 'company_uuid')".

WHY `res.status(...).json(...)` AND NOT `super.sendError(...)`
--------------------------------------------------------------
TypeScript compiles `super.x` inside an async method into a `_super` object
built just above the `__awaiter` call. `infoViaEmail` has no such binding,
because the original never called super, and manufacturing one in a dist patch
is fragile. `BaseController.sendError` with `data = null` does exactly:

    res.status(statusCode).json({ success: false, message })

-- the `if (data)` branch is not taken, so no `data` key is emitted. The two
spellings produce byte-identical responses. `tests/verify-info-via-email-scope.sh`
asserts that equivalence rather than assuming it.

THE SOURCE COMMIT IS THE FIX; THIS IS ONLY CONTAINMENT
-------------------------------------------------------
Lane K proved why a dist patch alone is not enough: no source checkout on 215
held a security fix that was live on 181 (`MCM_NUMBER_POOL_V1` 7 files live vs 0
in all three checkouts, control `deleteDIDNumber` 5 in each). A rebuild from
source silently undoes this. The source twin is:

    repo   : /home/ucaas/UCAAS/mcm-repos/default-api   (bitbucket.org:mycountry/default-api.git)
    base   : 97553abacaa01ee334b987a049a3bc85f9d986ce
    commit : 88d657fc130ebafdb23b9eae5cbf58db0880d55e
    bundle : backend-patches/default-api/s1-tenant-scope-info-via-email.bundle

Apply BOTH, or neither is durable.

------------------------------------------------------------------------------
Usage
------------------------------------------------------------------------------
    python3 patch_info_via_email_tenant_scope.py [DIST_DIR]            # CHECKS ONLY (default)
    python3 patch_info_via_email_tenant_scope.py --apply [DIST_DIR]    # actually writes
    python3 patch_info_via_email_tenant_scope.py --rollback [DIST_DIR]

`--check` is the default on purpose: board P0-21.

Idempotent: a second --apply prints ALREADY APPLIED and changes nothing. Backs
up in the same operation, and runs `node --check` on the staged file before
anything is replaced.

After applying, the owner's developer restarts the service. A file on disk is
not a file in the running process: compare the file's mtime against the process
start time -- the process must be the newer of the two.
"""
import os
import shutil
import subprocess
import sys
import time

DEFAULT_DIST = "/var/www/prod/default-api/dist"
REL = "controllers/UserController.js"
MARKER = "/*MCM_TENANT_SCOPE_V1*/"

# md5 of dist/controllers/UserController.js as read from 181 on 20 Sep 2026,
# before this patch. Advisory only: the anchor below is what actually decides,
# because another patch landing on this file first would change the hash
# without invalidating the anchor.
KNOWN_PREIMAGE_MD5 = "b346ec0601c72e79bf94fdd17a98aa4d"

REFUSE = (
    'return res.status(403).json({ success: false, message: "Not permitted." });'
)

OLD = """    infoViaEmail(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { email } = req.body;
            let user = (yield User_1.default.findOne({
                where: {
                    email,
                },
            }));
"""

NEW = """    infoViaEmail(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            """ + MARKER + """
            /* Scoped to the caller's own company. This route answers with a whole
               company record - uuid, db_name, payment_status, plan, address and
               seat count - keyed on one e-mail address, and it used to resolve
               that company from the e-mail alone. Authenticating the route stopped
               an anonymous caller and nothing else: a signed-in user of company A
               could still name an address in company B. */
            const { email } = req.body;
            const __callerCompanyUuid = req.auth && req.auth.company_uuid;
            if (!__callerCompanyUuid) {
                """ + REFUSE + """
            }
            let user = (yield User_1.default.findOne({
                where: {
                    email,
                    company_uuid: __callerCompanyUuid,
                },
            }));
            /* One refusal for "not in your company" and for "no such person", on
               purpose: two different answers would make this an e-mail
               enumeration oracle over every tenant on the platform. */
            if (!user) {
                """ + REFUSE + """
            }
"""


def read(path):
    with open(path, encoding="utf-8") as handle:
        return handle.read()


def resolve(argv):
    args = [a for a in argv if not a.startswith("--")]
    return args[0] if args else DEFAULT_DIST


def md5(path):
    return subprocess.run(["md5sum", path], capture_output=True, text=True).stdout.split()[0]


def rollback(dist):
    path = os.path.join(dist, REL)
    folder = os.path.dirname(path)
    prefix = os.path.basename(path) + ".bak-tenantscope-"
    backups = sorted(p for p in os.listdir(folder) if p.startswith(prefix))
    if not backups:
        print("no backup from this patch found beside", path)
        return 3
    newest = os.path.join(folder, backups[-1])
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
    if after.count(OLD) != 1:
        print("rollback restored a file that does not match the original anchor")
        return 4
    print("rolled back from", newest)
    print("proven restored: marker gone, original anchor back exactly once")
    print("md5 now:", md5(path))
    print("RESTART default-api for it to take effect")
    return 0


def main():
    if "--rollback" in sys.argv:
        return rollback(resolve(sys.argv[1:]))

    apply_it = "--apply" in sys.argv
    dist = resolve(sys.argv[1:])
    path = os.path.join(dist, REL)
    if not os.path.isfile(path):
        print("no such file:", path)
        return 2

    text = read(path)

    if MARKER in text:
        if NEW not in text:
            print("PARTIAL state - the marker is present but the edit is not. Refusing.")
            return 3
        print("ALREADY APPLIED:", path)
        print("nothing changed")
        return 0

    found = text.count(OLD)
    if found != 1:
        print("ANCHOR found %d times (need exactly 1) in %s" % (found, path))
        print("the compiled handler is not the shape this patch was written against;")
        print("re-read it and re-cut the anchor rather than forcing this through")
        return 3

    if apply_it:
        staged = text.replace(OLD, NEW, 1)
        if staged == text:
            print("replace produced no change - refusing")
            return 3

        tmp = path + ".tenantscope.tmp.js"
        with open(tmp, "w", encoding="utf-8") as handle:
            handle.write(staged)
        if subprocess.call(["node", "--check", tmp]) != 0:
            os.remove(tmp)
            print("node --check FAILED on the staged file; nothing was replaced")
            return 4

        stamp = time.strftime("%Y%m%d-%H%M%S")
        backup = "%s.bak-tenantscope-%s" % (path, stamp)
        shutil.copy2(path, backup)
        os.replace(tmp, path)
        print("applied:", path)
        print("backup :", backup)
        print("md5 now:", md5(path))
        print("")
        print("RESTART default-api, then prove it behaviourally with an")
        print("allowed/denied pair - a 403 on its own might only mean you broke")
        print("the endpoint:")
        print("  bash backend-patches/default-api/tests/verify-info-via-email-scope.sh")
        return 0

    print("CHECK ONLY (pass --apply to write). Target:", path)
    print("  preimage md5 :", md5(path))
    print("  expected     :", KNOWN_PREIMAGE_MD5, "(advisory)")
    print("  marker       : absent")
    print("  anchor       : found exactly once")
    print("nothing was written")
    return 0


if __name__ == "__main__":
    sys.exit(main())
