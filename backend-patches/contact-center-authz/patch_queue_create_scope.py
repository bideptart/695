#!/usr/bin/env python3
"""Let a contact centre be CREATED again, on a box that already carries the queue guard.

THE DEFECT
----------
`POST /api/call-queue/save` is one route doing two jobs: it creates a contact
centre and it changes one. `patch_queue_scope_guard.py` gave it
`queueMode: "required"`, which answers

    422  "Say which contact centre this is about."

to any body that names no queue. A creation cannot name one - the queue does
not exist until the handler writes it - so from the moment that guard went on
104.194.8.181 (files 2026-09-22 12:54 and 13:03 UTC, process started
2026-09-23 09:59 UTC, so the running process loaded them) NOBODY could create a
contact centre, the account owner included. Changing an existing one still
worked, which is why it read as a working guard.

Reproduced by loading the live guard file and driving it: a create-shaped body
answered 422 and an edit-shaped body reached the handler. The pair is the
point; the 422 alone would only say something was broken.

WHAT THIS CHANGES, AND WHAT IT DOES NOT
---------------------------------------
Two edits, and nothing else:

  * `middlewares/WorkdayPermissionGuard.js` learns one more queue mode,
    `required-or-create`. It behaves EXACTLY like `required` whenever the body
    names a queue. When the body names none it means "create", and that is
    decided on reach instead: a caller who is company-wide (ADMIN, and MANAGER
    by the stated gap) may create, and a caller who reaches only particular
    contact centres may not create a new one.
  * `routers/callQueueRoute.js` puts that mode on `post("/save")` - the one
    route that legitimately means two things. Every other route keeps
    `required`, and keeps its 422: "names nothing" still has no honest reading
    there, and turning it into a company-wide answer by omission is the leak
    the guard exists to close.

The decision lives in the website repo, in `src/lib/contact-center-roles.ts`
(`decideQueueWrite`), which is the tested half. If this script and that file
ever disagree, the TypeScript is right and this script is wrong.

ORDER MATTERS
-------------
This is an EXTENSION of the MCM_QUEUE_SCOPE guard and refuses on a file that
does not carry it - the exact marker is in PREREQUISITE_MARKERS_READ_ONLY below,
named there rather than here so the marker audit can tell a prerequisite from
something this script writes. On an unpatched box run `patch_queue_scope_guard.py` first; its route
table now emits the new mode, so a fresh apply needs nothing from here.

SAFETY
------
  * `--check` is the DEFAULT. Nothing is written unless `--apply` is passed.
  * Every write is preceded by a timestamped `.bak-queuecreate-` copy.
  * The candidate is run through `node --check` under a `.js` name BEFORE it
    replaces anything, and every anchor must match EXACTLY ONCE or the file is
    refused whole.
  * Re-running after a successful apply reports ALREADY APPLIED, per file.
  * It restarts nothing. A patched file on disk is not a patched file in the
    running process, and making that true is a deploy, which needs the owner.
    Load every patched module from a copy of the live tree before any reload -
    22 September, when a file that parsed but threw on load took the API down
    for 70 seconds.
"""

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile
import time

MARKER = "MCM_QUEUE_CREATE_V1"

# The marker this extension REQUIRES, named so a refusal can say ORDERING
# rather than DRIFT. Read, never written.
PREREQUISITE_MARKERS_READ_ONLY = {
    "middlewares/WorkdayPermissionGuard.js": [("MCM_QUEUE_SCOPE_V2", "patch_queue_scope_guard.py")],
    "routers/callQueueRoute.js": [("MCM_QUEUE_SCOPE_V2", "patch_queue_scope_guard.py")],
}

GUARD = "middlewares/WorkdayPermissionGuard.js"
ROUTER = "routers/callQueueRoute.js"

# Read from the table above rather than repeated as a literal, for the same
# reason: a prerequisite is not a write target.
BASE_MARKER = PREREQUISITE_MARKERS_READ_ONLY[ROUTER][0][0]

# ---------------------------------------------------------------------------
# The guard: one more mode, and the create it lets through.
# ---------------------------------------------------------------------------
MODE_OLD = '            if (options.queueMode === "required") {'
MODE_NEW = (
    '            /*' + MARKER + ': "required-or-create" is "required" plus one named\n'
    '               exception. Mirrors decideQueueWrite in the website\'s\n'
    '               src/lib/contact-center-roles.ts, which is the tested half. */\n'
    '            if (options.queueMode === "required" || options.queueMode === "required-or-create") {'
)

REFUSAL_OLD = '''                if (!named.length && !(mcmRouteNamesAPerson && isSelf)) {
                    return res.status(422).json({
                        success: false,
                        message: "Say which contact centre this is about.",
                        permission: asked,
                    });
                }'''

REFUSAL_NEW = '''                if (!named.length && !(mcmRouteNamesAPerson && isSelf)) {
                    /* ''' + MARKER + ''': THE OTHER exception. A creation CANNOT name a
                       queue - the queue does not exist until the handler writes
                       it - so on a create-or-edit route "names nothing" is the
                       create, and it is decided on reach: company-wide may
                       create, queue-scoped may not. Every other route keeps the
                       422 below, because there "names nothing" still has no
                       honest reading. */
                    if (options.queueMode === "required-or-create") {
                        if (!scope.companyWide) {
                            return res.status(403).json({
                                success: false,
                                message: "You can change your own contact centres, but not create a new one.",
                                permission: asked,
                            });
                        }
                    }
                    else {
                        return res.status(422).json({
                            success: false,
                            message: "Say which contact centre this is about.",
                            permission: asked,
                        });
                    }
                }'''

