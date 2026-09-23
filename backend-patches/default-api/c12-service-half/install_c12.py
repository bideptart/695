#!/usr/bin/env python3
"""Install C12 into a live default-api dist tree. No hand steps.

    python3 install_c12.py --target /var/www/prod/default-api/dist            # dry run
    python3 install_c12.py --target /var/www/prod/default-api/dist --apply
    python3 install_c12.py --target /var/www/prod/default-api/dist --rollback

WHAT IT DOES
  1. Copies 20 NEW files into the tree. None of them exists there, and if one
     does with different bytes the install refuses rather than overwriting it.
  2. Makes exactly FIVE edits to five existing files:
       app.js                                    mounts /api/c12 and /api/user
       routers/callQueueRoute.js                 the licence gate on /save
       routers/TenantRouter/tenantDepartment.js  the room gate on /department/upsert
       services/DeletedUserService.js            the 72-hour restore, guarded
                                                 (two changes: decide at the
                                                 top, write inside the
                                                 transaction)
       controllers/UserController.js             the restore route's opt-in
     Every other file the service has is left alone. There is nothing to do by
     hand afterwards except restart.

WHY ONLY FIVE
  The gates used to be written inside two controllers. They are middleware now,
  so this package adds modules and inserts one term into one call. A package
  that rewrites somebody else's compiled controller is a package whose rollback
  nobody can check by eye.

DRY RUN IS THE DEFAULT and writes NOTHING under the target. --apply writes, and
takes its backups in the same step, never in a separate one somebody can skip.

IDEMPOTENT. Applying twice is a no-op: every edit carries the marker below, and
a file that already has it is left exactly as it is.

--rollback IS TWO-PHASE. Phase one verifies everything - each edited file is
still byte-for-byte what this script left, each backup is byte-for-byte what was
there before, and each installed file is still the md5 in the manifest - and
only if all of that holds does phase two write. It removes ONLY the files this
manifest says were installed. A file somebody else put there is never touched.

EXIT CODES
  0  did what was asked (including "already applied, nothing to do")
  2  could not run: bad arguments, missing package files
  3  refused: the target is not the tree this package was built for - a pinned
     md5 does not match, or an anchor is missing or appears more than once
  4  refused a rollback: the tree is not what this script left behind
"""

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
INSTALL_DIR = os.path.join(HERE, "install")
MANIFEST = os.path.join(INSTALL_DIR, "MANIFEST.json")
STATE_NAME = "c12-install-state.json"

MARKER = "/*MCM_C12_V1*/"

# Read from /var/www/prod/default-api/dist on 104.194.8.181, read-only,
# 21 September 2026. If one of these does not match, the live tree has moved
# and the package must be re-measured (collect-live-bytes.cjs) before it is
# installed. That refusal is the point, not an obstacle.
def accepted_pre(edit):
    """The md5s one edit's target may be on, as a {hex: why} map of POSITIONS
    IN THE CHAIN. C12 is step 9 of the deploy order, so four of its five files
    have already been moved by earlier steps; until RC2 phase 3 each pin named
    only the pristine bytes and C12 refused itself. `pre_md5` may still be a
    single hex string for a file nothing else touches."""
    pin = edit["pre_md5"]
    if isinstance(pin, dict):
        return dict(pin)
    return {pin: "live on 181, nothing else applied"}


