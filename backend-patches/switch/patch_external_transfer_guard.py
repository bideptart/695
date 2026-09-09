#!/usr/bin/env python3
"""Enforce the company's "allow external transfers" switch on the switch itself.

Target (the live router on the switch):
    /opt/fs-xml-api-1.2.5/dialplan_service.py

Why
---
Company Rules > Calling has an "allow external transfers" switch, stored at
company_calling_permissions.transfers.allow_external. It is honoured in the
browser only: a registered desk phone (or anything not the web app) can transfer
a live call to any outside number regardless of the setting, because the router
never reads it. This makes it a real control instead of a suggestion.

How
---
`external_transfer_allowed(db_name)` reads the stored flag, defaulting to True
(allow) when unset or unreadable, so a company that never touched it behaves
exactly as today. In build_user_dialplan the guard runs ONLY on the transfer
path (transfer=True) and only for a destination that has fallen through to the
outbound/carrier leg - i.e. an outside number - so ordinary outbound calls and
internal transfers are untouched. A refused transfer ends with CALL_REJECTED and
a call_blocked reason, the same shape the international-refusal path uses.

Apply / check
-------------
    python3 patch_external_transfer_guard.py --check [DIALPLAN_PATH]
    python3 patch_external_transfer_guard.py [DIALPLAN_PATH]
Idempotent, asserts each anchor once, backs up, py_compiles the result.
"""
import io
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"

HELPER_ANCHOR = "def build_user_dialplan(params, user, domain, transfer=False):"
HELPER_NEW = '''def external_transfer_allowed(db_name):
    """Whether this company allows transferring a live call to an outside number.
    Stored at company_calling_permissions.transfers.allow_external. Defaults to
    True when unset or unreadable, so a company that never touched the setting
    behaves exactly as today (fail-open, the same direction as the calling
    rules)."""
    try:
        transfers = _as_object(_as_object(company_section(db_name, "company_calling_permissions")).get("transfers"))
        if "allow_external" in transfers:
            return bool(transfers.get("allow_external"))
        return True
    except Exception:
        return True


def build_user_dialplan(params, user, domain, transfer=False):'''

GUARD_ANCHOR = '''        return build_internal_xml(context, "blocked-%s" % dest, actions)

    provider = get_outbound_provider()
    if not provider:'''
GUARD_NEW = '''        return build_internal_xml(context, "blocked-%s" % dest, actions)

    # External-transfer policy, enforced on the switch and not just in the app.
    # Only on the transfer path (a live call being sent to an outside number);
    # ordinary outbound calls are never affected. Fail-open: an unreadable
    # setting allows the transfer, exactly as today.
    if transfer and not external_transfer_allowed(domain_to_dbname(domain)):
        log("warn", "external transfer refused by company policy",
            src=caller_ext, dst=dest, domain=domain)
        actions = [
            {"application": "set", "data": "call_blocked=external-transfer-not-allowed"},
            {"application": "hangup", "data": "CALL_REJECTED"},
        ]
        return build_internal_xml(context, "xfer-blocked-%s" % dest, actions)

    provider = get_outbound_provider()
    if not provider:'''

APPLIED_MARKER = "def external_transfer_allowed(db_name):"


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
    if src.count(HELPER_ANCHOR) != 1:
        raise SystemExit("ABORT: expected one build_user_dialplan def anchor, found %d" % src.count(HELPER_ANCHOR))
    if src.count(GUARD_ANCHOR) != 1:
        raise SystemExit("ABORT: expected one outbound-provider anchor, found %d" % src.count(GUARD_ANCHOR))
    out = src.replace(HELPER_ANCHOR, HELPER_NEW, 1).replace(GUARD_ANCHOR, GUARD_NEW, 1)
    if out.count(APPLIED_MARKER) != 1 or "external transfer refused by company policy" not in out:
        raise SystemExit("ABORT: result did not contain the expected markers")
    if check_only:
        print("check ok: both anchors matched, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-xferguard-%s" % (target, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\n%s" % exc)
    print("applied. backup: %s" % backup)
    print("restart the router, then try transferring a live call to an outside number with the switch off.")


if __name__ == "__main__":
    main()
