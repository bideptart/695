#!/usr/bin/env python3
"""CC-18: stop queueWrapupSummary claiming agent names are dropped once they are not.

CC-3's `queueWrapupSummary` pushes this onto EVERY reply, unconditionally:

    "Agents are identified by extension only. The saved disposition is cast
     through a schema that declares fullName and user_uuid while the browser
     sends name and uuid, so the agent's name and id are dropped on write."

CC-13 (deployed to 181 on 20 Sep 2026, 03:59:57 UTC) fixed the writer, so that
sentence is false for every row saved after that moment. It is false in the SAFE
direction -- it under-claims what the data holds -- which is why this is a
correction and not an incident.

This patch does NOT date-stamp the sentence. It MEASURES it:

  * the existing $group gains a `named` accumulator counting rows whose
    disposition carries a non-empty fullName;
  * those are summed into `namedRows` alongside `rowsCounted` and `timedRows`;
  * the caveat is emitted only when `rowsCounted > 0 && namedRows < rowsCounted`,
    and says HOW MANY rows are unnamed rather than asserting all of them are;
  * `totals.named_rows` is exposed so a reader can check the claim.

Why measured and not dated. A hardcoded deploy date has to be typed in by hand,
has to wait for CC-13, and has to be edited if the date moves. It also has to be
RIGHT: CC-13 deployed unannounced while this very patch was being written, so a
date-stamped sentence would already have been written against a date that had
passed. A count needs none of that and corrects itself.

It is also order-independent: run against a bundle where CC-13 is absent, no row
carries a name, `namedRows` is 0, and the caveat fires on every reply exactly as
it does today. So this can be deployed before, after, or instead of CC-13 without
changing behaviour until there is something to change it for.

Anchored on the RUNNING bundle on 104.194.8.181 ("181"), not on a source tree --
the campaign-api checkout on 215 is behind production (board P0-16). The module
lives inside a webpack `eval("...")` string, so every anchor below is written in
readable JavaScript and JSON-escaped at match time, exactly as CC-3's own patcher
does for the routes it inserts.

--check is the DEFAULT and writes nothing. Writing requires --apply.
(Board P0-21: two scripts in this repository had opposite defaults and a live
call-path deploy happened when a dry run was intended.)

    python3 patch_disposition_caveat_scope.py                 # check the live path
    python3 patch_disposition_caveat_scope.py /path/index.js  # check that bundle
    python3 patch_disposition_caveat_scope.py --apply /var/www/prod/campaign-api/dist/src/index.js
"""
import hashlib
import io
import json
import os
import subprocess
import sys
import tempfile
import time

DEFAULT_TARGET = "/var/www/prod/campaign-api/dist/src/index.js"

MARK = "mcm:disposition-caveat-scope:v1"

# The bundle this was written against: 181, 20 Sep 2026, with CC-3 and CC-13 both
# live. A different md5 is reported, not refused -- another builder's patch may
# have landed first. The anchors decide whether it is safe, not the md5.
KNOWN_MD5 = "2d160752c889ca949276b69f3b1078c9"

# Markers that must already be present. CC-3 owns the code being edited; without
# it there is no caveat to scope and this patch has no business running.
REQUIRED_MARKERS = [
    ("mcm:disposition-reads:v1", "CC-3 disposition reads"),
]

# A marker this patch must leave completely alone. Its count is asserted
# unchanged across the rewrite so a bug here cannot quietly disturb CC-13.
UNTOUCHED_MARKERS = ["mcm:disposition-agent-name:v1"]

# A string that must NOT be in the bundle, so a zero from these searches means
# something.
CONTROL_ABSENT = "zzz-not-a-real-caveat-marker-xyz"

# A string that MUST be in the bundle, so a hit means the search reaches the
# module at all.
CONTROL_PRESENT = "queueWrapupSummary"


def esc(text):
    """The form a literal takes inside the bundle's eval("...") string."""
    return json.dumps(text)[1:-1]


# --- the five edits, in readable JavaScript ----------------------------------
# Each `find` is asserted to occur EXACTLY ONCE in escaped form before anything
# is written.

EDITS = [
    (
        "namedRows counter",
        "    let timedRows = 0;\n",
        "    let timedRows = 0;\n"
        "    /* " + MARK + " - counted, not assumed: how many of these rows carry an agent name. */\n"
        "    let namedRows = 0;\n",
    ),
    (
        "$group named accumulator",
        '          last_at: { $max: "$createdAt" },\n',
        '          last_at: { $max: "$createdAt" },\n'
        "          /* A row is 'named' only if fullName is a string with something in it.\n"
        "             $type guards the case where an old row has no such field at all. */\n"
        "          named: {\n"
        "            $sum: {\n"
        "              $cond: [\n"
        "                {\n"
        "                  $and: [\n"
        '                    { $eq: [{ $type: "$disposition.fullName" }, "string"] },\n'
        '                    { $ne: [{ $trim: { input: "$disposition.fullName" } }, ""] },\n'
        "                  ],\n"
        "                },\n"
        "                1, 0,\n"
        "              ],\n"
        "            },\n"
        "          },\n",
    ),
    (
        "namedRows accumulation",
        "      timedRows += Number(g.timed || 0);\n",
        "      timedRows += Number(g.timed || 0);\n"
        "      namedRows += Number(g.named || 0);\n",
    ),
    (
        "the caveat itself",
        '    caveats.push("Agents are identified by extension only. The saved disposition is cast '
        "through a schema that declares fullName and user_uuid while the browser sends name and uuid, "
        'so the agent\'s name and id are dropped on write.");\n',
        "    /* Say it only when the rows actually counted show it, and say how many.\n"
        "       Before CC-13 every row was unnamed and this fires on every reply, exactly as\n"
        "       it did when the sentence was hardcoded. After CC-13 it goes quiet by itself\n"
        "       as named rows replace unnamed ones. No deploy date appears anywhere. */\n"
        "    if (rowsCounted > 0 && namedRows < rowsCounted) {\n"
        '      caveats.push((rowsCounted - namedRows) + " of " + rowsCounted + " counted rows carry '
        "no agent name, so those rows are identified by extension only. Their disposition was cast "
        "through a schema declaring fullName and user_uuid while the client sent name and uuid, so "
        'the name and id were dropped on write.");\n'
        "    }\n",
    ),
    (
        "totals.named_rows",
        "      totals: { rows: rowsCounted, queues: out.length, timed_rows: timedRows },\n",
        "      totals: { rows: rowsCounted, queues: out.length, timed_rows: timedRows, named_rows: namedRows },\n",
    ),
]


