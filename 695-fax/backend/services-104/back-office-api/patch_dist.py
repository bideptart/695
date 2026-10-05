#!/usr/bin/env python3
"""Adds the back office's read-only API to a default-api dist/ tree.

    patch_dist.py <dist dir> --check             say what would change, write nothing
    patch_dist.py <dist dir>                     write
    patch_dist.py <dist dir> --restore <stamp>   put back what the apply with that
                                                 stamp changed
    patch_dist.py <dist dir> --list              the files it touches, one per line

docs/BACK-OFFICE-PLANS.md ("What the admin API adds") is the specification.
Used twice by apply-back-office-api.sh: on a scratch copy, which the tests then
run against, and on the live tree - so what is tested is what is installed.

IT GOES ON TOP OF THE THIRD ROUND (apply-numbers-round-3.sh, marker
MCM_NUMBERS_ROUND3_V1): it calls that round's helpers (the plan list's add-on
cells, the next bill, the fax licence rules, the carrier lookup) and two of the
files it edits are files that round edits. A tree without that round is refused
before anything is worked out: exit 4, nothing written.

WHAT IT CHANGES. Five new files are installed, and five existing files are
edited - each edit an exact-text anchor that must occur exactly once. If
default-api has changed underneath, this stops and names the anchor rather than
guessing, and writes nothing at all: every file is worked out before the first
is written.

    new   helpers/backOffice.js                      the decisions
          helpers/backOfficeStore.js                 the reads
          controllers/Admin/BackOfficeController.js  the three new routes' handlers
          routers/Admin/faxLinesRoute.js             POST /api/admin/fax/lines, /lines/carrier
          routers/Admin/companyOverviewRoute.js      POST /api/admin/company-ops/overview

    edit  routers/Admin/index.js                     the two routers are mounted,
                                                     each behind AdminMiddleware
          controllers/PlanController.js              the signed-out plan list asks
                                                     helpers/backOffice what "for
                                                     sale" means (the same two
                                                     conditions, from one place)
          controllers/Admin/PlansController.js       the back office's plan rows
          controllers/Admin/AdminAddonController.js  the back office's add-on rows
          controllers/Admin/DidController.js         the stock list's rows

WHICH CUT. Every file this edits ends with a line naming the cut of the patch
that wrote it (MCM_BACK_OFFICE_API_CUT, a short name for this file's exact
contents). A file that carries the marker AND this cut's stamp is up to date. A
file that carries the marker with another cut's stamp, or with none, was
written by a different cut of this same patch: it cannot be patched over (its
anchors are gone), so the run is refused, loudly, naming the files: exit 5,
nothing written. Put the originals back (--restore) and run again. The new
files are not part of the cut: they are compared by content and installed
again whenever they differ.

HOW IT WRITES. With PATCH_STAMP set, every original is kept first
(<file>.bak-backoffice-<stamp>; a file that was not there before is noted as
<file>.new-backoffice-<stamp>), then what is about to be written is noted in
one place (<dist>/.back-office-api-<stamp>.json: each file and a checksum of
its new contents), and only then is anything written; each file is written
whole or not at all (beside its name, then moved onto it), the new files before
the edited ones. So a patcher that dies has either changed nothing or left
every original to put back.

HOW IT PUTS BACK, AND WHAT IT WILL NOT PUT BACK. --restore <stamp> puts back
exactly what that apply changed - and looks first, because this patch shares
two files with the third round, which may be put back or cut again underneath
it. For every file that apply touched:

    it is what the apply wrote         the original is put back (a new file is removed)
    it is still the original           nothing to do
    it is something else, and carries  left alone, and said: it is not this
    nothing of this patch              patch's any more (the third round was put
                                       back under it, or cut again)
    it is something else, and DOES     REFUSED, exit 6, nothing put back: the
    carry this patch                   file still calls this patch's helpers,
                                       and removing them would break it. The
                                       message says what to do

BACKING OUT HAS AN ORDER: this patch FIRST, then the third round. This patch's
kept originals of the two shared files ARE the third round's files.

Marker: MCM_BACK_OFFICE_API_V1.
"""
import hashlib
import json
import os
import shutil
import sys

MARKER = "MCM_BACK_OFFICE_API_V1"
HERE = os.path.dirname(os.path.abspath(__file__))

