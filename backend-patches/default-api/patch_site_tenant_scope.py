"""TS-1 - stop one company renaming or deleting another company's offices.

Applied to the COMPILED dist on 181 (104.194.8.181, hostname reliablesite):
    dist/controllers/SiteController.js

This is a tenant-isolation fix. Treat it as such.

WHAT IS WRONG
-------------
Read from the live compiled bytes on 181, 20 Sep 2026
(md5 8cb9768767e92020f6e18a276e8d2362):

    :32   where: Object.assign({ company_uuid }, ...)   list      IS scoped
    :62   where: { name, address, postal_code }         duplicate NOT scoped
    :78   { where: { uuid }, returning: true }          update    NOT scoped
    :100  Site.destroy({ where: { uuid } })             delete    NOT scoped
    :113  company_uuid: req.auth?.company_uuid          siteUser  IS scoped

Two positive controls in the same file, same ORM, same request object, scope
correctly. The absence at 62, 78 and 100 is therefore real and not a grep
artefact.

`uuid` is the primary key of `sites` and is global across all 82 tenants. So a
signed-in user of ANY company who holds the uuid of ANY office can rename it or
delete it. `siteRoute.js` puts nothing but `AuthMiddleware` and a REPORT-mode
permission check in front of those two routes, and report mode does not refuse.

The duplicate check at :62 is the same bug read the other way round: it looks
across every tenant, so one customer's office silently blocks another customer
from creating an office with the same name and address, and the 422 confirms
that the other customer's office exists.

WHAT THIS CHANGES
-----------------
1. The duplicate check is scoped to the caller's company. A legitimate 422
   still happens within a company; a cross-tenant name clash no longer does.
2. Update and delete each do an explicit ownership read first
   (`findOne({ uuid, company_uuid })`) and then carry `company_uuid` in the
   write's own WHERE as well. Belt and braces, deliberately:
     - the pre-read gives a clear 404 instead of a silent 200 that changed
       nothing, so a real failure is visible to the auditor;
     - the scoped WHERE is what actually closes the hole, and it closes it even
       if a future edit removes the pre-read.
   The pre-read is used rather than testing Sequelize's affected-row count,
   because MySQL's `affectedRows` counts CHANGED rows, not MATCHED rows, unless
   the connection sets `foundRows`. A legitimate admin re-saving an office with
   no field actually changed would then get 0 and be wrongly refused. The
   pre-read has no such ambiguity.
3. The refusal is 404 with a plain-English message, not 403: a caller who does
   not own the office should not have its existence confirmed.

WHAT THIS DOES NOT CHANGE
-------------------------
- No guard mode is touched. The report-mode `RequirePermission` on these two
  routes is the security engineer's lane and is left exactly as it is.
- `RequireAdminRole` is NOT added here. That is a separate product decision and
  a separate patch (patch_site_admin_role.py), so the owner can approve the
  tenant-isolation fix without also deciding whether a non-admin who has been
  given the SITE box may manage offices.
- `list` and `siteUserList` are untouched; they were already scoped.
- No schema change. No customer data is read or written by this patch.

KNOWN PRECONDITION - CHECK BEFORE APPLYING
------------------------------------------
`Site.company_uuid` is declared `allowNull: true`. Any `sites` row whose
`company_uuid` is NULL becomes unreachable to its own administrator once this
patch lands, because no caller's company_uuid can ever equal NULL. Before
deploying, run:

    SELECT COUNT(*) FROM sites WHERE company_uuid IS NULL AND deleted_at IS NULL;

against each tenant database. The expected answer is 0. If it is not 0, those
rows must be given an owner first, or this patch turns a security fix into an
outage for those customers. This was NOT verified by the engineer who wrote the
patch: reading the database credentials on 181 was refused by the sandbox, and
the check is recorded here as owed rather than assumed.

Usage
-----
    python3 patch_site_tenant_scope.py [DIST_ROOT]            # dry run. THE DEFAULT.
    python3 patch_site_tenant_scope.py --apply [DIST_ROOT]    # the only form that writes

`--check` is accepted and means the same as the default: nothing is written.

Idempotent: a second run finds the marker, prints ALREADY APPLIED, writes
nothing and leaves the md5 unchanged.
"""

import hashlib
import io
import os
import shutil
import sys
import time

DIST_DEFAULT = "/var/www/prod/default-api/dist"
TARGET_REL = "controllers/SiteController.js"
MARKER = "MCM_SITE_TENANT_SCOPE_V1"

# --- anchor 1: the cross-tenant duplicate check -----------------------------
OLD_DUP = """            const existingSite = yield Site_1.default.findOne({
                where: { name, address, postal_code },
            });
"""

NEW_DUP = """            /* MCM_SITE_TENANT_SCOPE_V1 - this look-up used to search EVERY
               tenant, so one customer's office blocked another customer from
               creating an office with the same name and address, and the 422
               confirmed that the other customer's office exists. */
            const existingSite = yield Site_1.default.findOne({
                where: { name, address, postal_code, company_uuid },
            });
"""

