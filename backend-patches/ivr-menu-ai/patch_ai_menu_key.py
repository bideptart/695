#!/usr/bin/env python3
"""A menu key pointing at an AI agent must not drop the caller.

Today build_transfer_dialplan() returns NOT_FOUND_TPL for such a key, so
FreeSWITCH fails the lookup and the call dies with an error: the caller gets
dead air and the report shows a fault rather than an outcome.

Three live menus still carry such a key - the IVR screen no longer offers the
option, so this is stale data that cannot be re-created but is still answered
every day:
    mcm_1785223442786  IVR Dailpad List (English)  ext 8021
    mcm_1785223442786  IVER Dailpad List (Hindi)   ext 7795
    mcm_1785312032037  IVR SALEs                   ext 5489, key 6 "NEW Agent"

This makes the refusal behave exactly like the outside-number refusal that
already lives 20 lines below it: answer, say so in words, hang up cleanly, and
mark the call so it is visible in reporting. It does NOT invent a destination -
where those callers should really go is the owner's decision, and this only
stops them being cut off in the meantime.

Usage:  patch_ai_menu_key.py [--check] [--file PATH]
"""
import argparse
import datetime
import py_compile
import shutil
import sys
import tempfile

TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
MARKER = "menu-ai-not-available"

ANCHOR = '''    if route_type == "AI":
        log("warn", "menu key points at an AI callback, which the switch cannot run", value=value)
        return NOT_FOUND_TPL
'''

REPLACEMENT = '''    if route_type == "AI":
        # The switch has no AI branch, and returning "not found" made the call
        # fail outright - dead air for the caller and an error in the report.
        # Refuse the way a menu key to a barred outside number is refused a few
        # lines below: answer, say so, hang up cleanly, and leave a marker the
        # reports can count. No destination is invented here; three saved menus
        # still carry such a key and where those callers should go is a choice
        # for whoever owns the menu.
        log("warn", "menu key points at an AI callback, which the switch cannot run",
            context=context, value=value)
        actions = [
            {"application": "set", "data": "call_blocked=menu-ai-not-available"},
            {"application": "answer", "data": ""},
            {"application": "playback", "data": CALLIE_IVR + "ivr-im_sorry.wav"},
            {"application": "playback", "data": CALLIE_IVR + "ivr-call_cannot_be_completed_as_dialed.wav"},
            {"application": "hangup", "data": "CALL_REJECTED"},
        ]
        return build_internal_xml(context, "menu-ai-%s" % (value or "unset"), actions)
'''


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--file", default=TARGET)
    args = ap.parse_args()

    src = open(args.file, encoding="utf-8").read()

    if MARKER in src:
        print("already applied: %r is already in %s - nothing to do." % (MARKER, args.file))
        return 0

    n = src.count(ANCHOR)
    if n != 1:
        print("ABORT: anchor matched %d times, expected exactly 1." % n)
        return 1
    print("anchor matched exactly once")

    # The replacement leans on two module-level names; refuse if either moved.
    for needed in ("CALLIE_IVR", "def build_internal_xml"):
        if needed not in src:
            print("ABORT: %r not found in the target - refusing." % needed)
            return 1
    print("CALLIE_IVR and build_internal_xml both present")

    out = src.replace(ANCHOR, REPLACEMENT, 1)
    if MARKER not in out or out.count("NOT_FOUND_TPL") != src.count("NOT_FOUND_TPL") - 1:
        print("ABORT: result does not look right, refusing to write.")
        return 1

    with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False, encoding="utf-8") as fh:
        fh.write(out)
        tmp = fh.name
    try:
        py_compile.compile(tmp, doraise=True)
    except py_compile.PyCompileError as exc:
        print("ABORT: patched file does not compile:\\n%s" % exc)
        return 1
    print("patched file compiles")

    if args.check:
        print("--check: nothing written. %s is unchanged." % args.file)
        return 0

    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-menu-ai-%s" % (args.file, stamp)
    shutil.copy2(args.file, backup)
    shutil.copy2(tmp, args.file)
    print("backup: %s" % backup)
    print("written: %s" % args.file)
    print("NOTE: fs-xml-api must be restarted for this to take effect.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
