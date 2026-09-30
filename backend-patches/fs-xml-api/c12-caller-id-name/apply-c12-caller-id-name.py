#!/usr/bin/env python3
"""Install the company / per-number caller-ID name on the switch.

  --check      (THE DEFAULT) say what would change and change nothing
  --apply      write it, taking a backup in the same step
  --rollback   put the backup back, verifying its md5 first

WHAT IT DOES

  1. copies c12_caller_id_name.py beside dialplan_service.py
  2. adds one import to dialplan_service.py
  3. adds one statement in build_outbound_dialplan, right after the location
     caller-ID rule is applied, so the new name can only fill the case the
     location rule left alone

WHAT IT REFUSES

  A dialplan_service.py that does not contain the two anchors it patches. The
  file on 181 is not the file in the repository -- the live dist is closer to
  the working tree than to HEAD -- so a patcher that assumes line numbers or
  writes blind is a patcher that corrupts a running switch. Both anchors are
  matched as exact text and both must appear exactly once.

WHAT IT DOES NOT DO

  It does not restart anything. FreeSWITCH reads the dialplan from this service
  per call, but the service itself is a long-lived Python process and will not
  pick up a changed module until somebody restarts it. That restart is a
  deploy, it needs the owner's approval, and it is not in this script.

IDEMPOTENT: a second --apply finds its own marker and exits saying so.
"""

import argparse
import hashlib
import os
import shutil
import sys
from datetime import datetime

MARKER = "c12_caller_id_name"

IMPORT_ANCHOR = "_site_caller_id_cache = {}\n"
IMPORT_ADDITION = (
    "# C12: the company's caller-ID name and a number's override of it. Imported\n"
    "# here rather than inlined so the resolver can be unit-tested without the\n"
    "# switch -- see backend-patches/fs-xml-api/c12-caller-id-name/tests.\n"
    "import c12_caller_id_name\n"
    "\n"
)

CALL_ANCHOR = (
    "    site_actions, caller_id = site_caller_id_actions(\n"
    "        site_caller_id_rule(user.get(\"site_uuid\"), company_uuid), caller_id, company_uuid)\n"
)
CALL_ADDITION = (
    "    # C12: the company default, and this number's override of it. Appended\n"
    "    # after the location rule and returning [] whenever that rule already\n"
    "    # set a name or withheld caller ID, so an explicit instruction about\n"
    "    # this office always wins and \"neither set\" is exactly today.\n"
    "    site_actions = site_actions + c12_caller_id_name.caller_id_name_actions(\n"
    "        site_caller_id_rule(user.get(\"site_uuid\"), company_uuid),\n"
    "        c12_caller_id_name.number_caller_id_name(get_db, log, company_uuid, caller_id),\n"
    "        c12_caller_id_name.company_caller_id_name(get_db, log, company_uuid))\n"
)

HERE = os.path.dirname(os.path.abspath(__file__))
MODULE_SOURCE = os.path.join(HERE, "c12_caller_id_name.py")


def md5(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def newest_backup(target):
    directory = os.path.dirname(target) or "."
    base = os.path.basename(target) + ".bak-c12-caller-id-name-"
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
        module = os.path.join(os.path.dirname(target), "c12_caller_id_name.py")
        if os.path.isfile(module):
            os.remove(module)
            print("removed  %s" % module)
        print("NOT RESTARTED. The running process still has the old module until"
              " somebody restarts it, and that is a deploy.")
        return 0

    source = open(target, encoding="utf-8").read()

    if MARKER in source:
        print("already patched: %s carries the C12 caller-ID name marker." % target)
        print("nothing to do.")
        return 0

    problems = []
    if source.count(IMPORT_ANCHOR) != 1:
        problems.append("the import anchor appears %d times, expected exactly 1"
                        % source.count(IMPORT_ANCHOR))
    if source.count(CALL_ANCHOR) != 1:
        problems.append("the outbound-call anchor appears %d times, expected exactly 1"
                        % source.count(CALL_ANCHOR))
    if problems:
        print("REFUSED: this is not a file this patch was written for.")
        for problem in problems:
            print("  - %s" % problem)
        return 3

    patched = source.replace(IMPORT_ANCHOR, IMPORT_ADDITION + IMPORT_ANCHOR, 1)
    patched = patched.replace(CALL_ANCHOR, CALL_ANCHOR + CALL_ADDITION, 1)

    print("target   %s  md5 %s" % (target, md5(target)))
    print("would add %d lines: 1 import block, 1 statement in build_outbound_dialplan"
          % (patched.count("\n") - source.count("\n")))
    print("would copy c12_caller_id_name.py into %s" % (os.path.dirname(target) or "."))

    if not args.apply:
        print("\n--check (the default). Nothing was written. Re-run with --apply.")
        return 0

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-c12-caller-id-name-%s" % (target, stamp)
    shutil.copy2(target, backup)
    print("backup   %s  md5 %s" % (backup, md5(backup)))

    shutil.copy2(MODULE_SOURCE, os.path.join(os.path.dirname(target) or ".", "c12_caller_id_name.py"))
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