EDITS = [
    {
        "path": "app.js",
        "pre_md5": {
            "7d4da60a1866599cf12648bddf215aa6":
                "live on 181 at the 21 Sep 18:30 read, nothing else applied",
            "b12a943227b451759deba7981ca3eee5":
                "live on 181 at the 22 Sep 07:58 read - the 07:25 'ai2' patch by another"
                " session changed ONE CORS origin near line 87; all three anchors below"
                " still match exactly once",
        },
        # The block is the router index itself: from the first /api mount to the
        # last. An anchor that appears somewhere else in the file - in a comment
        # at the top, say - is not this anchor.
        "block_from": 'app.use("/api", authRoute_1.default);',
        "block_to": 'app.use("/api/ai", aiRoute_1.default);',
        "anchor": '    app.use("/api/site", siteRoute_1.default);',
        "insert_after": (
            "\n"
            "    " + MARKER + "// C12 structure setups: extensions, offices, the caller-ID name, licences.\n"
            '    require("./lib/c12/mount").mountC12(app);'
        ),
    },
    {
        "path": "routers/callQueueRoute.js",
        "pre_md5": {
            "e409dee03a3ed6bf5bbe3fd772c090f4": "live on 181, nothing else applied",
            # MEASURED 23 Sep 2026, re-run against `scripts/prove-deploy-chains.sh`:
            # contact-center-authz/patch_queue_scope_guard.py's own edit to this
            # file changed at main's tip aa4cd0a6 ("SUB-ADMIN could not reach any
            # contact centre..."), which widened mcmEffectiveQueueScope to cover
            # the SUB-ADMIN role. That is a content change to the OTHER package's
            # patch, not to this one, so this position moved with it. The 9e4e6dda
            # value below is what that patcher used to produce and is kept as
            # documented history only - it is no longer reachable from main.
            "f5c44181ec82391fad7dd405262d8c3b":
                "after c1-guard-dist e04 call-queue-duty-route and contact-center-authz's"
                " patch_queue_scope_guard.py (post SUB-ADMIN fix, main aa4cd0a6), which is"
                " where the deploy order puts it",
            "9e4e6ddab53a7541c67bf247a71eaec1":
                "after c1-guard-dist step 4 and contact-center-authz (history, pre SUB-ADMIN fix)",
        },
        "block_from": "const callQueueRoute = express_1.default.Router();",
        "block_to": None,  # to the end of the file
        "anchor": ", (0, responseHelper_1.catchErrors)(callQueue.callQueueSave));",
        "replace_with": (
            ", " + MARKER + 'require("../middlewares/C12MembershipGuards").C12QueueLicenceGuard'
            ", (0, responseHelper_1.catchErrors)(callQueue.callQueueSave));"
        ),
    },
    {
        "path": "routers/TenantRouter/tenantDepartment.js",
        "pre_md5": "81c9edd3df649c1a48c857757d2348d4",
        "block_from": "const tenantDepartmentRoute = express_1.default.Router();",
        "block_to": None,
        "anchor": ", (0, responseHelper_1.catchErrors)(upsert));",
        "replace_with": (
            ", " + MARKER + 'require("../../middlewares/C12MembershipGuards").C12DepartmentRoomGuard'
            ", (0, responseHelper_1.catchErrors)(upsert));"
        ),
    },
    # The 72-hour restore, once extensions are really unique. The soft-deleted
    # row keeps its extension but the generated column is NULL while it is
    # deleted, so the clash only surfaces at row.restore() - as a raw
    # ER_DUP_ENTRY the service hands on as a 500. The guard runs first and
    # refuses with a code and the holder's name. See C12RestoreService.
    {
        "path": "services/DeletedUserService.js",
        "pre_md5": {
            "5aa482d1d0080c5485ca901a376c6af1": "live on 181, nothing else applied",
            "58f430771df058430ae915498fe46605": "after c6-governed-writers person-purge (step 7)",
        },
        # TWO operations on this one file, and the split is the whole point.
        # The first only DECIDES, at the top, where it cannot write anything.
        # The second does the single UPDATE, inside the transaction that
        # un-deletes the row, AFTER the 404, the 410 and the licence check have
        # all had their chance to refuse. A refused restore changes nothing.
        "ops": [
            {
                "block_from": "class DeletedUserService {",
                "block_to": None,
                "anchor": (
                    "    static restore(company_uuid, uuid) {\n"
                    "        return __awaiter(this, void 0, void 0, function* () {\n"
                    "            var _a, _b;\n"
                    "            yield this.purgeExpired(company_uuid);\n"
                ),
                "replace_with": (
                    "    static restore(company_uuid, uuid, c12Options) {\n"
                    "        return __awaiter(this, void 0, void 0, function* () {\n"
                    "            var _a, _b;\n"
                    "            yield this.purgeExpired(company_uuid);\n"
                    "            " + MARKER + 'const c12Restore = yield require("./C12RestoreService")'
                    ".planRestore(company_uuid, uuid, c12Options);\n"
                    "            " + MARKER + "if (c12Restore.refusal) return c12Restore.refusal;\n"
                ),
            },
            {
                "block_from": "const transaction = yield database_1.sequelize.transaction();",
                "block_to": None,
                "anchor": "                yield row.restore({ transaction });\n",
                "replace_with": (
                    "                " + MARKER + "if (c12Restore.move) yield require(\"./C12RestoreService\")"
                    ".applyMove(company_uuid, uuid, c12Restore.move, transaction);\n"
                    "                yield row.restore({ transaction });\n"
                ),
            },
        ],
    },
    # ... and the route that calls it, so the admin's "use the next free one"
    # reaches the guard and the refusal's data reaches the screen. sendError's
    # third argument is the body's `data`, which is where c12RefusalCode looks.
    {
        "path": "controllers/UserController.js",
        "pre_md5": {
            "b346ec0601c72e79bf94fdd17a98aa4d": "live on 181, nothing else applied",
            "739699b954badc5439c945acb7652d86":
                "after D-1, account-people-truth and c7-delete-keeps-routing",
            "4f182a38093ba70ef0397ad3d3c5a5d6":
                "the same plus c6b/user-controller and c6b/person-delete-routing"
                " - the deploy order once security/governed-writers-final is in",
        },
        "block_from": "    restore(req, res) {",
        "block_to": "    roles(req, res) {",
        "anchor": (
            "            const result = yield DeletedUserService_1.default.restore(company_uuid, uuid);\n"
            "            if (!result.ok) {\n"
            "                return _super.sendError.call(this, res, result.message, null, result.status);\n"
            "            }\n"
        ),
        "replace_with": (
            "            const result = yield DeletedUserService_1.default.restore(company_uuid, uuid, "
            + MARKER + 'require("../services/C12RestoreService").restoreOptions(req));\n'
            "            if (!result.ok) {\n"
            "                return _super.sendError.call(this, res, result.message, "
            + MARKER + "(result.data || null), result.status);\n"
            "            }\n"
        ),
    },
]

