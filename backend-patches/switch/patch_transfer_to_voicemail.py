#!/usr/bin/env python3
"""Transfer a live call straight to a person's voicemail (feature code *99<ext>).

Target (the live router on the switch):
    /opt/fs-xml-api-1.2.5/dialplan_service.py

Why
---
Today a transfer always RINGS the target first; there is no way to drop a caller
straight into someone's voicemail ("let me put you through to their mailbox").
The reference has it as a standard transfer option.

The voicemail action block already exists and is proven (person_after_ring_actions
uses it: set the target extension, answer, play their greeting, run
save-voicemail.lua). This adds a feature code *99<ext> that emits exactly that
block, mirroring the existing *70/*7N call-park handling right above it. The
console's "Transfer to voicemail" button then just transfers to *99<targetext>
(the frontend half, done separately).

Apply / check
-------------
    python3 patch_transfer_to_voicemail.py --check [DIALPLAN_PATH]
    python3 patch_transfer_to_voicemail.py [DIALPLAN_PATH]
Idempotent, asserts its anchor once, backs up, py_compiles the result. Needs a
live test after: dial *99<ext> and confirm it plays that extension's greeting and
records a message flagged is_voicemail for them.
"""
import io
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"

OLD = '''        actions = common + [{"application": "valet_park", "data": f"{lot} {slot}"}]
        return build_internal_xml(context, "park-pickup-%s" % slot, actions)

    if is_extension:'''

NEW = '''        actions = common + [{"application": "valet_park", "data": f"{lot} {slot}"}]
        return build_internal_xml(context, "park-pickup-%s" % slot, actions)

    # Transfer straight to voicemail. *99<ext> drops the caller into that
    # extension's mailbox without ringing them first - the console's "Transfer
    # to voicemail" sends this. Reuses the proven voicemail block (greeting +
    # save-voicemail.lua) that an unanswered call already uses.
    vm = re.match(r'^\\*99(\\d{2,5})$', dest_clean)
    if vm:
        vm_ext = vm.group(1)
        log("info", "transfer to voicemail", src=caller_ext, dst=vm_ext, domain=domain)
        actions = [
            {"application": "set", "data": f"sip_h_X-Domain={domain}"},
            {"application": "set", "data": f"company_uuid={company_uuid}"},
            {"application": "set", "data": f"user_uuid={user_uuid}"},
            {"application": "set", "data": "local_call_flag=Y"},
            {"application": "set", "data": f"accountcode={company_uuid}"},
            {"application": "set", "data": f"vm_target_extension={vm_ext}"},
            {"application": "answer", "data": ""},
        ] + person_greeting_actions(company_uuid, vm_ext) + [
            {"application": "lua", "data": FS_SCRIPTS + "save-voicemail.lua"},
        ]
        return build_internal_xml(context, f"vm-{vm_ext}", actions)

    if is_extension:'''

APPLIED_MARKER = "Transfer straight to voicemail. *99<ext>"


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
    if src.count(OLD) != 1:
        raise SystemExit("ABORT: expected one park-branch anchor, found %d" % src.count(OLD))
    out = src.replace(OLD, NEW, 1)
    if APPLIED_MARKER not in out:
        raise SystemExit("ABORT: result did not contain the expected marker")
    if check_only:
        print("check ok: anchor matched, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-xfervm-%s" % (target, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\n%s" % exc)
    print("applied. backup: %s" % backup)
    print("restart the router, then dial *99<ext> from a live call to test.")


if __name__ == "__main__":
    main()
