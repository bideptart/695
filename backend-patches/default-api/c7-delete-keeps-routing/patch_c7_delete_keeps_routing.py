#!/usr/bin/env python3
"""C7: removing a person clears ownership and keeps the number's routing.

Patches ONE contiguous block of the live compiled controller:
    /var/www/prod/default-api/dist/controllers/UserController.js
from the literal `yield DIDNumber_1.default.update({` at :817 through the `}`
at :898 that closes the routingCleared log, immediately before
`yield CommonHelper_1.default.cleanupDeletedUserReferences`.

Lines 1-816 and 899-3162 are untouched. It does NOT touch the profile /
greetings update further down, which is lane P's anchor; the anchor count for
that block is printed on every run so a reviewer can see it unchanged.

--check is the default and writes nothing. --apply writes its backup in the
same step. A second --apply is a no-op. --rollback verifies the backup's md5
against the one this script recorded and refuses a file it did not write.
"""

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
TARGET = "/var/www/prod/default-api/dist/controllers/UserController.js"
MARKER = "MCM_C7_DELETE_KEEPS_ROUTING_V1"
TAG = "c7-delete-keeps-routing"

# The bytes this patch was written against: UserController.js on 104.194.8.181,
# read 21 September 2026.
EXPECTED_PRE_MD5 = "b346ec0601c72e79bf94fdd17a98aa4d"
EXPECTED_BLOCK_MD5 = "1e47c2ffbca2d5477babe632deb843d3"

# RC2 phase 3. A whole-file mismatch used to print a NOTE and patch anyway,
# which meant "the region I own is unchanged" was the only thing anybody had
# checked. It is a REFUSAL now, exit 3, against a SET with one entry per
# POSITION IN THE CHAIN. UserController.js is the busiest file in the
# programme - six packages want it - so the set is how the order is recorded.
#
# RE-CUT 22 Sep 2026, deploy day. The two entries that named c6b/user-controller
# as a PREDECESSOR are gone, and this is the whole fix for the Step 5b stop.
# They said c6b/user runs before this patcher; c6b/user's own set said the
# reverse, and no single ordering could satisfy both. The proven order is
# C7 -> c6b/user -> c6b/routing (RC2 section 3: this at Step 5b, both c6b rungs
# at Step 7), so this patcher's positions are the two BELOW C7 in that ladder.
# Nothing was re-cut to make it fit: the anchor block is untouched and still
# matches exactly once at both positions. See docs/DEPLOY-CHAINS-RC2-2026-09-21.md.
ACCEPTED_PRE_MD5S = {
    "b346ec0601c72e79bf94fdd17a98aa4d":
        "181 on 21 Sep 2026, nothing from this programme applied"
        " - the original live read, and what this package's own tests drive",
    "fbf01b0c2eedcf0c9ad5831efec05d1d":
        "after D-1 settings-privilege and account-people-truth"
        " - RC2 section 3 Step 5b, and what is on 181 right now",
}


def accepted_pre(argv):
    """`--accept-md5 <hex>` ADDS one hash for a single run. It never replaces
    the set, and there is no blanket override."""
    out = dict(ACCEPTED_PRE_MD5S)
    for index, arg in enumerate(argv):
        if arg == "--accept-md5" and index + 1 < len(argv):
            out[argv[index + 1].strip().lower()] = "named on the command line for this run"
        elif arg.startswith("--accept-md5="):
            out[arg.split("=", 1)[1].strip().lower()] = "named on the command line for this run"
    return out

# Lane P's anchor, counted before and after so a reviewer can see it unchanged.
LANE_P_ANCHOR = "cleanupDeletedUserReferences"

