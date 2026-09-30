#!/usr/bin/env python3
"""Per-user call blocking: a caller a person has blocked goes to their voicemail.

Target (the live router on the switch):
    /opt/fs-xml-api-1.2.5/dialplan_service.py

Why
---
Blocking today is company-wide only (a contact tagged Blocked is rejected for the
whole tenant, via caller_is_blocked). The reference also lets an individual block
callers just for themselves. This adds that: a person's own block list, stored at
users.settings.blocked_numbers, checked when a direct call is about to ring them.

How
---
A new rule in person_call_plan, placed right after presence and before forward-all
(so a blocked caller is never forwarded to the person's mobile): if the caller is
on this person's block list, the call reroutes to that person's own voicemail. It
runs only for an outside caller (the inbound path passes `caller`); a colleague
transfer passes no caller and is never blocked here. Backward compatible: every
other caller of person_call_plan omits `caller`, so nothing else changes. Empty
list or unknown caller means ring as normal.

The People / personal-settings screen needs a small block-list editor to populate
settings.blocked_numbers; the enforcement is this, and it ships first.

Apply / check
-------------
    python3 patch_user_call_blocking.py --check [DIALPLAN_PATH]
    python3 patch_user_call_blocking.py [DIALPLAN_PATH]
Idempotent, asserts each anchor once, backs up, py_compiles the result.
"""
import io
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"

HELPER_ANCHOR = "def person_call_plan(record, own_ext, company_seconds, internal=False):"
HELPER_NEW = '''def caller_in_blocklist_settings(settings, caller):
    """True when the caller is on this person's own block list, stored at
    settings.blocked_numbers (a list of numbers, or of {"number": ...}). Digit
    variants on both sides so formatting never matters. Unknown caller or empty
    list is False; any error is False (ring as normal)."""
    try:
        raw = settings.get("blocked_numbers") if isinstance(settings, dict) else None
        if not isinstance(raw, list) or not raw:
            return False
        variants = set(_number_variants(caller))
        if not variants:
            return False
        for entry in raw:
            num = entry.get("number") if isinstance(entry, dict) else entry
            if any(v in variants for v in _number_variants(num)):
                return True
        return False
    except Exception:
        return False


def person_call_plan(record, own_ext, company_seconds, internal=False, caller=None):'''

RULE_ANCHOR = '''    if presence == PRESENCE_BUSY and internal:
        plan["reroute"], plan["rule"] = _own_voicemail(own_ext), "busy (colleagues only)"
        return plan

    # 1. Forward all calls - "checked first" on the screen.'''
RULE_NEW = '''    if presence == PRESENCE_BUSY and internal:
        plan["reroute"], plan["rule"] = _own_voicemail(own_ext), "busy (colleagues only)"
        return plan

    # 0.5 Per-user block list. A caller this person has blocked goes to their own
    # voicemail and never rings them - checked before forward-all so a blocked
    # caller is not sent on to their mobile. Only an outside caller is checked
    # (`caller` is set on the inbound path); a colleague transfer passes none.
    if caller and caller_in_blocklist_settings(settings, caller):
        plan["reroute"], plan["rule"] = _own_voicemail(own_ext), "caller blocked by user"
        return plan

    # 1. Forward all calls - "checked first" on the screen.'''

CALL_ANCHOR = '''            plan = person_call_plan(person_record(company_uuid, own_ext), own_ext,
                                    company_ring_seconds(db_name, company_uuid))'''
CALL_NEW = '''            plan = person_call_plan(person_record(company_uuid, own_ext), own_ext,
                                    company_ring_seconds(db_name, company_uuid),
                                    caller=("" if transfer else (params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI") or "")))'''

APPLIED_MARKER = "def caller_in_blocklist_settings(settings, caller):"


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
    for name, anchor in (("person_call_plan def", HELPER_ANCHOR), ("presence/rule-1", RULE_ANCHOR), ("inbound call site", CALL_ANCHOR)):
        if src.count(anchor) != 1:
            raise SystemExit("ABORT: expected one %s anchor, found %d" % (name, src.count(anchor)))
    out = (src.replace(HELPER_ANCHOR, HELPER_NEW, 1)
              .replace(RULE_ANCHOR, RULE_NEW, 1)
              .replace(CALL_ANCHOR, CALL_NEW, 1))
    if out.count(APPLIED_MARKER) != 1 or "caller blocked by user" not in out or "caller=(\"\" if transfer" not in out:
        raise SystemExit("ABORT: result did not contain the expected markers")
    if check_only:
        print("check ok: all three anchors matched, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-userblock-%s" % (target, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\n%s" % exc)
    print("applied. backup: %s" % backup)
    print("restart the router, then call a person from a number on their block list -> their voicemail.")


if __name__ == "__main__":
    main()
