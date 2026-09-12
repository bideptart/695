#!/usr/bin/env python3
"""Apply the toll-fraud and calling-rules checks to a missed-call outside number.

Target: /opt/fs-xml-api-1.2.5/dialplan_service.py

Why (security)
--------------
The after-ring PHONE branch (a person's "if I miss it, send it to this outside
number") bridges via person_external_leg, which builds a carrier leg with NO
refusal check. The direct outbound path refuses high-risk ranges and applies
the company's international rule before it touches the carrier; this unattended
forward did not. A person could point missed calls at a premium or international
number at the company's cost. (The same renderer is used by simultaneous ring,
so that pre-existing exposure is noted but not changed here.)

How
---
Before rendering the leg, run the SAME two refusals the outbound path runs -
high_risk_refusal on the company's allowed global ranges, then
international_refusal judged against the company's own caller number - using
the company-level calling rules (user_uuid=None → company ceiling only). A
refused number is logged and skipped, so the caller falls to voicemail as an
unanswered call always did; it is never bridged. Any error judging the rules
also refuses (fail-closed): a missed call landing in voicemail is recoverable,
a fraudulent forward is not.

Apply / check
-------------
    python3 patch_after_ring_toll_fraud.py --check [PATH]
    python3 patch_after_ring_toll_fraud.py [PATH]
"""
import io
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"

OLD = '''        # the caller falls through to their voicemail as before.
        render = person_external_leg(company_uuid)
        dialstring = render(value, RING_SECONDS_MAX) if render else None'''
NEW = '''        # the caller falls through to their voicemail as before.
        #
        # This is an unattended carrier call the company pays for, so it gets
        # the same refusals the direct outbound path applies: high-risk ranges,
        # then the company's international rule (company ceiling; no person
        # override on an automatic forward). Refused = skipped, never bridged;
        # any error judging the rules also refuses (fail-closed).
        try:
            rules = get_calling_rules(domain_to_dbname(domain), company_uuid, None)
            refusal = (high_risk_refusal(value, rules.get("allowed_global_ranges"))
                       or international_refusal(value, get_caller_did(company_uuid) or "", rules))
        except Exception as e:
            refusal = "calling rules could not be judged: %s" % e
        if refusal:
            log("warn", "after-ring outside number refused", extension=own_ext, dst=value, reason=refusal)
            return []
        render = person_external_leg(company_uuid)
        dialstring = render(value, RING_SECONDS_MAX) if render else None'''

APPLIED_MARKER = "after-ring outside number refused"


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
        raise SystemExit("ABORT: expected one after-ring PHONE anchor, found %d" % src.count(OLD))
    out = src.replace(OLD, NEW, 1)
    if APPLIED_MARKER not in out:
        raise SystemExit("ABORT: result did not contain the expected marker")
    if check_only:
        print("check ok: anchor matched, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-afterring-fraud-%s" % (target, stamp)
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
