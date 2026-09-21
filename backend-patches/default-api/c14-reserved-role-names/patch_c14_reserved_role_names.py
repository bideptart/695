#!/usr/bin/env python3
"""C14: "super admin" is reserved as a custom role name.

Patches ONE contiguous block of the live compiled controller:
    /var/www/prod/default-api/dist/controllers/Roles/index.js
the reserved-names comment at :205 through the closing `}` at :211, inside
upsertCustomRole, which is the one method both creating and renaming a custom
role arrive at. Lines 1-204 and 212-485 are untouched.

The refusal for the built-in names keeps its exact wording, so nothing that
depends on that string changes. "Super admin" gets its own message naming the
reserved word.

--check is the default and writes nothing. --apply writes its backup in the
same step. A second --apply is a no-op. --rollback verifies the backup and
refuses a file it did not write.
"""

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
TARGET = "/var/www/prod/default-api/dist/controllers/Roles/index.js"
MARKER = "MCM_C14_RESERVED_ROLE_NAMES_V"
TAG = "c14-reserved-role-names"

# The bytes this patch was written against: Roles/index.js on 104.194.8.181,
# read 21 September 2026.
EXPECTED_PRE_MD5 = "009cd40eb17f207677f07795d118f1d3"

# RC2 phase 3. A whole-file mismatch used to print a NOTE and patch anyway, so
# "the region I own is unchanged" was the only thing anybody had checked. It is
# a REFUSAL now, exit 3, against a SET with one entry per POSITION IN THE CHAIN.
ACCEPTED_PRE_MD5S = {
    "009cd40eb17f207677f07795d118f1d3":
        "181 on 21 Sep 2026; no other package in this release patches this file",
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
EXPECTED_BLOCK_MD5 = "5d8aae8cef50967fc2e80776a6755370"

# Counted before and after so a reviewer can see the rest of the method intact.
NEIGHBOUR_ANCHOR = "upsertCustomRole"

# V2 installs the decision as its own file rather than inlining it, so the
# server and the website run one algorithm. The patched block requires it by
# a relative path, so it must land beside dist/controllers/, in dist/lib/.
HELPER_SOURCE = os.path.join(HERE, "install", "lib", "reservedRoleNames.js")
HELPER_RELATIVE = os.path.join("..", "..", "lib", "reservedRoleNames.js")


def helper_path_for(target):
    """dist/controllers/Roles/index.js -> dist/lib/reservedRoleNames.js"""
    return os.path.normpath(os.path.join(os.path.dirname(target), HELPER_RELATIVE))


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
        result = subprocess.run(["node", "--check", probe], capture_output=True, text=True)
        return result.returncode == 0, (result.stderr or result.stdout).strip()
    finally:
        if temporary and os.path.exists(probe):
            os.remove(probe)


def describe(path, source):
    print(f"  file           {path}")
    print(f"  md5            {md5(source)}")
    print(f"  lines          {source.count(chr(10)) + 1}")
    print(f"  {NEIGHBOUR_ANCHOR} occurrences: {source.count(NEIGHBOUR_ANCHOR)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", default=TARGET)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--rollback", metavar="BACKUP")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()

    if args.rollback:
        return rollback(args.target, args.rollback)

    before = load_block("Roles-index.reserved-block.before.js")
    after = load_block("Roles-index.reserved-block.after.js")

    if md5(before) != EXPECTED_BLOCK_MD5:
        print("REFUSED: expected/…before.js is not the block this script was written for")
        return 3

    if not os.path.exists(args.target):
        print(f"REFUSED: {args.target} does not exist")
        return 3

    if not os.path.isfile(HELPER_SOURCE):
        print(f"REFUSED: the decision to install is missing at {HELPER_SOURCE}")
        return 3

    helper_target = helper_path_for(args.target)
    helper_dir = os.path.dirname(helper_target)
    if not os.path.isdir(helper_dir):
        print(f"REFUSED: {helper_dir} does not exist, so the patched block's")
        print("         require(\"../../lib/reservedRoleNames\") could not resolve.")
        print("         This is not the tree the patch was written for.")
        return 3

    source = read(args.target)
    print(f"[{TAG}] target, as found:")
    describe(args.target, source)
    print(f"  decision file  {helper_target}")
    print(f"  {'present, matching' if os.path.isfile(helper_target) and md5(read(helper_target)) == md5(read(HELPER_SOURCE)) else ('present, DIFFERENT' if os.path.isfile(helper_target) else 'absent')}")

    if MARKER in source:
        print(f"[{TAG}] ALREADY APPLIED ({MARKER} present). Nothing to do.")
        ok, detail = node_check(args.target)
        print(f"  node --check   {'pass' if ok else 'FAIL: ' + detail}")
        if not os.path.isfile(helper_target):
            print("  WARNING: the patched block requires a decision file that is NOT")
            print(f"           there ({helper_target}). Every role save would throw.")
            return 4
        return 0 if ok else 4

    occurrences = source.count(before)
    print(f"  anchor block   {occurrences} occurrence(s), md5 {md5(before)}")
    if occurrences != 1:
        print(f"REFUSED: the anchor block was found {occurrences} times, expected exactly 1.")
        print("This file is not the one the patch was written for. Nothing was written.")
        return 3

    allowed = accepted_pre(sys.argv[1:])
    if md5(source) not in allowed:
        print(f"REFUSED: whole-file md5 is {md5(source)}. This patcher accepts:")
        for known, why in allowed.items():
            print(f"  {known}  {why}")
        print("      The anchor block matching is NOT enough: it says only that the")
        print("      region this patch owns is unchanged. Re-cut the pin as a SET for")
        print("      this position, or pass --accept-md5 <hex> for one run if the")
        print("      difference is understood. Nothing was written.")
        return 3

    patched = source.replace(before, after, 1)

    if not args.apply:
        print(f"[{TAG}] --check only. Nothing was written.")
        print(f"  would become   md5 {md5(patched)}")
        print(f"  would install  {helper_target} (md5 {md5(read(HELPER_SOURCE))})")
        print(f"  {NEIGHBOUR_ANCHOR} after: {patched.count(NEIGHBOUR_ANCHOR)} (must equal the count above)")
        return 0

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")

    # The decision goes in FIRST, so the patched controller never exists for a
    # moment without the file it requires.
    helper_backup = None
    if os.path.isfile(helper_target):
        helper_backup = f"{helper_target}.bak-{TAG}-{stamp}"
        shutil.copy2(helper_target, helper_backup)
    shutil.copyfile(HELPER_SOURCE, helper_target)
    helper_ok, helper_detail = node_check(helper_target)
    print(f"[{TAG}] installed the decision.")
    print(f"  {helper_target}")
    print(f"  md5            {md5(read(helper_target))}")
    print(f"  node --check   {'pass' if helper_ok else 'FAIL: ' + helper_detail}")
    if not helper_ok:
        if helper_backup:
            shutil.copy2(helper_backup, helper_target)
        else:
            os.remove(helper_target)
        print("  node --check failed on the decision file, so nothing else was touched.")
        return 4

    backup = f"{args.target}.bak-{TAG}-{stamp}"
    shutil.copy2(args.target, backup)
    with open(args.target, "w", encoding="utf-8") as handle:
        handle.write(patched)

    ok, detail = node_check(args.target)
    print(f"[{TAG}] applied.")
    print(f"  backup         {backup}")
    print(f"  backup md5     {md5(read(backup))}")
    print(f"  new md5        {md5(patched)}")
    print(f"  {NEIGHBOUR_ANCHOR} after: {patched.count(NEIGHBOUR_ANCHOR)}")
    print(f"  node --check   {'pass' if ok else 'FAIL: ' + detail}")

    if not ok:
        shutil.copy2(backup, args.target)
        if helper_backup:
            shutil.copy2(helper_backup, helper_target)
        else:
            os.remove(helper_target)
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

    # The controller no longer requires it, so the decision file is taken back
    # out - but only if it is byte-for-byte the one this patch installed.
    helper_target = helper_path_for(target)
    if os.path.isfile(helper_target) and os.path.isfile(HELPER_SOURCE):
        if md5(read(helper_target)) == md5(read(HELPER_SOURCE)):
            os.remove(helper_target)
            print(f"  removed        {helper_target}")
        else:
            print(f"  LEFT ALONE     {helper_target} (not the file this patch installed)")

    print("  The process is NOT restarted.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