# The patched block derives a number's owner through a symbol that lives in a
# DIFFERENT file. Every other precondition in this script is asserted; this one
# used to be assumed, and the risk is concrete: a backup without it is sitting
# in the same directory on 181 (DIDNumber.js.bak-numberowner-20260914-*).
# The patched code carries its own fallback so a missing symbol can never stop
# a removal, but a tree that does not have it is not the tree this patch was
# written for and --apply refuses it.
DEPENDENCY_RELATIVE = os.path.join("..", "models", "DIDNumber.js")
DEPENDENCY_SYMBOL = "exports.__mcmOwnerFromRouting"
# Proves the search shape works on the same file, so a zero above is a real
# absence and not a broken grep.
DEPENDENCY_CONTROL = "exports.default = DIDNumber"


def dependency_path_for(target):
    """dist/controllers/UserController.js -> dist/models/DIDNumber.js"""
    return os.path.normpath(os.path.join(os.path.dirname(target), DEPENDENCY_RELATIVE))


def md5(text):
    return hashlib.md5(text.encode("utf-8")).hexdigest()


def read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def load_block(name):
    return read(os.path.join(HERE, "expected", name)).rstrip("\n")


def node_check(path):
    """node --check refuses a .js.bak-* on its extension, so check a .js copy."""
    probe = path
    temporary = False
    if not path.endswith(".js"):
        probe = path + ".nodecheck.js"
        shutil.copyfile(path, probe)
        temporary = True
    try:
        result = subprocess.run(
            ["node", "--check", probe], capture_output=True, text=True
        )
        return result.returncode == 0, (result.stderr or result.stdout).strip()
    finally:
        if temporary and os.path.exists(probe):
            os.remove(probe)


def check_dependency(target):
    """Is the owner derivation where the patched block expects it?"""
    path = dependency_path_for(target)
    print(f"  dependency     {path}")
    if not os.path.isfile(path):
        print(f"                 MISSING -- no {DEPENDENCY_RELATIVE} beside the controller")
        return False
    text = read(path)
    found = text.count(DEPENDENCY_SYMBOL)
    control = text.count(DEPENDENCY_CONTROL)
    print(f"                 {DEPENDENCY_SYMBOL}: {found} occurrence(s)")
    print(f"                 control ({DEPENDENCY_CONTROL}): {control} -- must be > 0")
    if control == 0:
        print("                 INCONCLUSIVE: the control found nothing either, so")
        print("                 the count above proves nothing. Not the expected file.")
        return False
    return found == 1


