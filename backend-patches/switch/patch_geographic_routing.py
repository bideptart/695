#!/usr/bin/env python3
"""Route an inbound call by the caller's number (geographic / caller-based routing).

Target (the live router on the switch):
    /opt/fs-xml-api-1.2.5/dialplan_service.py

Why
---
The router sends every inbound caller to the number's one configured route. The
reference lets a number route by WHERE the caller is: "callers starting 1415 go
to the West-coast queue, 1212 to New York, everyone else to the default". The
router had nothing for this.

How
---
Rules live on the number's own forward_call_actions as `geo_routes`:
    [{"prefix": "1415", "type": "QUEUE", "value": "<uuid>"}, ...]
The LONGEST matching prefix wins ("1415" beats "1"); digits-only on both sides so
formatting never matters. A match overrides route_type/route_value and then flows
through the normal QUEUE / IVR / EXTENSION / PHONE handling. No match, bad data,
or any error leaves the call routing exactly as today (fail-safe, like the rest
of the router). Runs only for real inbound calls, never on the transfer path.

The Numbers screen needs a small editor to save `geo_routes`; the router half is
this, and it ships first (harmless until rules exist).

Apply / check
-------------
    python3 patch_geographic_routing.py --check [DIALPLAN_PATH]
    python3 patch_geographic_routing.py [DIALPLAN_PATH]
Idempotent, asserts each anchor once, backs up, py_compiles the result.
"""
import io
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"

HELPER_ANCHOR = "def build_inbound_dialplan(params, did_row, domain, transfer=False):"
HELPER_NEW = '''def geographic_route(forward_actions, caller_number):
    """A caller whose number matches a configured prefix is routed to that
    prefix's target instead of the number's normal route. Rules live on the
    number's forward_call_actions as `geo_routes`:
        [{"prefix": "1415", "type": "QUEUE", "value": "<uuid>"}, ...]
    The LONGEST matching prefix wins; digits only on both sides. Returns
    {"type", "value"} or None. Never raises: bad data means no match and the
    call routes as today."""
    try:
        rules = forward_actions.get("geo_routes") if isinstance(forward_actions, dict) else None
        if not isinstance(rules, list) or not rules:
            return None
        digits = "".join(ch for ch in str(caller_number or "") if ch.isdigit())
        if not digits:
            return None
        best, best_len = None, -1
        for rule in rules:
            if not isinstance(rule, dict):
                continue
            prefix = "".join(ch for ch in str(rule.get("prefix") or "") if ch.isdigit())
            rtype = str(rule.get("type") or "").strip().upper()
            rvalue = str(rule.get("value") or "").strip()
            if not prefix or not rtype or not rvalue:
                continue
            if digits.startswith(prefix) and len(prefix) > best_len:
                best, best_len = {"type": rtype, "value": rvalue}, len(prefix)
        return best
    except Exception:
        return None


def build_inbound_dialplan(params, did_row, domain, transfer=False):'''

CALL_ANCHOR = '''                blocked_caller_actions(block_rule, company_uuid, domain, route_type, route_value, did_row))

    # How many calls this customer may have up at once: one channel per number'''
CALL_NEW = '''                blocked_caller_actions(block_rule, company_uuid, domain, route_type, route_value, did_row))

    # Geographic routing: a caller whose number matches a configured prefix on
    # this number is sent to that prefix's target, overriding the normal route.
    # Fail-safe: no match or any error leaves the route as it is set above.
    if not transfer:
        try:
            geo = geographic_route(forward_actions, params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI") or "")
            if geo:
                log("info", "geographic route matched", did=dest,
                    to_type=geo["type"], to_value=geo["value"])
                route_type, route_value = geo["type"], geo["value"]
        except Exception as e:
            log("error", "geographic route check failed, routing as today: %s" % e, did=dest)

    # How many calls this customer may have up at once: one channel per number'''

APPLIED_MARKER = "def geographic_route(forward_actions, caller_number):"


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
        raise SystemExit("ABORT: expected one build_inbound_dialplan def anchor, found %d" % src.count(HELPER_ANCHOR))
    if src.count(CALL_ANCHOR) != 1:
        raise SystemExit("ABORT: expected one blocked-caller/channel-limit anchor, found %d" % src.count(CALL_ANCHOR))
    out = src.replace(HELPER_ANCHOR, HELPER_NEW, 1).replace(CALL_ANCHOR, CALL_NEW, 1)
    if out.count(APPLIED_MARKER) != 1 or "geographic route matched" not in out:
        raise SystemExit("ABORT: result did not contain the expected markers")
    if check_only:
        print("check ok: both anchors matched, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-georoute-%s" % (target, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\n%s" % exc)
    print("applied. backup: %s" % backup)
    print("restart the router, then call the number from a matching prefix to test.")


if __name__ == "__main__":
    main()
