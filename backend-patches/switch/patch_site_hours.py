#!/usr/bin/env python3
"""Per-location opening hours on the inbound path (audit row 9.2, Section 1 item 12).

Target (the live router on the switch):
    /opt/fs-xml-api-1.2.5/dialplan_service.py

Why
---
A number belongs to a location (did_numbers.site_uuid), but the router only
judged the COMPANY hours and the NUMBER's own hours. Company > Locations >
management now lets an admin give a location its own opening hours, stored on
the company record as section `site_hours` = { <site_uuid>: <operational_hours
block in the usual shape> }. This teaches the router to read that section and
add a third check next to company and number: a call to a number at a closed
location diverts exactly as a closed company or number does.

What changes
------------
1. New `site_operational_hours(db_name, site_uuid)`: the location's block from
   company_section(db_name, "site_hours"), {} when the location has none (which
   `business_hours_state` answers "unknown", and unknown never diverts).
   Cached with the other calling rules; any failure is {}.
2. The inbound decision reads `did_row.get("site_uuid")` and adds
   `site_closed`; the closed_by log names "location" when it decided.

A location with no hours of its own behaves exactly as before.

Apply / check
-------------
    python3 patch_site_hours.py --check [DIALPLAN_PATH]
    python3 patch_site_hours.py [DIALPLAN_PATH]
Idempotent, asserts each anchor once, backs up, py_compiles, restores on
failure. Restart afterwards: systemctl restart fs-xml-api (0-call window).
"""
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
APPLIED_MARKER = "site_hours: a location's own opening hours"

OLD_HELPER_ANCHOR = "# line_hours: a number's and a menu's own hours are honoured\n"
NEW_HELPER = '''# site_hours: a location's own opening hours (Company > Locations > management).
_site_hours_cache = {}
_site_hours_time = {}


def site_operational_hours(db_name, site_uuid):
    """The opening hours a location keeps for itself, or {} when it has none.

    Stored on the company record as section "site_hours", one block per
    site_uuid in the same shape as the company block, so business_hours_state
    reads it unchanged. {} answers "unknown" there, and unknown never diverts,
    so a location that never set hours is judged exactly as before."""
    site_uuid = str(site_uuid or "").strip()
    if not db_name or not site_uuid:
        return {}
    key = "%s:%s" % (db_name, site_uuid)
    now = time.time()
    if key in _site_hours_cache and (now - _site_hours_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _site_hours_cache[key]
    hours = {}
    try:
        section = _as_object(company_section(db_name, "site_hours"))
        block = section.get(site_uuid) if isinstance(section, dict) else None
        hours = dict(block) if isinstance(block, dict) else {}
    except Exception as e:
        log("error", "location hours lookup failed, treating as unknown: %s" % e, site=site_uuid)
        hours = {}
    _site_hours_cache[key] = hours
    _site_hours_time[key] = now
    return hours


# line_hours: a number's and a menu's own hours are honoured
'''

OLD_DECISION = '''    company_closed = business_hours_state(company_operational_hours(db_name)) == OPERATIONAL_HOURS_CLOSED
    number_hours = number_operational_hours(forward_actions)
    try:
        number_closed = business_hours_state(number_hours) == OPERATIONAL_HOURS_CLOSED
    except Exception as e:
        log("error", "number hours could not be judged, treating as open: %s" % e, did=dest)
        number_closed = False

    if (company_closed or number_closed) and not transfer and not campaign_callback_headers:
        log("info", "outside opening hours", did=dest,
            closed_by=" and ".join(name for name, shut in (("company", company_closed),
                                                             ("number", number_closed)) if shut))
'''
NEW_DECISION = '''    company_closed = business_hours_state(company_operational_hours(db_name)) == OPERATIONAL_HOURS_CLOSED
    number_hours = number_operational_hours(forward_actions)
    try:
        number_closed = business_hours_state(number_hours) == OPERATIONAL_HOURS_CLOSED
    except Exception as e:
        log("error", "number hours could not be judged, treating as open: %s" % e, did=dest)
        number_closed = False
    # The location the number belongs to may keep hours of its own (Company >
    # Locations > management). Judged like the number's: only a definite
    # "closed" diverts; a location with no hours is unknown and changes nothing.
    try:
        site_closed = business_hours_state(site_operational_hours(db_name, did_row.get("site_uuid"))) == OPERATIONAL_HOURS_CLOSED
    except Exception as e:
        log("error", "location hours could not be judged, treating as open: %s" % e, did=dest)
        site_closed = False

    if (company_closed or number_closed or site_closed) and not transfer and not campaign_callback_headers:
        log("info", "outside opening hours", did=dest,
            closed_by=" and ".join(name for name, shut in (("company", company_closed),
                                                             ("location", site_closed),
                                                             ("number", number_closed)) if shut))
'''
EDITS = [("helper", OLD_HELPER_ANCHOR, NEW_HELPER), ("decision", OLD_DECISION, NEW_DECISION)]


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    target = args[0] if args else DEFAULT_TARGET
    src = open(target, encoding="utf-8").read()
    if APPLIED_MARKER in src:
        print("already applied:", target)
        return 0
    for name, old, _new in EDITS:
        n = src.count(old)
        if n != 1:
            print("ANCHOR %s found %d times (need 1) - refusing" % (name, n))
            return 3
    if check_only:
        print("check ok: 2 anchors found once; not applied")
        return 0
    out = src
    for _name, old, new in EDITS:
        out = out.replace(old, new, 1)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-sitehours-%s" % (target, stamp)
    shutil.copy2(target, backup)
    open(target, "w", encoding="utf-8").write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        print("py_compile failed, restored backup:", exc)
        return 4
    print("applied:", target)
    print("backup:", backup)
    return 0


if __name__ == "__main__":
    sys.exit(main())
