#!/usr/bin/env python3
"""Let a room handset ring with its department, without a browser leg.

  --check      (THE DEFAULT) say what would change and change nothing
  --apply      write it, taking a backup in the same step
  --rollback   put the backup back, verifying its md5 first

WHAT IT DOES

  1. copies c12_room_members.py beside dialplan_service.py
  2. adds one import
  3. replaces ONE line inside department_bridge_target: the list comprehension
     that builds a leg per member. Instead of assuming every member is a
     person, it asks whether the extension belongs to one. A person's legs come
     back byte-identical; a room's come back as its handset legs alone.

WHY THAT ONE LINE

  A room's extension in a group already rings the handset, because desk_logins
  matches "<ext>_p%" and a room's SIP login is exactly that. What it also
  produces is a "user/<ext>_web@domain" leg for a browser that does not exist.
  desk_legs' own docstring on this switch records what an unanswerable user/
  leg does inside a multi-leg bridge: it forks the bridge and cuts the fan-out
  to the first contact, proved live on 19 Sep 2026.

WHAT IT REFUSES

  A dialplan_service.py without both anchors, each appearing exactly once. The
  live file is not the repository's file, so nothing here is done by line
  number.

WHAT IT DOES NOT DO

  It does not restart fs-xml-api. That is a deploy and needs approval.

IDEMPOTENT: a second --apply finds its own marker and exits saying so.
"""

import argparse
import hashlib
import os
import shutil
import sys
from datetime import datetime

MARKER = "c12_room_members"

IMPORT_ANCHOR = "_site_caller_id_cache = {}\n"
IMPORT_ADDITION = (
    "# C12: a room handset as a group member. The decision lives in its own\n"
    "# module so it can be unit-tested without the switch -- see\n"
    "# backend-patches/fs-xml-api/c12-room-operators/tests.\n"
    "import c12_room_members\n"
    "\n"
)

CALL_ANCHOR = "    per_member = [person_bridge_legs(company_uuid, ext, domain) for ext in order]\n"
CALL_ADDITION = (
    "    # C12: a member may be a room handset rather than a person. A person's\n"
    "    # legs are byte-identical to the line this replaces; a room gets its\n"
    "    # handset legs with no browser leg nobody could answer, and a member\n"
    "    # that is neither is dropped rather than joined as an empty leg.\n"
    "    per_member = c12_room_members.group_member_targets(\n"
    "        get_db, log, person_bridge_legs, desk_legs, company_uuid, order, domain)\n"
)

HERE = os.path.dirname(os.path.abspath(__file__))
MODULE_SOURCE = os.path.join(HERE, "c12_room_members.py")


def md5(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def newest_backup(target):
    directory = os.path.dirname(target) or "."
    base = os.path.basename(target) + ".bak-c12-room-operators-"
    names = sorted(n for n in os.listdir(directory) if n.startswith(base))
    return os.path.join(directory, names[-1]) if names else None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--target", default="/opt/fs-xml-api-1.2.5/dialplan_service.py")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--rollback", action="store_true")
    args = parser.parse_args()

    target = args.target
    if not os.path.isfile(target):
        print("no such file: %s" % target)
        return 2

    if args.rollback:
        backup = newest_backup(target)
        if not backup:
            print("nothing to roll back to: no backup of this patch beside %s" % target)
            return 2
        print("backup   %s  md5 %s" % (backup, md5(backup)))
        print("current  %s  md5 %s" % (target, md5(target)))
        if MARKER not in open(target, encoding="utf-8").read():
            print("REFUSED: %s does not carry this patch. Rolling back would" % target)
            print("         overwrite something this script did not write.")
            return 3
        shutil.copy2(backup, target)
        print("rolled back. md5 now %s" % md5(target))
        module = os.path.join(os.path.dirname(target), "c12_room_members.py")
        if os.path.isfile(module):
            os.remove(module)
            print("removed  %s" % module)
        print("NOT RESTARTED. The running process still has the old module until"
              " somebody restarts it, and that is a deploy.")
        return 0

    source = open(target, encoding="utf-8").read()

    if MARKER in source:
        print("already patched: %s carries the C12 room-members marker." % target)
        print("nothing to do.")
        return 0

    problems = []
    if source.count(IMPORT_ANCHOR) != 1:
        problems.append("the import anchor appears %d times, expected exactly 1"
                        % source.count(IMPORT_ANCHOR))
    if source.count(CALL_ANCHOR) != 1:
        problems.append("the department_bridge_target anchor appears %d times, expected exactly 1"
                        % source.count(CALL_ANCHOR))
    if problems:
        print("REFUSED: this is not a file this patch was written for.")
        for problem in problems:
            print("  - %s" % problem)
        return 3

    patched = source.replace(IMPORT_ANCHOR, IMPORT_ADDITION + IMPORT_ANCHOR, 1)
    patched = patched.replace(CALL_ANCHOR, CALL_ADDITION, 1)

    print("target   %s  md5 %s" % (target, md5(target)))
    print("would replace 1 line in department_bridge_target and add 1 import block")
    print("would copy c12_room_members.py into %s" % (os.path.dirname(target) or "."))

    if not args.apply:
        print("\n--check (the default). Nothing was written. Re-run with --apply.")
        return 0

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-c12-room-operators-%s" % (target, stamp)
    shutil.copy2(target, backup)
    print("backup   %s  md5 %s" % (backup, md5(backup)))

    shutil.copy2(MODULE_SOURCE, os.path.join(os.path.dirname(target) or ".", "c12_room_members.py"))
    with open(target, "w", encoding="utf-8") as handle:
        handle.write(patched)
    print("written. md5 now %s" % md5(target))

    compiled = os.system("python3 -m py_compile '%s'" % target)
    if compiled != 0:
        print("PYTHON SYNTAX CHECK FAILED. Putting the backup back.")
        shutil.copy2(backup, target)
        print("restored. md5 %s" % md5(target))
        return 4
    print("python syntax check passed.")
    print("\nNOT RESTARTED, and not deployed. The running fs-xml-api still has the")
    print("old module in memory. Restarting it is a deploy and needs approval.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