# What must already be on the tree, and where: the third round, in the files
# this patch edits after it, and the helpers this patch calls.
NEEDS = [
    ("controllers/PlanController.js", "MCM_NUMBERS_ROUND3_V1"),
    ("controllers/Admin/PlansController.js", "MCM_NUMBERS_ROUND3_V1"),
    ("controllers/UserController.js", "MCM_NUMBERS_ROUND3_V1"),
    ("helpers/planWiring.js", "seatCost"),
    ("helpers/planWiringStore.js", "plansWithAddons"),
    ("helpers/planWiringStore.js", "nextBill"),
    ("helpers/faxLicence.js", "usageLines"),
    ("helpers/faxLicence.js", "readUsage"),
    ("helpers/faxLicenceStore.js", "configForPlan"),
    ("helpers/faxLicenceStore.js", "rowsForRenewal"),
    ("helpers/faxCarrier.js", "findNumber"),
    ("helpers/PlanEntitlementGuard.js", "MODULE_BY_PREFIX"),
    ("helpers/DidStockLifecycle.js", "exports.list"),
    ("middlewares/AdminMiddleware.js", "Admin_1.default.findOne"),
]


class Stop(Exception):
    pass


def edit(src, anchor, replacement, label, times=1):
    if src.count(anchor) != times:
        raise Stop("anchor '%s' found %d times, wanted exactly %d" % (label, src.count(anchor), times))
    return src.replace(anchor, replacement)


def after(src, anchor, addition, label):
    return edit(src, anchor, anchor + addition, label)


# --- routers/Admin/index.js ------------------------------------------------------------
# The two new routers, each mounted behind the administrator's guard. (Every
# route in them carries the guard itself as well.)

def admin_index(src):
    src = after(src, 'const companyOpsRoute_1 = __importDefault(require("./companyOpsRoute")); // admin-company-ops-104-131\n',
                '/*MCM_BACK_OFFICE_API_V1*/const companyOverviewRoute_1 = __importDefault(require("./companyOverviewRoute"));\n'
                '/*MCM_BACK_OFFICE_API_V1*/const faxLinesRoute_1 = __importDefault(require("./faxLinesRoute"));\n',
                'back-office index: the two routers are loaded')
    return after(src, 'adminRoute.use("/company-ops", AdminMiddleware_1.default, companyOpsRoute_1.default); // admin-company-ops-104-131\n',
                 '''/*MCM_BACK_OFFICE_API_V1*/
/* What the back office asks about a company's plan and about fax lines - both
   read-only, both behind the administrator's guard here AND on each route
   (docs/BACK-OFFICE-PLANS.md). The first is a second router on /company-ops:
   a path the router above does not have falls through to it. */
adminRoute.use("/company-ops", AdminMiddleware_1.default, companyOverviewRoute_1.default);
adminRoute.use("/fax", AdminMiddleware_1.default, faxLinesRoute_1.default);
''', 'back-office index: the two routers are mounted')


# --- controllers/PlanController.js -------------------------------------------------------
# GET /api/plan/list, signed out: which plans it returns. The two conditions
# are unchanged; they now come from the one place the back office reads them.

FOR_SALE_WAS = '''            const visibility = ownPlanUuid
                ? { [sequelize_1.Op.or]: [{ status: 'A', show_on_pricing: 1 }, { uuid: ownPlanUuid }] }
                : { status: 'A', show_on_pricing: 1 };
'''

FOR_SALE = '''            /*MCM_BACK_OFFICE_API_V1*/
            /* What "for sale" means is asked of helpers/backOffice
               (publicPlanWhere: status 'A' and show_on_pricing 1 - what was
               written here, twice). The back office tells an administrator
               whether a plan is on the pricing page by holding that same
               object against the plan's row, so the two cannot come to
               disagree: change it there and both change. The statement this
               builds is the one it built before. */
            const forSale = require("../helpers/backOffice").publicPlanWhere();
            const visibility = ownPlanUuid
                ? { [sequelize_1.Op.or]: [forSale, { uuid: ownPlanUuid }] }
                : forSale;
'''


def plan_controller(src):
    return edit(src, FOR_SALE_WAS, FOR_SALE, 'public plan list: what is for sale')


# --- controllers/Admin/PlansController.js --------------------------------------------------
# POST /api/admin/plan/list: the rows.

