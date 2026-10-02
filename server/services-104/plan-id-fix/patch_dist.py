#!/usr/bin/env python3
"""Lets a plan id be what it is - a key - in the three validators that asked
for a GUID. Applied to a default-api dist/ tree.

    patch_dist.py <dist dir> --check             say what would change, write nothing
    patch_dist.py <dist dir> --list              the files it touches, one per line
    patch_dist.py <dist dir>                     write
    patch_dist.py <dist dir> --restore <stamp>   put back what the apply with that
                                                 stamp changed

WHY. Three plans (Starter, Professional, Ultimate - the three most companies
are on) carry seeded ids that have a GUID's shape and are not one. The ids
cannot be changed: companies, bills, role trees, add-on settings and requests
all carry them. Three validators asked for a GUID, so the back office could not
move a company to one of those plans, nor set an add-on for one. Each of them
now asks for a plan id as helpers/planId.js defines it (text, 1-64 characters
of letters, digits, "_" and "-"), and the lookup that follows decides whether
there is such a plan. No other field is loosened.

    controllers/Admin/CompanyOpsController.js   POST /api/admin/company-ops/plan
                                                `plan_uuid`. The lookup follows
                                                already ("That plan is not active.")
    validators/AddonValidator.js                POST /api/admin/addon/upsert
                                                `plan_overrides[].plan_uuid`. The
                                                lookup follows already ("One or
                                                more plans in the override list
                                                could not be found.")
    controllers/Admin/CompanyController.js      `create2` - a handler no route
                                                reaches. `plan_uuid`; and the
                                                lookup it lacked, so that it never
                                                writes a company onto a plan that
                                                is not there ("Invalid Plan")
    helpers/planId.js                           new: the rule

Used twice by apply-plan-id-fix.sh: on a scratch copy, which the tests then run
against, and on the live tree - so what is tested is what is installed.

Every edit is an exact-text anchor that must occur exactly once. If default-api
has changed underneath, this stops and names the anchor rather than guessing,
and writes nothing at all: every file is worked out before the first is written.

IT STANDS ON NOTHING ELSE, AND GOES ON EITHER SIDE OF THE THIRD ROUND
(apply-numbers-round-3.sh). The one file both patch -
controllers/Admin/CompanyOpsController.js - is patched in different lines, and
each patch knows its own files by its own marker and its own cut line, so
either can be applied first.

WHICH CUT. Every file this writes ends with a line naming the cut that wrote it
(MCM_PLAN_ID_CUT, a short name for this file's exact contents). A file that
carries the marker and this cut's stamp is up to date. A file that carries the
marker with another cut's stamp was written by a different cut of this patch,
is NOT up to date and cannot be patched over: exit 5, nothing written - put the
originals back (--restore) and run again. The helper is compared by content and
installed again whenever it differs.

HOW IT WRITES. With PATCH_STAMP set, every original is kept first
(<file>.bak-planid-<stamp>; the helper, which was not there before, is noted as
<file>.new-planid-<stamp>), and beside each a note of what this apply is about
to write (<file>.sum-planid-<stamp>); only then is anything written, each file
whole or not at all.

--restore PUTS BACK ONLY WHAT IS STILL AS THIS LEFT IT. A file that has been
changed since this apply wrote it - by the third round, applied afterwards - is
not put back: putting its original back would undo that other patch too. The
restore says which file, changes nothing, and exits 6. Back the later patch out
first.

Marker: MCM_PLAN_ID_V1.
"""
import hashlib
import os
import shutil
import sys

MARKER = "MCM_PLAN_ID_V1"
HERE = os.path.dirname(os.path.abspath(__file__))


class Stop(Exception):
    pass


def edit(src, anchor, replacement, label):
    found = src.count(anchor)
    if found != 1:
        raise Stop("anchor '%s' found %d times, wanted exactly 1" % (label, found))
    return src.replace(anchor, replacement)


# --- controllers/Admin/CompanyOpsController.js: POST /api/admin/company-ops/plan -----------

def company_ops(src):
    return edit(src, '''            plan_uuid: joi.string().uuid().required(),
''', '''            /*MCM_PLAN_ID_V1*/
            /* A plan id is a key, not a GUID: three plans' ids are not GUIDs
               (helpers/planId). The lookup just below decides whether there
               is such a plan. */
            plan_uuid: require("../../helpers/planId").rule(joi).required(),
''', 'company-ops: the plan a company is moved to')


