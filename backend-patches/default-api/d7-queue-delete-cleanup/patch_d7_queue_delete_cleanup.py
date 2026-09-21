#!/usr/bin/env python3
"""D7: deleting a contact centre empties the routing slots that named it.

Two kinds of change, both on the live compiled tree:

  PATCHED   dist/controllers/CallQueue/CallQueueControllerNew.js
            removeCallQueue, :112-115 -- the clean-up is called BEFORE the
            campaign-api delete.

  INSTALLED dist/helpers/routingSlots.js          (new file)
            dist/helpers/queueRemoval.js          (new file)
            dist/services/QueueReferenceCleanup.js (new file)

Nothing that already runs is rewritten. In particular
dist/helpers/removalRouting.js is NOT touched, although the source twin of it
gained two things in the same branch. That is deliberate: the person delete
and the menu delete both run that file, and a queue fix has no business
changing them. Two consequences, said plainly:

  - on the live dist a NUMBER's C13 routing_options is not emptied by this
    patch. C13 is not deployed and 0 of 193 live queues carry the field.
  - on the live dist a NUMBER slot whose value uses the "<id>~<skill>" form
    is not matched. All 4 live queue-naming number rows use the plain form;
    the "~" form appears only on menu keys, which queueRemoval.js handles
    with its own copy of the split.

--check is the DEFAULT and writes NOTHING anywhere under the target tree: no
backup, no temp file, no probe, no __pycache__. --apply writes the backup in
the same step as the file. A second --apply is a no-op.

--rollback is TWO PHASE: the controller's backup is verified (name tag,
owning target, md5 equals the pinned pre-patch md5, marker absent,
node --check) AND every installed file is verified to still be byte-identical
to what --apply wrote, and NOTHING is undone unless ALL of them verify. Then
the controller is restored, its md5 re-checked, and the installed files are
removed -- only the ones this script wrote, and only if they are unchanged.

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
MARKER = "MCM_D7_QUEUE_DELETE_CLEANUP_V1"
TAG = "d7-queue-delete-cleanup"
DIST = "/var/www/prod/default-api/dist"

# The bytes this patch was written against: read from 104.194.8.181 on
# 21 September 2026. Anything else is refused with exit 3.
TARGET = DIST + "/controllers/CallQueue/CallQueueControllerNew.js"
TARGET_PRE_MD5 = "b167051111bf02d3da9a78328516b755"
BEFORE_NAME = "CallQueueControllerNew.removeCallQueue-block.before.js"
AFTER_NAME = "CallQueueControllerNew.removeCallQueue-block.after.js"
BEFORE_MD5 = "b1035fedd5a232035c3bf6e17be21123"

# New files. Each md5 is what build-dist-files.cjs emits from the source twin;
# run it with --check and the three must match, or the .js here is not the
# compiled form of the .ts here.
INSTALL = [
    {"path": DIST + "/helpers/routingSlots.js",
     "source": "dist/helpers/routingSlots.js",
     "md5": "909993067458a612d3e91bc8e6718aaa"},
    {"path": DIST + "/helpers/queueRemoval.js",
     "source": "dist/helpers/queueRemoval.js",
     "md5": "f1bfd4833bc5d8ae93f91e7e830b9e25"},
    {"path": DIST + "/services/QueueReferenceCleanup.js",
     "source": "dist/services/QueueReferenceCleanup.js",
     "md5": "340af7b191ebc4bda50ec9e5019992e8"},
]

# The installed service calls the number strip through this file, which this
# patch does NOT write. The live file exports the old name only and the
# service takes either, so a rename cannot break a delete -- but a tree
# without it is not the tree this patch was written for.
DEPENDENCY = DIST + "/helpers/removalRouting.js"
DEPENDENCY_SYMBOLS = (
    "exports.stripTargetFromNumberRouting",
    "exports.stripExtensionFromNumberRouting",
)
# Proves the search shape works on the same file, so a zero is a real absence.
DEPENDENCY_CONTROL = "exports.parseJsonObject"
# The Mongo model the service requires. Same rule.
MODEL = DIST + "/models/QueueModel.js"


def md5(text):
    return hashlib.md5(text.encode("utf-8")).hexdigest()


def read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def at_root(root, path):
    return path if not root else os.path.join(root, path.lstrip("/"))


def node_check(path):
    """The probe copy goes to a system temp dir, never beside the target."""
    if path.endswith(".js"):
        probe, holder = path, None
    else:
        holder = tempfile.mkdtemp(prefix="d7-nodecheck-")
        probe = os.path.join(holder, "probe.js")
        shutil.copyfile(path, probe)
    try:
        result = subprocess.run(["node", "--check", probe], capture_output=True, text=True)
        return result.returncode == 0, (result.stderr or result.stdout).strip()
    finally:
        if holder:
            shutil.rmtree(holder, ignore_errors=True)


def load_blocks():
    before = read(os.path.join(HERE, "expected", BEFORE_NAME)).rstrip("\n")
    after = read(os.path.join(HERE, "expected", AFTER_NAME)).rstrip("\n")
    if md5(before) != BEFORE_MD5:
        print(f"REFUSED: expected/{BEFORE_NAME} is not the block this script pins")
        print(f"         (md5 {md5(before)}, expected {BEFORE_MD5})")
        return None
    if MARKER not in after:
        print(f"REFUSED: expected/{AFTER_NAME} does not carry {MARKER}, so --apply")
        print("         could not be told apart from an unpatched file.")
        return None
    for item in INSTALL:
        path = os.path.join(HERE, item["source"])
        if not os.path.isfile(path):
            print(f"REFUSED: {item['source']} is missing from this package")
            return None
        found = md5(read(path))
        if found != item["md5"]:
            print(f"REFUSED: {item['source']} md5 is {found}, not the pinned {item['md5']}.")
            print("         Re-run build-dist-files.cjs --check; the .js is not the")
            print("         compiled form of the .ts shipped beside it.")
            return None
        ok, detail = node_check(path)
        if not ok:
            print(f"REFUSED: node --check fails on {item['source']}: {detail}")
            return None
    return before, after


def check_reference(root, path, symbols, control):
    full = at_root(root, path)
    print(f"  requires       {full}")
    if not os.path.isfile(full):
        print("                 MISSING")
        return False
    if not symbols:
        print("                 present")
        return True
    text = read(full)
    found = {s: text.count(s) for s in symbols}
    for symbol, count in found.items():
        print(f"                 {symbol}: {count}")
    seen = text.count(control)
    print(f"                 control ({control}): {seen} -- must be > 0")
    if seen == 0:
        print("                 INCONCLUSIVE: the control found nothing either.")
        return False
    return any(count > 0 for count in found.values())


def installed_state(root):
    """For each new file: missing / ours (md5 matches) / foreign."""
    states = []
    for item in INSTALL:
        full = at_root(root, item["path"])
        if not os.path.exists(full):
            states.append(dict(item, full=full, state="missing"))
            continue
        found = md5(read(full))
        states.append(dict(item, full=full, found=found,
                           state="ours" if found == item["md5"] else "foreign"))
    return states


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default="")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--rollback", action="store_true")
    parser.add_argument("--backup-stamp", default="")
    parser.add_argument("--check", action="store_true", help="the default; writes nothing")
    args = parser.parse_args()

    blocks = load_blocks()
    if blocks is None:
        return 3
    before, after = blocks

    if args.rollback:
        return rollback(args.root, args.backup_stamp)

    target = at_root(args.root, TARGET)
    print(f"[{TAG}] controller")
    print(f"  file           {target}")
    if not os.path.exists(target):
        print("REFUSED: it does not exist")
        return 3
    source = read(target)
    applied = MARKER in source
    occurrences = source.count(before)
    print(f"  md5            {md5(source)}  (pinned pre-patch {TARGET_PRE_MD5})")
    print(f"  marker         {'present -- already applied' if applied else 'absent'}")
    print(f"  anchor block   {occurrences} occurrence(s), md5 {BEFORE_MD5}")

    states = installed_state(args.root)
    print(f"[{TAG}] files this patch installs")
    for state in states:
        extra = "" if state["state"] != "foreign" else f" (md5 {state['found']}, expected {state['md5']})"
        print(f"  {state['state']:<8} {state['full']}{extra}")

    dependency_ok = check_reference(args.root, DEPENDENCY, DEPENDENCY_SYMBOLS, DEPENDENCY_CONTROL)
    model_ok = check_reference(args.root, MODEL, (), "")

    foreign = [s for s in states if s["state"] == "foreign"]
    if foreign:
        print("REFUSED: a file this patch installs already exists with different bytes.")
        print("         Somebody else wrote it. Nothing was written.")
        return 3

    if applied and all(s["state"] == "ours" for s in states):
        print(f"[{TAG}] ALREADY APPLIED. Nothing to do.")
        ok, detail = node_check(target)
        print(f"  node --check   {'pass' if ok else 'FAIL: ' + detail}")
        if not dependency_ok or not model_ok:
            print("  WARNING: something the installed service requires is not where it")
            print("           looks for it. Check what changed the tree.")
        return 0 if ok else 4

    if not applied:
        if md5(source) != TARGET_PRE_MD5:
            print(f"REFUSED: {target}")
            print(f"         md5 is {md5(source)}, not the pinned {TARGET_PRE_MD5}.")
            print("         These are not the bytes this patch was written against.")
            return 3
        if occurrences != 1:
            print(f"REFUSED: the anchor block was found {occurrences} times, expected 1.")
            return 3

    if not dependency_ok:
        print(f"REFUSED: neither {' nor '.join(DEPENDENCY_SYMBOLS)} was found in")
        print(f"         {at_root(args.root, DEPENDENCY)}. The installed service calls it.")
        return 3
    if not model_ok:
        print(f"REFUSED: {at_root(args.root, MODEL)} is missing. The installed service")
        print("         requires it to sweep the other contact centres.")
        return 3

    if not args.apply:
        print(f"[{TAG}] --check only. NOTHING was written, anywhere.")
        if not applied:
            print(f"  controller would become md5 {md5(source.replace(before, after, 1))}")
        for state in states:
            if state["state"] == "missing":
                print(f"  would install  {state['full']}  md5 {state['md5']}")
        return 0

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    backup = None
    # The new files go in FIRST: the patched controller requires them, so a
    # process reloaded between the two steps must not find a require that
    # cannot resolve.
    for state in states:
        if state["state"] == "ours":
            print(f"  already there  {state['full']}")
            continue
        os.makedirs(os.path.dirname(state["full"]), exist_ok=True)
        shutil.copyfile(os.path.join(HERE, state["source"]), state["full"])
        print(f"  installed      {state['full']}  md5 {md5(read(state['full']))}")

    if not applied:
        patched = source.replace(before, after, 1)
        backup = f"{target}.bak-{TAG}-{stamp}"
        shutil.copy2(target, backup)
        with open(target, "w", encoding="utf-8") as handle:
            handle.write(patched)
        ok, detail = node_check(target)
        print(f"[{TAG}] controller patched.")
        print(f"  backup         {backup}")
        print(f"  backup md5     {md5(read(backup))}")
        print(f"  new md5        {md5(patched)}")
        print(f"  node --check   {'pass' if ok else 'FAIL: ' + detail}")
        if not ok:
            shutil.copy2(backup, target)
            print("  node --check failed, so the backup was put back.")
            return 4
    else:
        print(f"[{TAG}] controller already carried the marker; only the files were installed.")

    print(f"[{TAG}] done. Backup stamp: {stamp}")
    print("  The process is NOT restarted. A patch on disk is not a patch in the")
    print("  running process: restart, then compare mtime to process start time.")
    return 0


def newest_backup(target, stamp):
    directory = os.path.dirname(target) or "."
    head = os.path.basename(target) + f".bak-{TAG}-"
    if not os.path.isdir(directory):
        return None
    names = sorted(n for n in os.listdir(directory) if n.startswith(head))
    if stamp:
        names = [n for n in names if n == head + stamp]
    return os.path.join(directory, names[-1]) if names else None


def rollback(root, stamp):
    """Phase 1 verifies everything. Nothing is undone unless all of it passes."""
    target = at_root(root, TARGET)
    failed = False

    print(f"[{TAG}] controller")
    print(f"  target         {target}")
    backup = newest_backup(target, stamp)
    if backup is None:
        print(f"  REFUSED: no {os.path.basename(target)}.bak-{TAG}-* backup found")
        failed = True
    else:
        print(f"  backup         {backup}")
        owner = backup.split(f".bak-{TAG}-")[0]
        if os.path.abspath(owner) != os.path.abspath(target):
            print(f"  REFUSED: that backup belongs to {owner}")
            failed = True
        else:
            saved = read(backup)
            print(f"  backup md5     {md5(saved)}  (pinned pre-patch {TARGET_PRE_MD5})")
            if md5(saved) != TARGET_PRE_MD5:
                print("  REFUSED: that is not the pre-patch file this script pins")
                failed = True
            elif MARKER in saved:
                print(f"  REFUSED: the backup already contains {MARKER}")
                failed = True
            else:
                ok, detail = node_check(backup)
                print(f"  node --check   {'pass' if ok else 'FAIL: ' + detail}")
                if not ok:
                    failed = True

    print(f"[{TAG}] files this patch installed")
    states = installed_state(root)
    for state in states:
        print(f"  {state['state']:<8} {state['full']}")
        if state["state"] == "foreign":
            print("  REFUSED: those are not the bytes this script wrote. Something else")
            print("           owns that file now and removing it would be destructive.")
            failed = True

    if failed:
        print(f"[{TAG}] ROLLBACK REFUSED. NOTHING was written or removed. The tree is")
        print("       exactly as it was.")
        return 3

    # The controller goes back FIRST, so nothing requires a file that is about
    # to disappear.
    shutil.copy2(backup, target)
    restored = md5(read(target))
    print(f"[{TAG}] rolled back.")
    print(f"  restored md5   {restored} {'OK' if restored == TARGET_PRE_MD5 else 'MISMATCH'}")
    if restored != TARGET_PRE_MD5:
        print("  The restore did not produce the pinned md5. Stop and look; the")
        print("  installed files were LEFT IN PLACE, so nothing is half-removed.")
        return 4
    for state in states:
        if state["state"] != "ours":
            continue
        os.remove(state["full"])
        print(f"  removed        {state['full']}")
    print("  The process is NOT restarted.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