def admin_plans_controller(src):
    return after(src, '''                const plans = yield Plan_1.default.findAndCountAll(queryOptions);
''', '''                /*MCM_BACK_OFFICE_API_V1*/
                /* Each plan also says how many companies are on it, whether
                   the signed-out plan list returns it (and why not), and how
                   it sells each add-on - the public list's own cell, with the
                   setting stored for this plan beside it. The companies are
                   counted in one statement for the page and the settings read
                   in one (helpers/backOfficeStore.adminPlanRows). It never
                   throws: the list is answered as it was if this cannot be
                   added. The rows come back as plain objects - what they
                   would have been written out as anyway. */
                plans.rows = yield require("../../helpers/backOfficeStore").adminPlanRows(plans.rows, req.auth && req.auth.org_id);
''', 'back-office plan list: the rows')


# --- controllers/Admin/AdminAddonController.js ------------------------------------------------
# POST /api/admin/addon/list: the rows.

def admin_addon_controller(src):
    return after(src, '''            const model = yield AddonCatalogueEntry_1.default.findAndCountAll(queryOptions);
''', '''            /*MCM_BACK_OFFICE_API_V1*/
            /* Each add-on also says whether it DOES anything: a switch some
               code reads, or a reader of what companies hold. False is an
               add-on that can be bought and changes nothing
               (helpers/backOfficeStore.adminAddonRows; it never throws). */
            model.rows = require("../../helpers/backOfficeStore").adminAddonRows(model.rows);
''', 'back-office add-on list: the rows')


# --- controllers/Admin/DidController.js --------------------------------------------------------
# GET /api/admin/did/inventory/list: the rows.

STOCK_LIST_WAS = '''            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield stock.list(DIDNumber_1.default.sequelize, req));
'''

STOCK_LIST = '''            /*MCM_BACK_OFFICE_API_V1*/
            /* Each number also says whether it is a fax line and, while it is
               on a company's account, which company it is sold to. Nothing
               the list said before is changed (helpers/backOfficeStore.
               stockAnswer; one statement for the page, and it never throws). */
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield require("../../helpers/backOfficeStore").stockAnswer(yield stock.list(DIDNumber_1.default.sequelize, req)));
'''


def admin_did_controller(src):
    return edit(src, STOCK_LIST_WAS, STOCK_LIST, 'stock list: the rows')


# (file, the edit)
FILES = [
    ("routers/Admin/index.js", admin_index),
    ("controllers/PlanController.js", plan_controller),
    ("controllers/Admin/PlansController.js", admin_plans_controller),
    ("controllers/Admin/AdminAddonController.js", admin_addon_controller),
    ("controllers/Admin/DidController.js", admin_did_controller),
]

# (source file, relative to this folder; where it is installed). All new.
HELPERS = [
    ("backOffice.js", "helpers/backOffice.js"),
    ("backOfficeStore.js", "helpers/backOfficeStore.js"),
    ("BackOfficeController.js", "controllers/Admin/BackOfficeController.js"),
    ("faxLinesRoute.js", "routers/Admin/faxLinesRoute.js"),
    ("companyOverviewRoute.js", "routers/Admin/companyOverviewRoute.js"),
]

BACKUP = "bak-backoffice"
# Left beside a file that was not there before the patch, so that putting the
# originals back knows to remove it. Empty.
CREATED = "new-backoffice"
# A file on its way to being written. Moved onto its name in one step, so a
# patcher that is killed never leaves half a file under a real name.
PARTIAL = "tmp-backoffice"
CUT_LABEL = "MCM_BACK_OFFICE_API_CUT"


def manifest_path(dist, stamp):
    """Where an apply notes what it is about to write."""
    return os.path.join(dist, ".back-office-api-%s.json" % stamp)


def this_cut():
    """Which cut of the patch this file is: a short name for its exact contents."""
    with open(os.path.abspath(__file__), "rb") as handle:
        return hashlib.sha256(handle.read()).hexdigest()[:12]


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def read(path):
    with open(path, encoding="utf-8") as handle:
        return handle.read()


def stamp_of(src):
    """The cut a patched file says it was written by, or None if it says none."""
    at = src.rfind("/*%s " % CUT_LABEL)
    if at < 0:
        return None
    end = src.find("*/", at)
    return src[at + len(CUT_LABEL) + 3:end].strip() if end > 0 else None


def stamped(src, cut):
    return "%s%s/*%s %s*/\n" % (src, "" if src.endswith("\n") else "\n", CUT_LABEL, cut)


def missing_groundwork(dist):
    """What this patch stands on and the tree does not have."""
    missing = []
    for rel, token in NEEDS:
        path = os.path.join(dist, rel)
        if not os.path.isfile(path) or token not in read(path):
            missing.append("%s (%s)" % (rel, token))
    return missing


