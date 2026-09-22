#!/usr/bin/env python3
"""D6: deleting a menu or a department keeps the number's routing.

Patches ONE contiguous block in each of TWO live compiled controllers:

    dist/controllers/Tenant/TenantController.js            ivrDelete, :1348-1364
    dist/controllers/Tenant/TenantDepartmentController.js  remove,    :115-134

Both currently set did_numbers.forward_call_actions to NULL, company-wide, for
every number whose business-hours slot named the thing being deleted. That
column is the NUMBER's whole routing record. After the patch only the slots
that named the deleted thing are emptied, through helpers/removalRouting.js,
and the clean-up runs BEFORE the tenant-api delete rather than after it.

--check is the DEFAULT and writes NOTHING anywhere under the target tree: no
backup, no temp file, no probe, no __pycache__. --apply writes each backup in
the same step as the file it backs up. A second --apply is a no-op.

THE ORDER. `contact-center-authz/patch_tenant_queue_series_scope.py` goes on
TenantController.js at RC2 section 3 step 3, and this package is step 5c, so
the bytes handed to this hop are 94401c96, not the pristine 11feac22. The pin
is a SET of positions and the pristine bytes are refused with the remedy
printed. The two edits do not collide: queue-series is in callQueueSeries
around line 606, this one is in ivrDelete around line 1348, and the ivrDelete
block still matches by content exactly once after queue-series has run.

--rollback is TWO PHASE: every backup is verified first (name tag, owning
target, md5 in the ROLLBACK set, marker absent, node --check), and NOTHING is
written unless ALL of them verify. Then each file is restored and its md5 is
checked against the backup's own md5 again. The rollback set is a superset of
the apply set: 181 was patched from the pristine bytes before the order was
corrected, and that backup must still verify or the remedy cannot start.

--root prefixes every target path, so the whole script can be exercised on a
local byte-identical copy of the live tree without going near 181.
"""

import sys

sys.dont_write_bytecode = True  # --check must leave no .pyc anywhere

import argparse
import hashlib
import os
import shutil
import subprocess
import tempfile
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
MARKER = "MCM_D6_DELETE_KEEPS_ROUTING_V1"
TAG = "d6-delete-keeps-routing"
DIST = "/var/www/prod/default-api/dist"

# THE PIN, as a SET of POSITIONS, re-cut 22 September 2026.
#
# It used to be one hash per file: the pristine 21 September bytes. That was
# right until RC2 section 3 step 3 was corrected to name contact-center-authz's
# default-api half, which puts patch_tenant_queue_series_scope.py on
# TenantController.js at step 3 - BEFORE this package at step 5c. The ORDER
# therefore hands this hop 94401c96, and it no longer produces 11feac22 at all.
#
# Measured on host 215 by running queue-series against a replica of 181's
# 22 September bytes; the ivrDelete block still matches by content exactly once
# on the result, because queue-series edits callQueueSeries around line 606 and
# this edits ivrDelete around line 1348. No anchor was re-cut.
MENU_ACCEPTED_MD5S = {
    "94401c96656ef50d715616d13465ed97":
        "after cc-authz queue-series scope -- the position the ORDER hands this hop",
}
DEPT_ACCEPTED_MD5S = {
    "6e7c1a4bcca0d04609f722c5f2619c53":
        "live on 181; nothing in the order patches this file before this hop",
}

# ROLLBACK is a different question from APPLY. A backup is evidence of where the
# file WAS, not of where the order says it should have been, so these sets are
# supersets of the ones above. 181 was patched from the pristine bytes at
# 10:49 on 22 September, before the order was corrected, and its rollback has to
# verify THAT backup or the remedy cannot be started.
MENU_BACKUP_MD5S = dict(MENU_ACCEPTED_MD5S)
MENU_BACKUP_MD5S["11feac22cf68cb5936042a59c4bfab0f"] = (
    "the pristine live bytes. NOT an apply position any more -- see the ORDER "
    "note below -- but 181 carries a backup on this md5 and must be able to "
    "roll back to it"
)
DEPT_BACKUP_MD5S = dict(DEPT_ACCEPTED_MD5S)