def describe(path, source):
    print(f"  file           {path}")
    print(f"  md5            {md5(source)}")
    print(f"  lines          {source.count(chr(10)) + 1}")
    print(f"  {LANE_P_ANCHOR} occurrences: {source.count(LANE_P_ANCHOR)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", default=TARGET)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--rollback", metavar="BACKUP")
    parser.add_argument("--check", action="store_true")
    # Declared so argparse does not reject the flag the refusal below advertises.
    parser.add_argument("--accept-md5", metavar="HEX", action="append", default=[])
    args = parser.parse_args()

    if args.rollback:
        return rollback(args.target, args.rollback)

    before = load_block("UserController.delete-block.before.js")
    after = load_block("UserController.delete-block.after.js")

    if md5(before) != EXPECTED_BLOCK_MD5:
        print(f"REFUSED: expected/…before.js is not the block this script was written for")
        return 3

    if not os.path.exists(args.target):
        print(f"REFUSED: {args.target} does not exist")
        return 3

    source = read(args.target)
    print(f"[{TAG}] target, as found:")
    describe(args.target, source)

    dependency_ok = check_dependency(args.target)

    if MARKER in source:
        print(f"[{TAG}] ALREADY APPLIED ({MARKER} present). Nothing to do.")
        ok, detail = node_check(args.target)
        print(f"  node --check   {'pass' if ok else 'FAIL: ' + detail}")
        if not dependency_ok:
            print("  WARNING: the owner derivation is not where the patched block looks")
            print("           for it. The block falls back to its own copy, so removals")
            print("           still work -- but models/DIDNumber.js is not the file this")
            print("           patch was applied against. Check what changed it.")
        return 0 if ok else 4

    occurrences = source.count(before)
    print(f"  anchor block   {occurrences} occurrence(s), md5 {md5(before)}")
    if occurrences != 1:
        print(f"REFUSED: the anchor block was found {occurrences} times, expected exactly 1.")
        print("This file is not the one the patch was written for. Nothing was written.")
        return 3

    if not dependency_ok:
        print(f"REFUSED: {DEPENDENCY_SYMBOL} was not found exactly once in")
        print(f"         {dependency_path_for(args.target)}.")
        print("         The patched block derives a number's owner through it. The")
        print("         block carries its own fallback so a removal can never throw,")
        print("         but a tree without that symbol is not the tree this patch was")
        print("         written for. Nothing was written.")
        return 3

    allowed = accepted_pre(sys.argv[1:])
    if md5(source) not in allowed:
        print(f"REFUSED: whole-file md5 is {md5(source)}. This patcher accepts:")
        for known, why in allowed.items():
            print(f"  {known}  {why}")
        print("      The anchor block matching is NOT enough: it only says the region")
        print("      this patch owns is unchanged, and says nothing about the rest of")
        print("      the file it will be written back into. Re-cut the pin as a SET")
        print("      for this position (scripts/recut-pins-for-deploy-day.md), or pass")
        print("      --accept-md5 <hex> for one run if the difference is understood.")
        print("      Nothing was written.")
        return 3

    patched = source.replace(before, after, 1)

    if not args.apply:
        print(f"[{TAG}] --check only. Nothing was written.")
        print(f"  would become   md5 {md5(patched)}")
        print(f"  {LANE_P_ANCHOR} after: {patched.count(LANE_P_ANCHOR)} (must equal the count above)")
        return 0

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    backup = f"{args.target}.bak-{TAG}-{stamp}"
    shutil.copy2(args.target, backup)
    with open(args.target, "w", encoding="utf-8") as handle:
        handle.write(patched)

    ok, detail = node_check(args.target)
    print(f"[{TAG}] applied.")
    print(f"  backup         {backup}")
    print(f"  backup md5     {md5(read(backup))}")
    print(f"  new md5        {md5(patched)}")
    print(f"  {LANE_P_ANCHOR} after: {patched.count(LANE_P_ANCHOR)}")
    print(f"  node --check   {'pass' if ok else 'FAIL: ' + detail}")

    if not ok:
        shutil.copy2(backup, args.target)
        print("  node --check failed, so the backup was put back. Nothing is changed.")
        return 4

    print("  The process is NOT restarted. A patch on disk is not a patch in the")
    print("  running process: restart, then compare mtime to process start time.")
    return 0


def rollback(target, backup):
    if not os.path.exists(backup):
        print(f"REFUSED: {backup} does not exist")
        return 3
    if f".bak-{TAG}-" not in os.path.basename(backup):
        print(f"REFUSED: {backup} was not written by this script (name has no .bak-{TAG}-).")
        return 3
    expected_target = backup.split(f".bak-{TAG}-")[0]
    if os.path.abspath(expected_target) != os.path.abspath(target):
        print(f"REFUSED: that backup belongs to {expected_target}, not {target}.")
        return 3

    saved = read(backup)
    if md5(saved) not in accepted_pre(sys.argv[1:]):
        print(f"NOTE: the backup's md5 is {md5(saved)}, which is not a position this")
        print("      patcher names. Restoring it anyway restores exactly what was on")
        print("      disk when --apply ran, which is the point of a rollback.")
    if MARKER in saved:
        print(f"REFUSED: {backup} already contains {MARKER}; it is not a pre-patch file.")
        return 3

    ok, detail = node_check(backup)
    if not ok:
        print(f"REFUSED: node --check fails on the backup: {detail}")
        return 4

    shutil.copy2(backup, target)
    print(f"[{TAG}] rolled back.")
    print(f"  from           {backup}")
    print(f"  restored md5   {md5(read(target))}")
    print("  The process is NOT restarted.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
