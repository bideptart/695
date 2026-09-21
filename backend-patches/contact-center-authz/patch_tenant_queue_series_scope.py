#!/usr/bin/env python3
"""Make callQueueSeries answer about the caller's contact centres, not all of them.

THE ONE EXPRESSION LANE R FOUND, CLOSED
---------------------------------------
`TenantController.callQueueSeries` on 181, around line 606:

    const wanted = new Set((body.queue_uuids || []).map(...).filter(Boolean));
    ...
    .filter((row) => row.uuid && (!wanted.size || wanted.has(row.uuid)));

`!wanted.size` means "no filter", so an EMPTY `body.queue_uuids` returns every
queue in the company, to any signed-in caller. That is the whole analytics
scope gap in one expression.

WHY A ROUTE GUARD ALONE DOES NOT FIX IT
---------------------------------------
`patch_queue_scope_guard.py` puts `req.mcmQueueScope` on the request. A guard
can narrow what a caller may ASK for; it cannot narrow what a handler does with
an empty ask. So the guard and this land together, and this script is separate
from that one because it edits a controller and not a route, and a reviewer
should see the two as two changes.

THE DISTINCTION THAT IS THE WHOLE FIX
-------------------------------------
`req.mcmQueueScope` has three values and they are three different answers:

    undefined  the guard did not run on this route. Behave exactly as today.
    null       company-wide reach. Every queue, unchanged, for an owner.
    []         answer about NOTHING.

The last one is the trap. `[]` fed into the existing `!wanted.size` test reads
as "no filter", which is "everything" - the precise inversion this is meant to
stop. It is therefore handled BEFORE `wanted` is built, and returns the same
empty-shaped 200 the handler already returns when a company has no queues, so a
screen renders "nothing to show" instead of an error.

SAFETY
------
  * `--check` is the DEFAULT. Nothing is written without `--apply`.
  * A timestamped `.bak-` copy is written beside the file first.
  * `node --check` runs on the candidate before it replaces anything, via a
    temp file with a `.js` name (node refuses to parse one without it, and it
    reads as "your file is corrupt" if you let it).
  * Re-running reports ALREADY APPLIED and changes nothing.
  * It restarts nothing.

USAGE
    python3 patch_tenant_queue_series_scope.py                  # check
    python3 patch_tenant_queue_series_scope.py --apply          # write
    python3 patch_tenant_queue_series_scope.py --root /a/copy   # rehearse
"""

import argparse
import datetime
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile

PROD_DEFAULT = "/var/www/prod/default-api/dist"
RELATIVE = os.path.join("controllers", "Tenant", "TenantController.js")

MARKER = "MCM_QUEUE_SERIES_SCOPE_V1"

# THE PIN - RC2 phase 4. This patcher carried no EXPECTED_MD5, so it would have
# edited whatever bytes it found. Measured on host 215 by replaying RC2's
# consolidated deploy order against a replica of 181's 21 Sep bytes; nothing
# before this hop touches TenantController.js, so the set has one member today.
# An md5 in no set is REFUSED with exit code 3.
EXPECTED_MD5 = {
    "11feac22cf68cb5936042a59c4bfab0f":
        "live on 181; nothing in the order patches this file before this hop",
}

# A marker left by a package that comes AFTER this one. Finding one means the
# order was run out of sequence, which is not the same mistake as drift.
SUCCESSOR_MARKERS_READ_ONLY = []

ANCHOR = "            const wanted = new Set((body.queue_uuids || []).map((uuid) => String(uuid || \"\").trim()).filter(Boolean));"

INSERT = """            /* MCM_QUEUE_SERIES_SCOPE_V1: which contact centres may this caller
               be told about?

               `req.mcmQueueScope` is put here by RequireWorkdayPermission's
               queue option (patch_queue_scope_guard.py). Three values, three
               different answers, and conflating the last two is the bug this
               closes:

                 undefined  the guard did not run. Behave as before.
                 null       company-wide reach. Every queue, as today.
                 []         answer about NOTHING.

               `[]` must NOT fall through to the `!wanted.size` test below,
               which reads an empty set as "no filter" and therefore as
               "every queue in the company" - the exact inversion. Answered
               here instead, with the same empty shape the handler already
               returns when a company has no queues, so a screen shows
               "nothing to show" rather than an error. */
            const mcmQueueScope = req.mcmQueueScope;
            if (Array.isArray(mcmQueueScope) && mcmQueueScope.length === 0) {
                return response.status(200).json({
                    success: true,
                    data: { message: "Success.", result: { granularity: body.granularity || "hour", buckets: [], queues: [], totals: null } },
                });
            }
            const mcmWantedSource = Array.isArray(mcmQueueScope)
                ? mcmQueueScope
                : (body.queue_uuids || []);
            const wanted = new Set(mcmWantedSource.map((uuid) => String(uuid || "").trim()).filter(Boolean));"""