# ---------------------------------------------------------------------------
# The router: the one route that means two things.
# ---------------------------------------------------------------------------
ROUTE_ANCHOR = 'post("/save"'
ROUTE_OLD = '{ queue: (req) => (req.body || {}).uuid, queueMode: "required" }'
ROUTE_NEW = '{ queue: (req) => (req.body || {}).uuid, queueMode: "required-or-create" }/*' + MARKER + '*/'


def say(message):
    print(message, flush=True)


def md5(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def node_check(source):
    """Parse the candidate before it is allowed to replace anything.

    The temp file is given a `.js` name: `node --check` rejects a file without
    one, and that refusal has been misread as a broken patch before.
    """
    handle, path = tempfile.mkstemp(suffix=".js")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as out:
            out.write(source)
        result = subprocess.run(["node", "--check", path], capture_output=True, text=True)
        return result.returncode == 0, (result.stderr or "").strip()
    finally:
        os.unlink(path)


def transform_guard(text):
    """One more mode, and the create branch. Both anchors, or neither."""
    if text.count(MODE_OLD) != 1:
        return None, "the queueMode test was found {0} times, wanted exactly 1".format(text.count(MODE_OLD))
    if text.count(REFUSAL_OLD) != 1:
        return None, "the 'names nothing' refusal was found {0} times, wanted exactly 1".format(text.count(REFUSAL_OLD))
    return text.replace(MODE_OLD, MODE_NEW, 1).replace(REFUSAL_OLD, REFUSAL_NEW, 1), ""


def transform_router(text):
    """Only the /save line, and only its queue options."""
    lines = text.split("\n")
    hits = [i for i, line in enumerate(lines) if ROUTE_ANCHOR in line and BASE_MARKER in line]
    if len(hits) != 1:
        return None, "found {0} guarded /save registrations, wanted exactly 1".format(len(hits))
    line = lines[hits[0]]
    if line.count(ROUTE_OLD) != 1:
        return None, "the /save line does not carry the expected queue options"
    lines[hits[0]] = line.replace(ROUTE_OLD, ROUTE_NEW, 1)
    return "\n".join(lines), ""


TARGETS = [
    (GUARD, transform_guard),
    (ROUTER, transform_router),
]


def read(path):
    with open(path, encoding="utf-8") as handle:
        return handle.read()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default="/var/www/prod/default-api/dist",
                        help="the dist tree to work on (a copy, for a rehearsal)")
    parser.add_argument("--apply", action="store_true", help="write the files (default: say what would happen)")
    args = parser.parse_args()

    stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
    say("=" * 70)
    say("Contact centre CREATE, on a box already carrying {0}".format(BASE_MARKER))
    say("Root:   {0}".format(args.root))
    say("Marker: {0}".format(MARKER))
    say("Mode:   {0}".format("APPLY" if args.apply else "CHECK (nothing will be written)"))
    say("=" * 70)

    # PHASE ONE: decide about every target before writing any of them.
    plan = []
    refused = 0
    for relative, transform in TARGETS:
        path = os.path.join(args.root, relative)
        if not os.path.exists(path):
            say("  REFUSED       {0} - not found".format(relative))
            refused += 1
            continue
        text = read(path)
        missing = [m for m, owner in PREREQUISITE_MARKERS_READ_ONLY.get(relative, []) if m not in text]
        if missing:
            say("  REFUSED       {0} - ORDERING: it does not carry {1}. Run "
                "patch_queue_scope_guard.py first.".format(relative, ", ".join(missing)))
            refused += 1
            continue
        if MARKER in text:
            say("  ALREADY       {0}".format(relative))
            continue
        candidate, why = transform(text)
        if candidate is None:
            say("  REFUSED       {0} - {1}".format(relative, why))
            refused += 1
            continue
        parsed, error = node_check(candidate)
        if not parsed:
            say("  REFUSED       {0} - the patched file does not parse: {1}".format(relative, error))
            refused += 1
            continue
        say("  WOULD WRITE   {0}  (md5 {1} -> {2})".format(relative, md5(path), hashlib.md5(candidate.encode("utf-8")).hexdigest()))
        plan.append((path, relative, candidate))

    if refused:
        say("")
        say("REFUSED: {0} target(s). Nothing written.".format(refused))
        return 1
    if not plan:
        say("")
        say("Nothing to do - every target already carries {0}.".format(MARKER))
        return 0
    if not args.apply:
        say("")
        say("CHECK ONLY. Re-run with --apply to write the {0} file(s) above.".format(len(plan)))
        return 0

    # PHASE TWO: write, each behind its own backup.
    for path, relative, candidate in plan:
        backup = "{0}.bak-queuecreate-{1}".format(path, stamp)
        shutil.copy2(path, backup)
        with open(path, "w", encoding="utf-8") as handle:
            handle.write(candidate)
        say("  WRITTEN       {0}  (backup {1})".format(relative, os.path.basename(backup)))

    say("")
    say("Written. NOTHING WAS RESTARTED, so the running process still has the old")
    say("code. Load every patched module from a copy of this tree, then ask the")
    say("owner before reloading default-api.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