# A file sitting on one of these is not drift, it is the ORDER run out of
# sequence, and the refusal has to say so or a deployer re-cuts a good pin.
OFF_ORDER = {
    "11feac22cf68cb5936042a59c4bfab0f": (
        "the PRISTINE TenantController.js. contact-center-authz's "
        "patch_tenant_queue_series_scope.py goes on this file at step 3, before "
        "this package at step 5c, and it has not been run. Run it first "
        "(11feac22 -> 94401c96), then run this. Do NOT re-cut this pin."
    ),
}

# The bytes this patch was written against: read from 104.194.8.181 on
# 21 September 2026 and re-read on 22 September. Anything else is refused
# with exit 3.
ITEMS = [
    {
        "name": "menu",
        "target": DIST + "/controllers/Tenant/TenantController.js",
        "pre_md5s": MENU_ACCEPTED_MD5S,
        "backup_md5s": MENU_BACKUP_MD5S,
        "before": "TenantController.ivrDelete-block.before.js",
        "after": "TenantController.ivrDelete-block.after.js",
        "before_md5": "88a1dcec1863c869d23815153a5d1c00",
    },
    {
        "name": "department",
        "target": DIST + "/controllers/Tenant/TenantDepartmentController.js",
        "pre_md5s": DEPT_ACCEPTED_MD5S,
        "backup_md5s": DEPT_BACKUP_MD5S,
        "before": "TenantDepartmentController.remove-block.before.js",
        "after": "TenantDepartmentController.remove-block.after.js",
        "before_md5": "83856f928306c0c61558e4026a429a0f",
    },
]

# Both patched blocks call the strip through helpers/removalRouting.js, which
# this script does not write. The live file exports the OLD name only; the
# blocks take either, so a name change cannot break a delete. Asserted anyway:
# a tree without the helper is not the tree this patch was written for.
DEPENDENCY = DIST + "/helpers/removalRouting.js"
DEPENDENCY_SYMBOLS = (
    "exports.stripTargetFromNumberRouting",
    "exports.stripExtensionFromNumberRouting",
)
# Proves the search shape works on the same file, so a zero above is a real
# absence and not a broken grep.
DEPENDENCY_CONTROL = "exports.parseJsonObject"


def md5(text):
    return hashlib.md5(text.encode("utf-8")).hexdigest()


def read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def block(name):
    return read(os.path.join(HERE, "expected", name)).rstrip("\n")


def at_root(root, path):
    if not root:
        return path
    return os.path.join(root, path.lstrip("/"))


def node_check(path):
    """node --check refuses a .js.bak-* on its extension, so probe a .js copy.

    The copy is made in a system temp directory, never beside the target: a
    --check run must leave nothing at all under the tree it is inspecting.
    """
    if path.endswith(".js"):
        probe, holder = path, None
    else:
        holder = tempfile.mkdtemp(prefix="d6-nodecheck-")
        probe = os.path.join(holder, "probe.js")
        shutil.copyfile(path, probe)
    try:
        result = subprocess.run(["node", "--check", probe], capture_output=True, text=True)
        return result.returncode == 0, (result.stderr or result.stdout).strip()
    finally:
        if holder:
            shutil.rmtree(holder, ignore_errors=True)


def check_dependency(root):
    path = at_root(root, DEPENDENCY)
    print(f"  dependency     {path}")
    if not os.path.isfile(path):
        print("                 MISSING -- no helpers/removalRouting.js in this tree")
        return False
    text = read(path)
    control = text.count(DEPENDENCY_CONTROL)
    found = {s: text.count(s) for s in DEPENDENCY_SYMBOLS}
    for symbol, count in found.items():
        print(f"                 {symbol}: {count}")
    print(f"                 control ({DEPENDENCY_CONTROL}): {control} -- must be > 0")
    if control == 0:
        print("                 INCONCLUSIVE: the control found nothing either, so the")
        print("                 counts above prove nothing. Not the expected file.")
        return False
    return any(count > 0 for count in found.values())


def load_blocks():
    """Refuse to run at all if the shipped blocks are not the ones pinned here."""
    loaded = []
    for item in ITEMS:
        # A rollback set that did not cover the apply set would mean this script
        # could patch a file it could never put back.
        missing = set(item["pre_md5s"]) - set(item["backup_md5s"])
        if missing:
            print(f"REFUSED: {item['name']} accepts {', '.join(sorted(missing))} at apply")
            print("         but could not verify a backup on it. Fix the two sets.")
            return None
        before, after = block(item["before"]), block(item["after"])
        if md5(before) != item["before_md5"]:
            print(f"REFUSED: expected/{item['before']} is not the block this script pins")
            print(f"         (md5 {md5(before)}, expected {item['before_md5']})")
            return None
        if MARKER not in after:
            print(f"REFUSED: expected/{item['after']} does not carry {MARKER},")
            print("         so --apply could not be told apart from an unpatched file.")
            return None
        loaded.append(dict(item, before_text=before, after_text=after))
    return loaded