def say(message):
    print(message, flush=True)


def md5(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def node_check(source):
    handle = tempfile.NamedTemporaryFile("w", suffix=".js", delete=False)
    try:
        handle.write(source)
        handle.close()
        result = subprocess.run(["node", "--check", handle.name],
                                capture_output=True, text=True)
        return result.returncode == 0, (result.stderr or "").strip()
    finally:
        os.unlink(handle.name)


def backup(path):
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    target = "{0}.bak-queueseries-{1}".format(path, stamp)
    shutil.copy2(path, target)
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true",
                        help="write the change. Without it, nothing is written.")
    parser.add_argument("--root", default=PROD_DEFAULT,
                        help="the dist root to patch. Point it at a COPY to rehearse.")
    args = parser.parse_args()
    path = os.path.join(args.root, RELATIVE)

    say("=" * 70)
    say("callQueueSeries scope - {0}".format(
        "APPLY" if args.apply else "CHECK (default; nothing will be written)"))
    say("Host: {0}".format(os.uname().nodename))
    say("File: {0}{1}".format(path, "" if args.root == PROD_DEFAULT else "   [REHEARSAL]"))
    say("=" * 70)

    if not os.path.exists(path):
        say("")
        say("{0} does not exist on this host. Nothing was done.".format(path))
        return 2

    with open(path, "r", encoding="utf-8") as handle:
        original = handle.read()

    if MARKER in original:
        say("  ALREADY APPLIED (md5 {0})".format(md5(path)))
        return 0

    # PHASE ONE: the pin, before anything is read for editing.
    digest = md5(path)
    if digest not in EXPECTED_MD5:
        later = [(m, owner) for m, owner in SUCCESSOR_MARKERS_READ_ONLY if m in original]
        say("  REFUSED: md5 {0} is in none of the positions this patcher".format(digest))
        if later:
            say("           knows, and the file already carries:")
            for marker, owner in later:
                say("             {0}  written by {1}".format(marker, owner))
            say("           This is an ORDERING mistake, not a stale patcher. Roll")
            say("           that package back, run this, then run it again. Do NOT")
            say("           regenerate this patcher.")
        else:
            say("           knows, and no later package's marker is on it:")
            for known, why in EXPECTED_MD5.items():
                say("             {0}  {1}".format(known, why))
            say("           This is DRIFT. Re-read the live bytes, re-cut the anchor,")
            say("           and add the new position BY NAME. Never add an md5 you")
            say("           cannot account for.")
        say("  Nothing was written.")
        return 3
    say("  md5 {0}  [{1}]".format(digest[:8], EXPECTED_MD5[digest]))

    count = original.count(ANCHOR)
    control = original.count("callQueueSeries")
    negative = original.count("zzqq_not_in_this_file")
    say("  anchor occurrences: {0}".format(count))
    say("  control `callQueueSeries`: {0}   invented string: {1}".format(control, negative))
    if control == 0:
        say("  The control found nothing, so the anchor count means nothing. Stop.")
        return 1
    if count == 0:
        say("  ANCHOR NOT FOUND. Treat this as a FAILURE, not a pass: the")
        say("  handler has moved on and the patch must be re-derived.")
        return 1
    if count > 1:
        say("  ANCHOR IS AMBIGUOUS. Refusing to guess.")
        return 1

    patched = original.replace(ANCHOR, INSERT, 1)

    good, error = node_check(patched)
    if not good:
        say("  REFUSED: the patched file does not parse. Nothing written.")
        say("    node --check said: {0}".format(error))
        return 1
    say("  parses clean (node --check)")

    if not args.apply:
        say("  CHECK ONLY: would change {0}. Pass --apply to write it.".format(path))
        return 0

    saved = backup(path)
    say("  backup: {0}".format(saved))
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(patched)
    say("  WRITTEN: {0} (md5 {1})".format(path, md5(path)))

    say("")
    say("This is HALF a fix on its own. Without patch_queue_scope_guard.py")
    say("nothing ever sets req.mcmQueueScope, so this behaves exactly as the")
    say("file did before - which is the gap. The two land together.")
    say("")
    say("A patched file on disk is NOT a patched file in the running process.")
    say("default-api must be restarted, which is a DEPLOY and needs the")
    say("owner's approval. Nothing was restarted.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
