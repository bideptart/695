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
MARKER = "MCM_C14_RESERVED_ROLE_NAMES_V1"
TAG = "c14-reserved-role-names"

# The bytes this patch was written against: Roles/index.js on 104.194.8.181,
# read 21 September 2026.
EXPECTED_PRE_MD5 = "009cd40eb17f207677f07795d118f1d3"
EXPECTED_BLOCK_MD5 = "5d8aae8cef50967fc2e80776a6755370"

# Counted before and after so a reviewer can see the rest of the method intact.
NEIGHBOUR_ANCHOR = "upsertCustomRole"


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

    source = read(args.target)
    print(f"[{TAG}] target, as found:")
    describe(args.target, source)

    if MARKER in source:
        print(f"[{TAG}] ALREADY APPLIED ({MARKER} present). Nothing to do.")
        ok, detail = node_check(args.target)
        print(f"  node --check   {'pass' if ok else 'FAIL: ' + detail}")
        return 0 if ok else 4

    occurrences = source.count(before)
    print(f"  anchor block   {occurrences} occurrence(s), md5 {md5(before)}")
    if occurrences != 1:
        print(f"REFUSED: the anchor block was found {occurrences} times, expected exactly 1.")
        print("This file is not the one the patch was written for. Nothing was written.")
        return 3

    if md5(source) != EXPECTED_PRE_MD5:
        print(f"NOTE: whole-file md5 is not {EXPECTED_PRE_MD5} (the bytes read on 181,")
        print("      21 Sep 2026). The anchor block still matches exactly, so the")
        print("      region this patch owns is unchanged. Read the diff before --apply.")

    patched = source.replace(before, after, 1)

    if not args.apply:
        print(f"[{TAG}] --check only. Nothing was written.")
        print(f"  would become   md5 {md5(patched)}")
        print(f"  {NEIGHBOUR_ANCHOR} after: {patched.count(NEIGHBOUR_ANCHOR)} (must equal the count above)")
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
    print(f"  {NEIGHBOUR_ANCHOR} after: {patched.count(NEIGHBOUR_ANCHOR)}")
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
    if md5(saved) != EXPECTED_PRE_MD5:
        print(f"NOTE: the backup's md5 is {md5(saved)}, not the {EXPECTED_PRE_MD5}")
        print("      this patch was written against. Restoring it anyway restores")
        print("      exactly what was on disk when --apply ran, which is the point.")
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