def inspect(root, loaded):
    """Read-only survey of every target. Returns a per-item state dict."""
    states = []
    for item in loaded:
        target = at_root(root, item["target"])
        state = dict(item, path=target)
        if not os.path.exists(target):
            state["state"] = "missing"
            states.append(state)
            continue
        source = read(target)
        state["md5"] = md5(source)
        state["applied"] = MARKER in source
        state["occurrences"] = source.count(item["before_text"])
        state["source"] = source
        state["state"] = "applied" if state["applied"] else "unpatched"
        states.append(state)
    return states


def describe(state):
    print(f"[{TAG}] {state['name']}")
    print(f"  file           {state['path']}")
    if state["state"] == "missing":
        print("  MISSING")
        return
    print(f"  md5            {state['md5']}")
    for pinned, why in state["pre_md5s"].items():
        mark = "<-- this one" if pinned == state["md5"] else ""
        print(f"  accepts        {pinned}  {why} {mark}".rstrip())
    print(f"  lines          {state['source'].count(chr(10)) + 1}")
    print(f"  marker         {'present -- already applied' if state['applied'] else 'absent'}")
    print(f"  anchor block   {state['occurrences']} occurrence(s), md5 {state['before_md5']}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default="", help="prefix for every target path")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--rollback", action="store_true")
    parser.add_argument("--backup-stamp", default="", help="rollback this stamp, not the newest")
    parser.add_argument("--check", action="store_true", help="the default; writes nothing")
    args = parser.parse_args()

    loaded = load_blocks()
    if loaded is None:
        return 3

    if args.rollback:
        return rollback(args.root, loaded, args.backup_stamp)

    states = inspect(args.root, loaded)
    for state in states:
        describe(state)

    dependency_ok = check_dependency(args.root)

    missing = [s for s in states if s["state"] == "missing"]
    if missing:
        for state in missing:
            print(f"REFUSED: {state['path']} does not exist")
        return 3

    applied = [s for s in states if s["applied"]]
    if len(applied) == len(states):
        print(f"[{TAG}] ALREADY APPLIED in both files. Nothing to do.")
        worst = 0
        for state in states:
            ok, detail = node_check(state["path"])
            print(f"  node --check   {state['name']}: {'pass' if ok else 'FAIL: ' + detail}")
            if not ok:
                worst = 4
        if not dependency_ok:
            print("  WARNING: helpers/removalRouting.js does not export either strip name.")
            print("           The patched blocks would throw. Check what changed it.")
        return worst

    # A half-applied tree is a real state -- the previous run may have stopped
    # between the two files. Say so plainly and let --apply finish the job.
    if applied:
        print(f"[{TAG}] PART APPLIED: {', '.join(s['name'] for s in applied)} carries the")
        print("       marker and the other does not. --apply will finish the remaining file.")

    refused = False
    for state in states:
        if state["applied"]:
            continue
        if state["md5"] not in state["pre_md5s"]:
            print(f"REFUSED: {state['path']}")
            print(f"         md5 is {state['md5']}, which is in no accepted position:")
            for pinned, why in state["pre_md5s"].items():
                print(f"           {pinned}  {why}")
            if state["md5"] in OFF_ORDER:
                print("         This is an ORDERING mistake, not a stale patcher.")
                print(f"         {OFF_ORDER[state['md5']]}")
            else:
                print("         These are not the bytes this patch was written against.")
            refused = True
        if state["occurrences"] != 1:
            print(f"REFUSED: {state['path']}")
            print(f"         the anchor block was found {state['occurrences']} times, expected 1.")
            refused = True
    if refused:
        print("Nothing was written.")
        return 3

    if not dependency_ok:
        print(f"REFUSED: neither {' nor '.join(DEPENDENCY_SYMBOLS)} was found in")
        print(f"         {at_root(args.root, DEPENDENCY)}. The patched blocks call it.")
        print("         Nothing was written.")
        return 3

    if not args.apply:
        print(f"[{TAG}] --check only. NOTHING was written, anywhere.")
        for state in states:
            if state["applied"]:
                print(f"  {state['name']}: already applied, would be left alone")
                continue
            patched = state["source"].replace(state["before_text"], state["after_text"], 1)
            print(f"  {state['name']}: would become md5 {md5(patched)}")
        return 0

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    written = []
    for state in states:
        if state["applied"]:
            print(f"[{TAG}] {state['name']}: already applied, left alone.")
            continue
        patched = state["source"].replace(state["before_text"], state["after_text"], 1)
        backup = f"{state['path']}.bak-{TAG}-{stamp}"
        shutil.copy2(state["path"], backup)
        with open(state["path"], "w", encoding="utf-8") as handle:
            handle.write(patched)
        ok, detail = node_check(state["path"])
        print(f"[{TAG}] {state['name']}: applied.")
        print(f"  backup         {backup}")
        print(f"  backup md5     {md5(read(backup))}")
        print(f"  new md5        {md5(patched)}")
        print(f"  node --check   {'pass' if ok else 'FAIL: ' + detail}")
        if not ok:
            shutil.copy2(backup, state["path"])
            print("  node --check failed, so the backup was put back.")
            for done_state, done_backup in written:
                shutil.copy2(done_backup, done_state["path"])
                print(f"  {done_state['name']} was put back from {done_backup} too.")
            return 4
        written.append((state, backup))

    print(f"[{TAG}] both files done. Backup stamp: {stamp}")
    print("  The process is NOT restarted. A patch on disk is not a patch in the")
    print("  running process: restart, then compare mtime to process start time.")
    return 0