# --- validators/AddonValidator.js: POST /api/admin/addon/upsert -----------------------------

def addon_validator(src):
    return edit(src, '''    plan_uuid: joi_1.default.string().uuid().required(),
''', '''    /*MCM_PLAN_ID_V1*/
    /* A plan id is a key, not a GUID (helpers/planId). The handler looks
       every plan in the list up before it writes anything. */
    plan_uuid: require("../helpers/planId").rule(joi_1.default).required(),
''', 'add-ons: the plan an add-on is set for')


# --- controllers/Admin/CompanyController.js: create2 (no route reaches it) -------------------

def company_controller(src):
    src = edit(src, '''                plan_uuid: joi_1.default.string().uuid().required(),
''', '''                /*MCM_PLAN_ID_V1*/ /* a plan id is a key, not a GUID (helpers/planId) */
                plan_uuid: require("../../helpers/planId").rule(joi_1.default).required(),
''', 'company create2: the plan')
    return edit(src, '''            const { name, address, city, state, country, postal_code, plan_uuid, plan_duration, is_trial, allow_country, } = value;
            if (Array.isArray(allow_country)) {
''', '''            const { name, address, city, state, country, postal_code, plan_uuid, plan_duration, is_trial, allow_country, } = value;
            /*MCM_PLAN_ID_V1*/
            /* ...and so the plan is looked up before anything is written:
               this handler never did, and wrote the company whatever the
               plan id was. */
            const knownPlan = yield Plan_1.default.findOne({ where: { uuid: plan_uuid }, attributes: ["uuid"] });
            if (!knownPlan)
                return res.status(422).json({ message: "Invalid Plan" });
            if (Array.isArray(allow_country)) {
''', 'company create2: the plan is looked up')


# (file, the edit)
FILES = [
    ("controllers/Admin/CompanyOpsController.js", company_ops),
    ("validators/AddonValidator.js", addon_validator),
    ("controllers/Admin/CompanyController.js", company_controller),
]

# (source file, relative to this folder; where it is installed)
HELPERS = [
    ("planId.js", "helpers/planId.js"),
]

BACKUP = "bak-planid"
# Left beside the helper, which was not there before the patch, so that putting
# the originals back knows to remove it. Empty.
CREATED = "new-planid"
# What this apply is about to write to a file: the sha256 of it. --restore puts
# a file back only while it is still that.
WRITTEN = "sum-planid"
# A file on its way to being written. Moved onto its name in one step, so a
# patcher that is killed never leaves half a file under a real name.
PARTIAL = "tmp-planid"

CUT_LABEL = "MCM_PLAN_ID_CUT"


def this_cut():
    """Which cut of the patch this file is: a short name for its exact contents."""
    with open(os.path.abspath(__file__), "rb") as handle:
        return hashlib.sha256(handle.read()).hexdigest()[:12]


def stamp_of(src):
    """The cut a patched file says it was written by, or None if it says none."""
    at = src.rfind("/*%s " % CUT_LABEL)
    if at < 0:
        return None
    end = src.find("*/", at)
    return src[at + len(CUT_LABEL) + 3:end].strip() if end > 0 else None


def stamped(src, cut):
    return "%s%s/*%s %s*/\n" % (src, "" if src.endswith("\n") else "\n", CUT_LABEL, cut)


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def put(path, text):
    """Writes a file whole or not at all: beside its name first, then moved onto
    it. The file keeps the mode and owner it had; a new one takes its folder's
    owner."""
    partial = "%s.%s" % (path, PARTIAL)
    with open(partial, "w") as handle:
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


def note_written(path, stamp, text):
    """Notes what is about to be written to a file, before it is."""
    note = "%s.%s-%s" % (path, WRITTEN, stamp)
    partial = "%s.%s" % (note, PARTIAL)
    with open(partial, "w") as handle:
        handle.write(digest(text) + "\n")
    os.replace(partial, note)