def put(path, text):
    """Writes a file whole or not at all: beside its name first, then moved onto
    it. The file keeps the mode and owner it had; a new one takes its folder's
    owner."""
    partial = "%s.%s" % (path, PARTIAL)
    with open(partial, "w", encoding="utf-8") as handle:
        handle.write(text)
        handle.flush()
        os.fsync(handle.fileno())
    like = os.stat(path) if os.path.exists(path) else None
    owner = like or os.stat(os.path.dirname(path))
    os.chmod(partial, (like.st_mode & 0o7777) if like else 0o644)
    try:
        os.chown(partial, owner.st_uid, owner.st_gid)
    except OSError:
        pass  # not root: the file is ours, which is what it would have been
    os.replace(partial, path)


def keep(path, stamp):
    """Keeps the original of a file that is about to be written, whole or not
    at all, with its times, mode and owner."""
    backup = "%s.%s-%s" % (path, BACKUP, stamp)
    partial = "%s.%s" % (backup, PARTIAL)
    shutil.copy2(path, partial)
    like = os.stat(path)
    try:
        os.chown(partial, like.st_uid, like.st_gid)
    except OSError:
        pass
    os.replace(partial, backup)


def note_created(path, stamp):
    """Notes that a file was not there before this apply."""
    open("%s.%s-%s" % (path, CREATED, stamp), "w").close()


def restore(dist, stamp):
    """Puts back what an apply with this stamp changed. It reads only what that
    apply left beside the files and in its note, so it works on a tree the
    patcher died half-way through - and on one it never started on. It looks
    at every file BEFORE it puts anything back (see the top of this file)."""
    note = manifest_path(dist, stamp)
    written = {}
    if os.path.isfile(note):
        try:
            written = json.loads(read(note)).get("files", {})
        except (ValueError, AttributeError):
            sys.stderr.write("STOPPING: the note of what that apply wrote (%s) cannot be read. Nothing was put back.\n" % note)
            return 6
    files = [rel for rel, _ in FILES] + [rel for _, rel in HELPERS]
    put_back, remove, left_alone, refused, leftovers, notes = [], [], [], [], [], []
    if os.path.exists("%s.%s" % (note, PARTIAL)):
        leftovers.append("%s.%s" % (note, PARTIAL))
    for rel in files:
        path = os.path.join(dist, rel)
        backup = "%s.%s-%s" % (path, BACKUP, stamp)
        created = "%s.%s-%s" % (path, CREATED, stamp)
        for leftover in ("%s.%s" % (path, PARTIAL), "%s.%s" % (backup, PARTIAL)):
            if os.path.exists(leftover):
                leftovers.append(leftover)
        if os.path.exists(created):
            notes.append(created)
        if not os.path.isfile(backup) and not os.path.exists(created):
            continue  # that apply did not touch this file
        now = read(path) if os.path.isfile(path) else None
        was = read(backup) if os.path.isfile(backup) else None
        if now == was:
            continue  # never written, or put back already
        if now is None:
            put_back.append(rel)  # the file is gone and its original was kept: the original goes back
        elif rel in written and digest(now) == written[rel]:
            (put_back if was is not None else remove).append(rel)
        elif MARKER in now:
            refused.append(rel)
        else:
            left_alone.append(rel)
    if refused:
        sys.stderr.write(
            "STOPPING: %s %s not what the apply with stamp %s wrote, and still %s this patch (%s): something else has written to %s since - "
            "a later apply of this patch (put THAT one back first: its stamp is in the newest *.%s-<stamp> names), or another patch on top of it. "
            "Putting the rest back would remove the helpers %s. Nothing was put back.\n"
            % (", ".join(refused), "is" if len(refused) == 1 else "are", stamp, "carries" if len(refused) == 1 else "carry", MARKER,
               "it" if len(refused) == 1 else "them", BACKUP, "it calls" if len(refused) == 1 else "they call"))
        return 6
    for leftover in leftovers:
        os.remove(leftover)
    for rel in put_back:
        path = os.path.join(dist, rel)
        backup = "%s.%s-%s" % (path, BACKUP, stamp)
        partial = "%s.%s" % (path, PARTIAL)
        shutil.copy2(backup, partial)
        like = os.stat(backup)
        try:
            os.chown(partial, like.st_uid, like.st_gid)
        except OSError:
            pass
        os.replace(partial, path)
    for rel in remove:
        os.remove(os.path.join(dist, rel))
    for created in notes:
        os.remove(created)
    if os.path.isfile(note):
        os.remove(note)
    for rel in left_alone:
        print("   left alone: %s - it is not what that apply wrote and carries nothing of this patch (the third round was put back, or cut again, underneath)" % rel)
    print("   restored: %d files put back, %d new files removed (stamp %s)" % (len(put_back), len(remove), stamp))
    return 0