def node_check(source_text):
    """node --check the patched bytes before anything reaches the live path."""
    fd, path = tempfile.mkstemp(suffix=".js")
    try:
        with io.open(fd, "w", encoding="utf-8") as fh:
            fh.write(source_text)
        proc = subprocess.run(["node", "--check", path], capture_output=True, text=True)
        return proc.returncode == 0, (proc.stderr or proc.stdout).strip()
    finally:
        os.unlink(path)


def main(argv):
    apply_it = "--apply" in argv
    args = [a for a in argv if not a.startswith("--")]
    target = args[0] if args else DEFAULT_TARGET

    if not os.path.exists(target):
        print("TARGET MISSING: %s" % target)
        return 2

    original = io.open(target, encoding="utf-8").read()
    before_md5 = hashlib.md5(original.encode("utf-8")).hexdigest()
    print("target      : %s" % target)
    print("md5 before  : %s%s" % (
        before_md5,
        "" if before_md5 == KNOWN_MD5 else "  (not the bundle this was written against - anchors decide)",
    ))

    # --- idempotence: the marker is checked before anything else ---
    if MARK in original:
        print("ALREADY APPLIED (marker %r present); md5 unchanged: %s" % (MARK, before_md5))
        return 0

    problems = []

    # --- controls, so the anchor counts below mean something ---
    n_absent = original.count(CONTROL_ABSENT)
    n_present = original.count(CONTROL_PRESENT)
    print("control     : an invented string occurs %d times (must be 0)" % n_absent)
    print("control     : %r occurs %d times (must be >= 1)" % (CONTROL_PRESENT, n_present))
    if n_absent:
        problems.append("the absent-control string is present, so a zero proves nothing")
    if not n_present:
        problems.append("%r not found - the search is not reaching the module" % CONTROL_PRESENT)

    # --- preconditions: CC-3 must be in this bundle ---
    for marker, label in REQUIRED_MARKERS:
        count = original.count(marker)
        print("requires    : %s (%r) occurs %d time(s)" % (label, marker, count))
        if count < 1:
            problems.append("%s is not in this bundle - there is no caveat to scope" % label)

    # --- anchors, each exactly once, in the escaped form the bundle uses ---
    for label, find, _ in EDITS:
        count = original.count(esc(find))
        print("anchor      : %-26s occurs %d time(s) (must be 1)" % (label, count))
        if count != 1:
            problems.append("anchor %r: expected exactly 1 occurrence, found %d" % (label, count))

    if problems:
        print("REFUSED - nothing written:")
        for p in problems:
            print("  - %s" % p)
        return 2

    # --- build the patched text ---
    patched = original
    for label, find, replace in EDITS:
        patched = patched.replace(esc(find), esc(replace), 1)

    # --- the rewrite must not have disturbed another builder's patch ---
    for marker in UNTOUCHED_MARKERS:
        if original.count(marker) != patched.count(marker):
            print("REFUSED - nothing written: %r count changed %d -> %d"
                  % (marker, original.count(marker), patched.count(marker)))
            return 2
    print("untouched   : %s unchanged" % ", ".join(
        "%s=%d" % (m, patched.count(m)) for m in UNTOUCHED_MARKERS))

    if patched == original:
        print("REFUSED - nothing written: the rewrite changed nothing")
        return 2

    if patched.count(MARK) != 1:
        print("REFUSED - nothing written: the marker must appear exactly once, found %d"
              % patched.count(MARK))
        return 2

    after_md5 = hashlib.md5(patched.encode("utf-8")).hexdigest()

    okay, err = node_check(patched)
    print("node --check: %s" % ("PASS" if okay else "FAIL - " + err))
    if not okay:
        print("REFUSED - nothing written: the patched bundle does not parse")
        return 2

    if not apply_it:
        print("md5 after   : %s (predicted)" % after_md5)
        print("CHECK ONLY - nothing written. Re-run with --apply to write.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-dispositioncaveatscope-%s" % (target, stamp)
    # Backup and rewrite in the same operation: no window where only one exists.
    io.open(backup, "w", encoding="utf-8").write(original)
    io.open(target, "w", encoding="utf-8").write(patched)
    written_md5 = hashlib.md5(io.open(target, encoding="utf-8").read().encode("utf-8")).hexdigest()
    print("APPLIED")
    print("backup      : %s" % backup)
    print("md5 after   : %s%s" % (
        written_md5, "" if written_md5 == after_md5 else "  MISMATCH against prediction"))
    return 0 if written_md5 == after_md5 else 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