def restore(dist, stamp):
    """Puts back what an apply with this stamp changed - every original it kept
    goes back over its file, and the helper it created is removed - but only
    where the file is still what that apply wrote (or is the original already).
    A file changed since is NOT put back; nothing is, and the restore says
    which. It reads only what that apply left beside the files, so it works on
    a tree the patcher died half-way through, and on one it never started on."""
    files = [rel for rel, _ in FILES] + [rel for _, rel in HELPERS]
    plan = []
    changed_since = []
    for rel in files:
        path = os.path.join(dist, rel)
        backup = "%s.%s-%s" % (path, BACKUP, stamp)
        created = "%s.%s-%s" % (path, CREATED, stamp)
        note = "%s.%s-%s" % (path, WRITTEN, stamp)
        written = open(note).read().strip() if os.path.isfile(note) else None
        now = digest(open(path).read()) if os.path.isfile(path) else None
        if os.path.isfile(backup):
            original = digest(open(backup).read())
            if now == original:
                plan.append(("nothing", rel, path, backup, created, note))
            elif written is not None and now == written:
                plan.append(("put back", rel, path, backup, created, note))
            else:
                changed_since.append(rel)
        elif os.path.exists(created):
            if now is None:
                plan.append(("nothing", rel, path, backup, created, note))
            elif written is None or now == written:
                plan.append(("remove", rel, path, backup, created, note))
            else:
                changed_since.append(rel)
        else:
            plan.append(("nothing", rel, path, backup, created, note))
    if changed_since:
        sys.stderr.write("STOPPING: %s been changed since the apply with stamp %s wrote %s - by another patch applied afterwards (the third round patches "
                         "controllers/Admin/CompanyOpsController.js too). Putting the original back would undo that patch as well, so nothing was put back. "
                         "Back the later patch out first, then run this again. Nothing was changed.\n"
                         % (", ".join(changed_since) + (" has" if len(changed_since) == 1 else " have"), stamp, "it" if len(changed_since) == 1 else "them"))
        return 6
    put_back = removed = 0
    for what, rel, path, backup, created, note in plan:
        for leftover in ("%s.%s" % (path, PARTIAL), "%s.%s" % (backup, PARTIAL), "%s.%s" % (note, PARTIAL)):
            if os.path.exists(leftover):
                os.remove(leftover)
        if what == "put back":
            partial = "%s.%s" % (path, PARTIAL)
            shutil.copy2(backup, partial)
            like = os.stat(backup)
            try:
                os.chown(partial, like.st_uid, like.st_gid)
            except OSError:
                pass
            os.replace(partial, path)
            put_back += 1
        elif what == "remove":
            os.remove(path)
            removed += 1
        for marker in (created, note):
            if os.path.exists(marker):
                os.remove(marker)
    print("   restored: %d files put back, %d new helper removed (stamp %s)" % (put_back, removed, stamp))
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
    if len(args) > 1:
        sys.stderr.write("STOPPING: --check and --list are not given together. Nothing was changed.\n")
        return 2
    if "--list" in args:
        for rel, _ in FILES:
            print("patched %s" % rel)
        for _, rel in HELPERS:
            print("helper %s" % rel)
        return 0
    check_only = "--check" in args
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
            src = open(path).read()
            if MARKER in src:
                if stamp_of(src) == cut:
                    current.append(rel)
                else:
                    stale.append("%s (%s)" % (rel, stamp_of(src) or "an unstamped cut"))
                continue
            planned.append((path, rel, stamped(patch(src), cut)))
    except Stop as stop:
        sys.stderr.write("STOPPING: %s (%s). The file is not what this patch was cut for; re-cut the patch. Nothing was written.\n" % (stop, rel))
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
        helper_src = open(os.path.join(HERE, name)).read()
        helper_path = os.path.join(dist, rel)
        if not (os.path.exists(helper_path) and open(helper_path).read() == helper_src):
            helpers.append((helper_path, rel, helper_src))
    for _, rel, _ in planned:
        print("   %s: %s" % ("would patch" if check_only else "patched", rel))
    for _, rel, _ in helpers:
        print("   %s: %s" % ("would install" if check_only else "installed", rel))
    if check_only:
        return 0
    stamp = os.environ.get("PATCH_STAMP")
    # First, every original is kept, and what is about to be written is noted -
    # before anything is written. A patcher that dies here has changed nothing;
    # one that dies while writing has every original to put back (--restore).
    if stamp:
        for path, _, new_src in helpers:
            if os.path.exists(path):
                keep(path, stamp)
            else:
                open("%s.%s-%s" % (path, CREATED, stamp), "w").close()
            note_written(path, stamp, new_src)
        for path, _, new_src in planned:
            keep(path, stamp)
            note_written(path, stamp, new_src)
    # Then the helper: a patched file that is loaded before its helper exists
    # cannot start.
    for path, _, new_src in helpers:
        put(path, new_src)
    for path, _, new_src in planned:
        put(path, new_src)
    return 0


if __name__ == "__main__":
    sys.exit(main())