def main():
    if len(sys.argv) < 2:
        sys.stderr.write(__doc__)
        return 2
    dist = sys.argv[1]
    args = sys.argv[2:]
    if args[:1] == ["--restore"]:
        if len(args) != 2 or not args[1].replace("-", "").isalnum():
            sys.stderr.write("STOPPING: --restore takes exactly the stamp of the apply to undo. Nothing was changed.\n")
            return 2
        return restore(dist, args[1])
    extra = [arg for arg in args if arg not in ("--check", "--list")]
    if extra:
        sys.stderr.write("STOPPING: unknown argument '%s'. Nothing was changed.\n" % extra[0])
        return 2
    if "--list" in args:
        # For the script that applies this: the files it touches, one per line.
        for rel, _ in FILES:
            print("patched %s" % rel)
        for _, rel in HELPERS:
            print("helper %s" % rel)
        return 0
    check_only = "--check" in args
    missing = missing_groundwork(dist)
    if missing:
        sys.stderr.write("STOPPING: this patch goes on top of the third round of numbers and fax work, and this tree does not carry it: %s. "
                         "Run apply-numbers-round-3.sh --apply first. Nothing was written.\n" % ", ".join(missing))
        return 4
    cut = this_cut()
    planned = []
    current = []
    stale = []
    rel = ""
    try:
        for rel, patch in FILES:
            path = os.path.join(dist, rel)
            if not os.path.isfile(path):
                raise Stop("the file is not there")
            src = read(path)
            if MARKER in src:
                # Patched already - but by THIS cut? A file another cut wrote
                # cannot be patched over (its anchors are gone) and must not be
                # passed off as up to date.
                if stamp_of(src) == cut:
                    current.append(rel)
                else:
                    stale.append("%s (%s)" % (rel, stamp_of(src) or "an unstamped cut"))
                continue
            planned.append((path, rel, stamped(patch(src), cut)))
    except Stop as stop:
        sys.stderr.write("STOPPING: %s (%s). The file has changed; re-cut the patch. Nothing was written.\n" % (stop, rel))
        return 3
    if stale:
        sys.stderr.write("STOPPING: this tree carries ANOTHER cut of this same patch (%s) in %d file%s: %s. This is cut %s. "
                         "It is not up to date and it cannot be patched over. Put the originals back first - "
                         "`python3 %s %s --restore <stamp>`, with the stamp in the names of the *.%s-<stamp> files that apply left beside each file - "
                         "then run this again. Nothing was written.\n"
                         % (MARKER, len(stale), "" if len(stale) == 1 else "s", ", ".join(stale), cut, os.path.abspath(__file__), dist, BACKUP))
        return 5
    for rel in current:
        print("   already patched: %s" % rel)
    helpers = []
    for name, rel in HELPERS:
        helper_src = read(os.path.join(HERE, name))
        helper_path = os.path.join(dist, rel)
        if not (os.path.exists(helper_path) and read(helper_path) == helper_src):
            helpers.append((helper_path, rel, helper_src))
    for _, rel, _ in planned:
        print("   %s: %s" % ("would patch" if check_only else "patched", rel))
    for _, rel, _ in helpers:
        print("   %s: %s" % ("would install" if check_only else "installed", rel))
    if check_only or not (planned or helpers):
        return 0
    stamp = os.environ.get("PATCH_STAMP")
    # First, every original is kept - before anything is written - and then
    # what is about to be written is noted. A patcher that dies while doing
    # either has changed nothing; one that dies while writing has every
    # original to put back (--restore).
    if stamp:
        for path, _, _ in helpers:
            if os.path.exists(path):
                keep(path, stamp)
            else:
                note_created(path, stamp)
        for path, _, _ in planned:
            keep(path, stamp)
        put(manifest_path(dist, stamp), json.dumps({
            "marker": MARKER, "cut": cut,
            "files": dict((rel, digest(new_src)) for _, rel, new_src in helpers + planned),
        }, indent=1, sort_keys=True) + "\n")
    # Then the new files: an edited file that is loaded before the file it
    # calls exists cannot start.
    for path, _, new_src in helpers:
        put(path, new_src)
    for path, _, new_src in planned:
        put(path, new_src)
    return 0


if __name__ == "__main__":
    sys.exit(main())
