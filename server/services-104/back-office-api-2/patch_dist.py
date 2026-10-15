#!/usr/bin/env python3
"""The second round of the back office's API: what the review of the live patch
asked for. It goes ON TOP of the first (apply-back-office-api.sh, marker
MCM_BACK_OFFICE_API_V1) and leaves it in place - nothing of the first is put
back to make room for it.

    patch_dist.py <dist dir> --check             say what would change, write nothing
    patch_dist.py <dist dir>                     write
    patch_dist.py <dist dir> --restore <stamp>   put back what the apply with that
                                                 stamp changed: the tree as the
                                                 first patch left it
    patch_dist.py <dist dir> --list              the files it touches, one per line

Used twice by apply-back-office-api-2.sh: on a scratch copy, which the tests
then run against, and on the live tree - so what is tested is what is installed.

WHAT IT CHANGES. Three existing files are edited - each edit an exact-text
anchor, on lines no other patch has written, that must occur exactly once - and
four files the first patch installed are brought up to date. If default-api has
changed underneath, this stops and names the anchor rather than guessing, and
writes nothing at all: every file is worked out before the first is written.

    edit  controllers/Admin/CompanyController.js    GET /api/admin/company/info/:uuid
                                                    answers the fields the back
                                                    office reads, by name - not the
                                                    company's whole row (which
                                                    carried the payment provider's
                                                    customer id, the name of the
                                                    company's database, its
                                                    internal id and its proofs)
          controllers/Admin/Admin.js                POST /api/admin/login answers
                                                    the administrator without the
                                                    hash of their password
          middlewares/AdminMiddleware.js            a session that names no
                                                    administrator - no uuid, or one
                                                    that is not text - is not a
                                                    session (401); the lookup is
                                                    no longer asked about it

    up to date   helpers/backOffice.js                      (one source: ../back-office-api/)
                 helpers/backOfficeStore.js
                 controllers/Admin/BackOfficeController.js
                 routers/Admin/faxLinesRoute.js

THE FOUR FILES HAVE ONE SOURCE: the first patch's own folder. They are not part
of either patch's cut - both patchers compare them by content and install them
again when they differ - so the first patch's script goes on finding nothing to
do on a tree this one has been applied to, and on a new host installs them as
they are now. They are written so that the first patch's own five edits work
with them unchanged.

WHICH CUT. Every file this edits ends with a line naming the cut of the patch
that wrote it (MCM_BACK_OFFICE_API_2_CUT, a short name for this file's exact
contents). A file that carries the marker AND this cut's stamp is up to date. A
file that carries the marker with another cut's stamp, or with none, was
written by a different cut of this same patch: it cannot be patched over (its
anchors are gone), so the run is refused, loudly, naming the files: exit 5,
nothing written. Put the originals back (--restore) and run again.

HOW IT WRITES. With PATCH_STAMP set, every original is kept first
(<file>.bak-backoffice2-<stamp>), then what is about to be written is noted in
one place (<dist>/.back-office-api-2-<stamp>.json: each file and a checksum of
its new contents), and only then is anything written; each file is written
whole or not at all (beside its name, then moved onto it), the four helpers
before the edited files. So a patcher that dies has either changed nothing or
left every original to put back.

HOW IT PUTS BACK, AND WHAT IT WILL NOT PUT BACK. --restore <stamp> puts back
exactly what that apply changed - the tree is then what the first patch left -
and looks first. For every file that apply touched:

    it is what the apply wrote         the original is put back
    it is still the original           nothing to do
    it is something else, and carries  left alone, and said: it is not this
    nothing of this patch              patch's any more (a patch under this one
                                       was put back, or cut again)
    it is something else, and DOES     REFUSED, exit 6, nothing put back: the
    carry this patch                   message says what to do

BACKING OUT HAS AN ORDER: this patch FIRST; then the first back-office patch;
then the third round; then the plan-id fix. This patch's kept original of
controllers/Admin/CompanyController.js IS the plan-id fix's file, and its kept
originals of the four helpers ARE the first patch's.

Marker: MCM_BACK_OFFICE_API_V2.
"""
import hashlib
import json
import os
import shutil
import sys

MARKER = "MCM_BACK_OFFICE_API_V2"
HERE = os.path.dirname(os.path.abspath(__file__))

# What must already be on the tree, and where: the first back-office patch -
# its mounts, its edits and the files it installed - and the rate limiter's
# library, which the fax router now asks for by name.
NEEDS = [
    ("routers/Admin/index.js", "MCM_BACK_OFFICE_API_V1"),
    ("controllers/PlanController.js", "MCM_BACK_OFFICE_API_V1"),
    ("controllers/Admin/PlansController.js", "MCM_BACK_OFFICE_API_V1"),
    ("helpers/backOffice.js", "MCM_BACK_OFFICE_API_V1"),
    ("helpers/backOfficeStore.js", "MCM_BACK_OFFICE_API_V1"),
    ("controllers/Admin/BackOfficeController.js", "MCM_BACK_OFFICE_API_V1"),
    ("routers/Admin/faxLinesRoute.js", "MCM_BACK_OFFICE_API_V1"),
    ("routers/Admin/companyOverviewRoute.js", "MCM_BACK_OFFICE_API_V1"),
    ("helpers/faxLicenceStore.js", "rowsForRenewal"),
    ("middlewares/RateLimit.js", 'require("express-rate-limit")'),
]


class Stop(Exception):
    pass