# --- anchor 2: the unscoped update ------------------------------------------
OLD_UPDATE = """            if (uuid) {
                site = yield Site_1.default.update({
"""

NEW_UPDATE = """            if (uuid) {
                /* MCM_SITE_TENANT_SCOPE_V1 - `uuid` is the primary key of
                   `sites` and is global across all tenants, so this used to let
                   any signed-in user of any company rename any office of any
                   company. Prove ownership first, then scope the write too. */
                const ownedSite = yield Site_1.default.findOne({
                    where: { uuid, company_uuid },
                });
                if (!ownedSite) {
                    return res.status(404).json({
                        success: false,
                        message: "That office was not found in your company.",
                    });
                }
                site = yield Site_1.default.update({
"""

OLD_UPDATE_WHERE = """                }, { where: { uuid }, returning: true });
"""

NEW_UPDATE_WHERE = """                }, { where: { uuid, company_uuid }, returning: true });
"""

# --- anchor 3: the unscoped delete ------------------------------------------
OLD_DELETE = """    rDelete(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            yield Site_1.default.destroy({ where: { uuid } });
            return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS);
        });
    }
"""

NEW_DELETE = """    rDelete(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid } = req.params;
            /* MCM_SITE_TENANT_SCOPE_V1 - this used to destroy by primary key
               alone, so any signed-in user of any company could delete any
               office of any of the 82 tenants given its uuid. The model is
               paranoid, so the row is soft-deleted, but the office disappears
               from its owner's account and every number pointing at it is
               orphaned until somebody clears deleted_at by hand. */
            const { company_uuid } = req.auth;
            const ownedSite = yield Site_1.default.findOne({
                where: { uuid, company_uuid },
            });
            if (!ownedSite) {
                return res.status(404).json({
                    success: false,
                    message: "That office was not found in your company.",
                });
            }
            yield Site_1.default.destroy({ where: { uuid, company_uuid } });
            return (0, responseHelper_1.sendSuccess)(res, globalResponse_1.default.SUCCESS);
        });
    }
"""

# Symbols that must survive untouched. If one of these disappears the patch has
# damaged something it was never meant to reach.
CONTROLS = (
    "where: Object.assign({ company_uuid }",     # list, already scoped
    "company_uuid: (_a = req.auth)",             # siteUserList, already scoped
    "Site_1.default.create({",                   # create path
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

    # Every anchor must appear EXACTLY once, or the compiled file has drifted
    # from the bytes this patch was written against and must be re-read.
    for label, anchor in (
        ("duplicate check", OLD_DUP),
        ("update block", OLD_UPDATE),
        ("update where", OLD_UPDATE_WHERE),
        ("delete method", OLD_DELETE),
    ):
        n = source.count(anchor)
        if n != 1:
            raise SystemExit(
                "ABORT: anchor '%s' matched %d times, expected exactly 1 - the "
                "compiled file has drifted; re-read it on 181 before patching."
                % (label, n)
            )
    print("OK    all four anchors matched exactly once")

    for control in CONTROLS:
        if control not in source:
            raise SystemExit(
                "ABORT: control %r is not in this file - wrong file, or the "
                "controller has been rewritten." % control
            )
    print("OK    all three controls present before patching")

    patched = source.replace(OLD_DUP, NEW_DUP, 1)
    patched = patched.replace(OLD_UPDATE, NEW_UPDATE, 1)
    patched = patched.replace(OLD_UPDATE_WHERE, NEW_UPDATE_WHERE, 1)
    patched = patched.replace(OLD_DELETE, NEW_DELETE, 1)

    if patched == source:
        raise SystemExit("ABORT: replacement produced no change")

    # Post-conditions: nothing unscoped may survive, nothing else may move.
    if "where: { name, address, postal_code }," in patched:
        raise SystemExit("ABORT: an unscoped duplicate check survived")
    if "{ where: { uuid }, returning: true }" in patched:
        raise SystemExit("ABORT: an unscoped update survived")
    if "destroy({ where: { uuid } })" in patched:
        raise SystemExit("ABORT: an unscoped destroy survived")
    for control in CONTROLS:
        if patched.count(control) != source.count(control):
            raise SystemExit("ABORT: this patch moved control %r; it must not" % control)
    # Three marker comments: one per rewritten block. The fourth edit (the
    # update's own WHERE clause) sits inside the block the second marker
    # already explains, so it carries no marker of its own.
    if patched.count(MARKER) != 3:
        raise SystemExit(
            "ABORT: expected 3 markers after patching, found %d"
            % patched.count(MARKER)
        )
    print("OK    post-conditions: 0 unscoped writes left, 3 markers, controls unmoved")

    if check_only:
        print("\n--check: the patch fits. NOTHING WRITTEN, NOTHING RELOADED.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path + ".bak-sitescope-" + stamp
    shutil.copy2(path, backup)            # backup and rewrite, one operation
    io.open(path, "w", encoding="utf-8").write(patched)
    print("backup: %s" % backup)
    print("PATCHED. md5 after: %s" % md5(path))
    print("Next: node --check %s   then reload (deploy step, owner approval)." % path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
