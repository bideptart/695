#!/usr/bin/env python3
"""Honour the "allow international transfers" sub-switch on the switch.

Target: /opt/fs-xml-api-1.2.5/dialplan_service.py

Why (security)
--------------
Company Rules > Calling stores two transfer switches:
company_calling_permissions.transfers.allow_external (now enforced) and
transfers.allow_international (read nowhere - 0 references). A company that
allows external transfers but not international ones had no enforcement of the
second. A transfer still passes the company's international CALLING rule first
(that path is unchanged); this adds the transfer-specific sub-switch on top.

How
---
`international_transfer_allowed(db_name)` reads transfers.allow_international,
fail-open (True) when unset or unreadable, like its sibling. On the transfer
path, after the external guard, if the sub-switch is off and the destination is
abroad relative to the company's own number - judged by the module's own
international_refusal with a forced-restricted rule set, so an extension, an
unplaceable number, or a domestic number are never "abroad" - the transfer is
refused with call_blocked=international-transfer-not-allowed, CALL_REJECTED.

Apply / check
-------------
    python3 patch_international_transfer_guard.py --check [PATH]
    python3 patch_international_transfer_guard.py [PATH]
"""
import io
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"

HELPER_ANCHOR = "def external_transfer_allowed(db_name):"
HELPER_NEW = '''def international_transfer_allowed(db_name):
    """Whether this company allows transferring a live call to a number abroad.
    Stored at company_calling_permissions.transfers.allow_international (the
    screen writes it false whenever external transfers are off). Fail-open when
    unset or unreadable, like external_transfer_allowed."""
    try:
        transfers = _as_object(_as_object(company_section(db_name, "company_calling_permissions")).get("transfers"))
        if "allow_international" in transfers:
            return bool(transfers.get("allow_international"))
        return True
    except Exception:
        return True


def external_transfer_allowed(db_name):'''

GUARD_ANCHOR = '''        return build_internal_xml(context, "xfer-blocked-%s" % dest, actions)

    provider = get_outbound_provider()'''
GUARD_NEW = '''        return build_internal_xml(context, "xfer-blocked-%s" % dest, actions)

    # The international sub-switch: external transfers allowed, but not abroad.
    # "Abroad" is judged by the module's own international_refusal against the
    # company's number, with a forced-restricted rule set, so an extension, a
    # domestic number or one we cannot place are never refused here.
    if transfer and not international_transfer_allowed(domain_to_dbname(domain)):
        abroad = international_refusal(dest, get_caller_did(company_uuid) or "",
                                       {"restricted": True, "company_countries": set(), "person_allowed": None})
        if abroad:
            log("warn", "international transfer refused by company policy",
                src=caller_ext, dst=dest, domain=domain)
            actions = [
                {"application": "set", "data": "call_blocked=international-transfer-not-allowed"},
                {"application": "hangup", "data": "CALL_REJECTED"},
            ]
            return build_internal_xml(context, "xfer-blocked-intl-%s" % dest, actions)

    provider = get_outbound_provider()'''

APPLIED_MARKER = "def international_transfer_allowed(db_name):"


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
    for name, anchor in (("external_transfer_allowed def", HELPER_ANCHOR), ("xfer guard/provider", GUARD_ANCHOR)):
        if src.count(anchor) != 1:
            raise SystemExit("ABORT: expected one %s anchor, found %d" % (name, src.count(anchor)))
    out = src.replace(HELPER_ANCHOR, HELPER_NEW, 1).replace(GUARD_ANCHOR, GUARD_NEW, 1)
    if out.count(APPLIED_MARKER) != 1 or "international transfer refused by company policy" not in out:
        raise SystemExit("ABORT: result did not contain the expected markers")
    if check_only:
        print("check ok: both anchors matched, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-intl-xfer-%s" % (target, stamp)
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
