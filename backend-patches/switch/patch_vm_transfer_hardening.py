#!/usr/bin/env python3
"""Harden *99<ext> transfer-to-voicemail: real extension only, and the length cap.

Target: /opt/fs-xml-api-1.2.5/dialplan_service.py

Why (security / load)
---------------------
Two gaps found in read-only verification of the deployed *99 feature:
1. No existence check: *9912 built a mailbox for extension 12, which does not
   exist - a mis-typed transfer records a message nobody can ever play.
2. No length cap: the ordinary voicemail path applies voicemail_limit_actions
   (vm_max_seconds, read by save-voicemail.lua); the *99 path did not, so a
   transferred-to-voicemail message could record without bound - a storage /
   abuse concern.

How
---
- Only a resolvable user extension (lookup_user_by_extension) gets a mailbox;
  an unknown one gets the same refusal an unknown extension gets when dialled
  (call_blocked=unknown-extension, NO_ROUTE_DESTINATION). Room phones have no
  mailbox and are correctly refused.
- voicemail_limit_actions(company_uuid) is added to the *99 action list exactly
  where the other three voicemail paths add it.

Apply / check
-------------
    python3 patch_vm_transfer_hardening.py --check [PATH]
    python3 patch_vm_transfer_hardening.py [PATH]
"""
import io
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"

EXIST_OLD = '''        vm_ext = vm.group(1)
        log("info", "transfer to voicemail", src=caller_ext, dst=vm_ext, domain=domain)'''
EXIST_NEW = '''        vm_ext = vm.group(1)
        # Only a real extension has a mailbox. An unknown one gets the refusal
        # an unknown extension gets when dialled, so a mis-typed *99 never
        # records a message nobody can play. (Room phones have no mailbox.)
        if not lookup_user_by_extension(domain, vm_ext):
            log("warn", "transfer to voicemail for unknown extension",
                src=caller_ext, dst=vm_ext, domain=domain)
            return build_internal_xml(context, "unknown-ext-%s" % vm_ext, [
                {"application": "set", "data": "call_blocked=unknown-extension"},
                {"application": "hangup", "data": "NO_ROUTE_DESTINATION"},
            ])
        log("info", "transfer to voicemail", src=caller_ext, dst=vm_ext, domain=domain)'''

CAP_OLD = "        ] + person_greeting_actions(company_uuid, vm_ext) + ["
CAP_NEW = "        ] + person_greeting_actions(company_uuid, vm_ext) + voicemail_limit_actions(company_uuid) + ["

APPLIED_MARKER = "transfer to voicemail for unknown extension"


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    target = args[0] if args else DEFAULT_TARGET
    if not os.path.isfile(target):
        raise SystemExit("ABORT: not found: %s" % target)
    with io.open(target, "r", encoding="utf-8") as fh:
        src = fh.read()
    if APPLIED_MARKER in src:
        print("already applied, no-op")
        return
    for name, anchor in (("*99 existence", EXIST_OLD), ("*99 greeting/cap", CAP_OLD)):
        if src.count(anchor) != 1:
            raise SystemExit("ABORT: expected one %s anchor, found %d" % (name, src.count(anchor)))
    out = src.replace(EXIST_OLD, EXIST_NEW, 1).replace(CAP_OLD, CAP_NEW, 1)
    if APPLIED_MARKER not in out or "voicemail_limit_actions(company_uuid) + [" not in out:
        raise SystemExit("ABORT: result did not contain the expected markers")
    if check_only:
        print("check ok: both anchors matched, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-vmxfer-hardening-%s" % (target, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\n%s" % exc)
    print("applied. backup: %s" % backup)


if __name__ == "__main__":
    main()