def newest_backup(target, stamp):
    directory = os.path.dirname(target) or "."
    head = os.path.basename(target) + f".bak-{TAG}-"
    if not os.path.isdir(directory):
        return None
    candidates = sorted(n for n in os.listdir(directory) if n.startswith(head))
    if stamp:
        candidates = [n for n in candidates if n == head + stamp]
    return os.path.join(directory, candidates[-1]) if candidates else None


def rollback(root, loaded, stamp):
    """Phase 1 verifies every backup. Nothing is written unless all of them pass."""
    plan, failed = [], False
    for item in loaded:
        target = at_root(root, item["target"])
        backup = newest_backup(target, stamp)
        print(f"[{TAG}] {item['name']}")
        print(f"  target         {target}")
        if backup is None:
            print(f"  REFUSED: no {os.path.basename(target)}.bak-{TAG}-* backup found")
            failed = True
            continue
        print(f"  backup         {backup}")
        if f".bak-{TAG}-" not in os.path.basename(backup):
            print(f"  REFUSED: that name carries no .bak-{TAG}- tag")
            failed = True
            continue
        owner = backup.split(f".bak-{TAG}-")[0]
        if os.path.abspath(owner) != os.path.abspath(target):
            print(f"  REFUSED: that backup belongs to {owner}, not {target}")
            failed = True
            continue
        saved = read(backup)
        saved_md5 = md5(saved)
        print(f"  backup md5     {saved_md5}")
        if saved_md5 not in item["backup_md5s"]:
            print("  REFUSED: that is not a pre-patch file this script pins. It accepts:")
            for pinned, why in item["backup_md5s"].items():
                print(f"           {pinned}  {why}")
            failed = True
            continue
        print(f"  backup is      {item['backup_md5s'][saved_md5]}")
        if MARKER in saved:
            print(f"  REFUSED: the backup already contains {MARKER}")
            failed = True
            continue
        ok, detail = node_check(backup)
        print(f"  node --check   {'pass' if ok else 'FAIL: ' + detail}")
        if not ok:
            failed = True
            continue
        plan.append((item, target, backup))

    if failed or len(plan) != len(loaded):
        print(f"[{TAG}] ROLLBACK REFUSED. Not every backup verified, so NOTHING was")
        print("       written. The tree is exactly as it was.")
        return 3

    print(f"[{TAG}] all {len(plan)} backups verified. Restoring.")
    for item, target, backup in plan:
        want = md5(read(backup))
        shutil.copy2(backup, target)
        restored = md5(read(target))
        good = restored == want
        print(f"  {item['name']}: restored md5 {restored} {'OK' if good else 'MISMATCH'}")
        if not good:
            print("  The restore did not produce the pinned md5. Stop and look.")
            return 4
    print("  The process is NOT restarted.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