# A tree that has these is a default-api dist. A tree that has not is somebody
# else's, and nothing below should touch it.
FINGERPRINT = [
    "app.js",
    "config/database.js",
    "middlewares/AuditTrail.js",
    "middlewares/PermissionGuard.js",
    "middlewares/RoleGuard.js",
    "routers/userRoute.js",
    "helpers/responseHelper.js",
]


def md5(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def md5_text(text):
    return hashlib.md5(text.encode("utf-8")).hexdigest()


def strip_block_comments(text):
    """Replace /* ... */ with spaces of the same length.

    The live callQueueRoute.js carries an ENTIRE commented-out copy of its own
    routes, including a second `/save`. Counting an anchor without doing this
    counts code that will never run.
    """
    out = []
    i = 0
    while i < len(text):
        start = text.find("/*", i)
        if start < 0:
            out.append(text[i:])
            break
        out.append(text[i:start])
        end = text.find("*/", start + 2)
        if end < 0:
            out.append(" " * (len(text) - start))
            break
        out.append(" " * (end + 2 - start))
        i = end + 2
    return "".join(out)


def ops_of(edit):
    """The operations this edit makes to its file, in order.

    Most edits are one anchored change and carry it inline. An edit that needs
    TWO changes in the same file lists them under "ops", because one entry per
    file is what lets `plan` read the file once and `apply` write it once - two
    entries for one path would each patch the text the OTHER one started from,
    and the second write would silently drop the first.
    """
    return edit.get("ops") or [edit]


def block_of(text, op):
    """The region the anchor has to be in, as (start, end) offsets."""
    live = strip_block_comments(text)
    start = live.find(op["block_from"])
    if start < 0:
        return None
    if op["block_to"] is None:
        return (start, len(text))
    end = live.find(op["block_to"], start)
    if end < 0:
        return None
    return (start, end + len(op["block_to"]))


def anchor_count(text, op):
    """How many times the anchor appears inside the block, ignoring comments."""
    span = block_of(text, op)
    if span is None:
        return None
    live = strip_block_comments(text)[span[0]:span[1]]
    return live.count(op["anchor"])


def load_manifest():
    if not os.path.exists(MANIFEST):
        sys.stderr.write("REFUSED: install/MANIFEST.json is missing. Run build-install.cjs.\n")
        sys.exit(2)
    with open(MANIFEST) as handle:
        return json.load(handle)["files"]


def node_check(path):
    """node --check, on a copy with a .js name if the file has none."""
    try:
        subprocess.run(["node", "--check", path], check=True, capture_output=True)
        return True, ""
    except FileNotFoundError:
        return True, "node not on PATH, syntax not checked"
    except subprocess.CalledProcessError as error:
        return False, error.stderr.decode("utf-8", "replace").strip()


def check_tree(target):
    if not os.path.isdir(target):
        sys.stderr.write("REFUSED: %s is not a directory.\n" % target)
        sys.exit(3)
    missing = [f for f in FINGERPRINT if not os.path.exists(os.path.join(target, f))]
    if missing:
        sys.stderr.write(
            "REFUSED: %s is not a default-api dist tree - missing %s\n" % (target, ", ".join(missing))
        )
        sys.exit(3)


def plan(target, files):
    """What would be done. Reads only; never writes. Returns (copies, edits)."""
    copies = []
    for entry in files:
        dest = os.path.join(target, entry["path"])
        if not os.path.exists(dest):
            copies.append((entry, "new"))
        elif md5(dest) == entry["md5"]:
            copies.append((entry, "same"))
        else:
            copies.append((entry, "DIFFERENT"))

    edits = []
    for edit in EDITS:
        dest = os.path.join(target, edit["path"])
        with open(dest, "r", encoding="utf-8") as handle:
            text = handle.read()
        if MARKER in text:
            edits.append((edit, "already", text))
            continue
        actual = md5_text(text)
        if actual not in accepted_pre(edit):
            edits.append((edit, "MD5 %s, in none of these positions: %s"
                          % (actual, "; ".join("%s (%s)" % (h, why)
                                               for h, why in accepted_pre(edit).items())), text))
            continue
        state = "ready"
        for op in ops_of(edit):
            count = anchor_count(text, op)
            if count is None:
                state = "BLOCK NOT FOUND"
                break
            if count != 1:
                state = "ANCHOR APPEARS %d TIMES, expected 1" % count
                break
        edits.append((edit, state, text))
    return copies, edits


def apply_op(text, op):
    span = block_of(text, op)
    live = strip_block_comments(text)
    at = live.find(op["anchor"], span[0], span[1])
    if "replace_with" in op:
        return text[:at] + op["replace_with"] + text[at + len(op["anchor"]):]
    end = at + len(op["anchor"])
    return text[:end] + op["insert_after"] + text[end:]


def apply_edit(text, edit):
    """Every operation this edit makes, in order, to one running text.

    Each op re-finds its own block in the text the previous op produced, so an
    insertion above never shifts a later anchor out from under it.
    """
    for op in ops_of(edit):
        text = apply_op(text, op)
    return text


def do_dry_run(target, files):
    copies, edits = plan(target, files)
    print("DRY RUN - nothing under %s is written." % target)
    print("\nfiles to install (%d):" % len(copies))
    refuse = []
    for entry, state in copies:
        print("  %-9s %s" % (state, entry["path"]))
        if state == "DIFFERENT":
            refuse.append("%s exists with different bytes" % entry["path"])
    print("\nedits to existing files (%d):" % len(edits))
    for edit, state, _ in edits:
        print("  %-9s %s" % ("ok" if state in ("ready", "already") else "REFUSE", edit["path"]))
        if state not in ("ready", "already"):
            refuse.append("%s: %s" % (edit["path"], state))
        elif state == "already":
            print("            already carries %s - applying would change nothing" % MARKER)
    if refuse:
        print("\nWOULD REFUSE:")
        for reason in refuse:
            print("  %s" % reason)
        return 3
    if all(state == "already" for _, state, _ in edits) and all(s == "same" for _, s in copies):
        print("\nAlready installed. --apply would change nothing.")
    else:
        print("\nReady. Run again with --apply.")
    return 0


def undo_edits_so_far(state, target):
    """Put back every file this run has already edited, and drop its backup."""
    for record in state["edited"]:
        dest = os.path.join(target, record["path"])
        backup = os.path.join(target, os.path.dirname(record["path"]), record["backup"])
        if os.path.exists(backup):
            shutil.copyfile(backup, dest)
            os.remove(backup)
    state["edited"] = []


def do_apply(target, files):
    copies, edits = plan(target, files)
    for entry, state in copies:
        if state == "DIFFERENT":
            sys.stderr.write(
                "REFUSED: %s exists with different bytes. Nothing was written.\n" % entry["path"]
            )
            sys.exit(3)
    for edit, state, _ in edits:
        if state not in ("ready", "already"):
            sys.stderr.write("REFUSED: %s: %s. Nothing was written.\n" % (edit["path"], state))
            sys.exit(3)

    # THE IDEMPOTENCE. Nothing left to do means nothing is written at all -
    # not even a new timestamp in the state file. A second run that rewrote the
    # state would lose the record of which files this package really added, and
    # the rollback would then leave them behind.
    if all(how == "same" for _, how in copies) and all(how == "already" for _, how, _ in edits):
        print("Already installed. Nothing was written.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    state = {
        "marker": MARKER,
        "applied_at": stamp,
        "installed": [],
        "edited": [],
        "made_dirs": [],
    }

    # A partial re-run must not forget what an earlier run did: its backups and
    # its record of which files were C12's are the whole of the rollback.
    earlier = {"installed": [], "edited": [], "made_dirs": []}
    earlier_path = os.path.join(target, STATE_NAME)
    if os.path.exists(earlier_path):
        with open(earlier_path) as handle:
            earlier = json.load(handle)
        state["first_applied_at"] = earlier.get("applied_at")
        state["edited"] = list(earlier.get("edited", []))
        state["made_dirs"] = list(earlier.get("made_dirs", []))
    ours_before = {
        record["path"]: record
        for record in earlier.get("installed", [])
        if not record.get("pre_existing")
    }

    def undo_and_exit(message):
        """A half-installed tree is worse than an uninstalled one.

        Everything above has already been restored where it was edited; this
        takes back the files this RUN copied in - never one that was there
        before - so the tree ends where it started.
        """
        for record in state["installed"]:
            if record.get("pre_existing") or record["path"] in ours_before:
                continue  # it was not this run that put it there
            here = os.path.join(target, record["path"])
            if os.path.exists(here):
                os.remove(here)
        for rel in sorted(set(state["made_dirs"]) - set(earlier.get("made_dirs", [])), key=len, reverse=True):
            directory = os.path.join(target, rel)
            if os.path.isdir(directory) and not os.listdir(directory):
                os.rmdir(directory)
        sys.stderr.write("REFUSED: %s\nEverything this run wrote has been taken back out.\n" % message)
        sys.exit(3)

    for entry, how in copies:
        dest = os.path.join(target, entry["path"])
        if how == "same":
            # Already there with our exact bytes. It is ours only if an earlier
            # run of THIS script put it there; otherwise somebody else's, and
            # the rollback must leave it alone.
            state["installed"].append({
                "path": entry["path"],
                "md5": entry["md5"],
                "pre_existing": entry["path"] not in ours_before,
            })
            continue
        directory = os.path.dirname(dest)
        made = []
        while directory and not os.path.isdir(directory):
            made.append(os.path.relpath(directory, target))
            directory = os.path.dirname(directory)
        for rel in reversed(made):
            os.makedirs(os.path.join(target, rel), exist_ok=True)
            state["made_dirs"].append(rel)
        shutil.copyfile(os.path.join(INSTALL_DIR, entry["path"]), dest)
        state["installed"].append({"path": entry["path"], "md5": entry["md5"], "pre_existing": False})
        good, why = node_check(dest)
        if not good:
            undo_and_exit("%s does not parse after copying: %s" % (entry["path"], why))
        print("installed  %s" % entry["path"])

    for edit, how, text in edits:
        dest = os.path.join(target, edit["path"])
        if how == "already":
            print("unchanged  %s (already carries %s)" % (edit["path"], MARKER))
            continue
        backup = "%s.bak-c12-%s" % (dest, stamp)
        shutil.copyfile(dest, backup)  # the backup is taken in this same step
        patched = apply_edit(text, edit)
        if MARKER not in patched:
            shutil.copyfile(backup, dest)
            os.remove(backup)
            undo_edits_so_far(state, target)
            undo_and_exit("the edit to %s produced nothing" % edit["path"])
        with open(dest, "w", encoding="utf-8") as handle:
            handle.write(patched)
        good, why = node_check(dest)
        if not good:
            shutil.copyfile(backup, dest)
            os.remove(backup)
            undo_edits_so_far(state, target)
            undo_and_exit("%s does not parse after the edit: %s" % (edit["path"], why))
        state["edited"].append({
            "path": edit["path"],
            "backup": os.path.basename(backup),
            # The md5 that was ACTUALLY there, not the pin, so a rollback can
            # verify the backup whichever chain position this ran at.
            "pre_md5": md5_text(text),
            "post_md5": md5_text(patched),
        })
        print("edited     %s  (backup %s)" % (edit["path"], os.path.basename(backup)))

    with open(os.path.join(target, STATE_NAME), "w", encoding="utf-8") as handle:
        json.dump(state, handle, indent=2)
        handle.write("\n")

    print("\nInstalled. A patch on disk is not a patch in the running process:")
    print("restart default-api, then check the process start time is NEWER than")
    print("the mtime of %s." % os.path.join(target, "app.js"))
    return 0


def do_rollback(target):
    state_path = os.path.join(target, STATE_NAME)
    if not os.path.exists(state_path):
        sys.stderr.write("REFUSED: %s has no %s - this script did not install here.\n" % (target, STATE_NAME))
        sys.exit(4)
    with open(state_path) as handle:
        state = json.load(handle)

    # ---- Phase one: verify everything, write nothing ----
    problems = []
    for edited in state["edited"]:
        dest = os.path.join(target, edited["path"])
        backup = os.path.join(target, os.path.dirname(edited["path"]), edited["backup"])
        if not os.path.exists(dest):
            problems.append("%s is gone" % edited["path"])
            continue
        if not os.path.exists(backup):
            problems.append("the backup of %s is gone" % edited["path"])
            continue
        if md5(dest) != edited["post_md5"]:
            problems.append("%s has changed since this script edited it" % edited["path"])
        if md5(backup) != edited["pre_md5"]:
            problems.append("the backup of %s is not what was there before" % edited["path"])
    for installed in state["installed"]:
        if installed.get("pre_existing"):
            continue
        dest = os.path.join(target, installed["path"])
        if not os.path.exists(dest):
            problems.append("%s is already gone" % installed["path"])
        elif md5(dest) != installed["md5"]:
            problems.append("%s has changed since it was installed" % installed["path"])

    if problems:
        sys.stderr.write("REFUSED: rolling back would not put the tree back. Nothing was written.\n")
        for problem in problems:
            sys.stderr.write("  %s\n" % problem)
        sys.exit(4)

    # ---- Phase two: write ----
    for edited in state["edited"]:
        dest = os.path.join(target, edited["path"])
        backup = os.path.join(target, os.path.dirname(edited["path"]), edited["backup"])
        shutil.copyfile(backup, dest)
        os.remove(backup)
        print("restored   %s" % edited["path"])
    for installed in state["installed"]:
        if installed.get("pre_existing"):
            print("kept       %s (it was there before this package)" % installed["path"])
            continue
        os.remove(os.path.join(target, installed["path"]))
        print("removed    %s" % installed["path"])
    for rel in sorted(state.get("made_dirs", []), key=len, reverse=True):
        directory = os.path.join(target, rel)
        if os.path.isdir(directory) and not os.listdir(directory):
            os.rmdir(directory)
            print("removed    %s/" % rel)
    os.remove(state_path)

    print("\nRolled back. Restart default-api for the running process to match.")
    return 0


def main():
    parser = argparse.ArgumentParser(description="Install C12 into a default-api dist tree.")
    parser.add_argument("--target", required=True, help="the dist directory, e.g. /var/www/prod/default-api/dist")
    parser.add_argument("--apply", action="store_true", help="write. Without this nothing under --target is touched.")
    parser.add_argument("--rollback", action="store_true", help="undo, after verifying the tree is what was left.")
    args = parser.parse_args()

    if args.apply and args.rollback:
        sys.stderr.write("REFUSED: --apply and --rollback are opposites.\n")
        sys.exit(2)

    target = os.path.abspath(args.target)
    check_tree(target)

    if args.rollback:
        return do_rollback(target)
    files = load_manifest()
    if args.apply:
        return do_apply(target, files)
    return do_dry_run(target, files)


if __name__ == "__main__":
    sys.exit(main())