def edit(src, anchor, replacement, label, times=1):
    if src.count(anchor) != times:
        raise Stop("anchor '%s' found %d times, wanted exactly %d" % (label, src.count(anchor), times))
    return src.replace(anchor, replacement)


def after(src, anchor, addition, label):
    return edit(src, anchor, anchor + addition, label)


# --- controllers/Admin/CompanyController.js ----------------------------------------------
# GET /api/admin/company/info/:uuid: the answer.

COMPANY_INFO_WAS = """            if (!model)
                return this.sendError(res, "Company not found");
            return this.sendSuccess(res, "Success", model.toJSON());
"""

COMPANY_INFO = """            if (!model)
                return this.sendError(res, "Company not found");
            /*MCM_BACK_OFFICE_API_V2*/
            /* THE FIELDS THE BACK OFFICE READS, BY NAME - not the company's
               whole row. `model.toJSON()` answered every column to the
               browser: the payment provider's customer id (stripe_token), the
               name of the company's own database (db_name), the row's
               internal id, a second copy of its feature tree
               (plan_features_temp) and the two proof columns. None of them is
               read by any screen; helpers/backOffice.companyInfo lists the
               screens and the fields each one reads, and answers those. */
            return this.sendSuccess(res, "Success", require("../../helpers/backOffice").companyInfo(model.toJSON()));
"""


def company_controller(src):
    return edit(src, COMPANY_INFO_WAS, COMPANY_INFO, 'company info: the answer')


# --- controllers/Admin/Admin.js -----------------------------------------------------------------
# POST /api/admin/login: who the answer says signed in.

ADMIN_LOGIN_WAS = """                        auth: model.dataValues,
"""

ADMIN_LOGIN = """                        /*MCM_BACK_OFFICE_API_V2*/
                        /* THE ADMINISTRATOR, WITHOUT THE HASH OF THEIR PASSWORD.
                           This answered `model.dataValues` - the row as it was
                           read for the sign-in, `password` and all - and the
                           back-office portal keeps `auth` in the browser's
                           storage. These are the other seven fields that row
                           was read with, by name, each as it was; nothing here
                           depends on any other file, so that nothing else can
                           stop an administrator signing in. (`admins` holds
                           no other secret: no reset token, no one-time-code
                           secret.) */
                        auth: {
                            uuid: model.dataValues.uuid,
                            name: model.dataValues.name,
                            email: model.dataValues.email,
                            phone: model.dataValues.phone,
                            role: model.dataValues.role,
                            access_permissions: model.dataValues.access_permissions,
                            profile: model.dataValues.profile,
                        },
"""


def admin_controller(src):
    return edit(src, ADMIN_LOGIN_WAS, ADMIN_LOGIN, 'admin sign-in: the answer')


# --- middlewares/AdminMiddleware.js ----------------------------------------------------------------
# The administrator's guard: a session that names nobody.

ADMIN_GUARD_WAS = """                const { uuid } = decoded;
"""

ADMIN_GUARD = """                const { uuid } = decoded;
                /*MCM_BACK_OFFICE_API_V2*/
                /* A session names an administrator by a uuid: text, and not
                   empty. A token that carried none made the lookup below
                   throw - answered 500, with the database library's words -
                   and one that carried `uuid: null` would have matched an
                   `admins` row whose uuid is NULL, were there ever one. Neither
                   is a session: it is answered as a session that names nobody
                   always was. */
                if (typeof uuid !== "string" || uuid.trim() === "")
                    return res.status(401).json({ message: `Unauthorized #2: Un-authenticate or deleted User` });
"""


def admin_guard(src):
    return edit(src, ADMIN_GUARD_WAS, ADMIN_GUARD, "administrator's guard: a session that names nobody")


# (file, the edit)
FILES = [
    ("controllers/Admin/CompanyController.js", company_controller),
    ("controllers/Admin/Admin.js", admin_controller),
    ("middlewares/AdminMiddleware.js", admin_guard),
]

# (source file, relative to this folder; where it is installed). Owned by the
# first patch, brought up to the form this round needs: ONE source for each.
HELPERS = [
    ("../back-office-api/backOffice.js", "helpers/backOffice.js"),
    ("../back-office-api/backOfficeStore.js", "helpers/backOfficeStore.js"),
    ("../back-office-api/BackOfficeController.js", "controllers/Admin/BackOfficeController.js"),
    ("../back-office-api/faxLinesRoute.js", "routers/Admin/faxLinesRoute.js"),
]

BACKUP = "bak-backoffice2"
# Left beside a file that was not there before the patch, so that putting the
# originals back knows to remove it. Empty.
CREATED = "new-backoffice2"
# A file on its way to being written. Moved onto its name in one step, so a
# patcher that is killed never leaves half a file under a real name.
PARTIAL = "tmp-backoffice2"
CUT_LABEL = "MCM_BACK_OFFICE_API_2_CUT"


def manifest_path(dist, stamp):
    """Where an apply notes what it is about to write."""
    return os.path.join(dist, ".back-office-api-2-%s.json" % stamp)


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
        print("   left alone: %s - it is not what that apply wrote and carries nothing of this patch (a patch under this one was put back, or cut again)" % rel)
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
        sys.stderr.write("STOPPING: this patch goes on top of the back-office API patch (MCM_BACK_OFFICE_API_V1), and this tree does not carry it: %s. "
                         "Run apply-back-office-api.sh --apply first. Nothing was written.\n" % ", ".join(missing))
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
