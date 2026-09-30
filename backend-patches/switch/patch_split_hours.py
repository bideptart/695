#!/usr/bin/env python3
"""Support more than one open period in a business day (split hours).

Target (the live router on the switch):
    /opt/fs-xml-api-1.2.5/dialplan_service.py

Why
---
`business_hours_state` reads a single open/close per weekday, so a company that
shuts for lunch (09:00-12:00, then 13:00-17:00) cannot describe its day: it has
to choose one span and be wrongly "open" or "closed" for the rest. The reference
allows several periods a day; this adds that to the router.

Backward compatible: a weekday may now carry a `periods` list ([{start,end},...])
and the day is open when NOW falls in ANY period. A day with no `periods` falls
through to the existing single start/end evaluation unchanged, so every company
that has never used split hours is evaluated exactly as before. A period that
will not parse is skipped rather than closing the whole day, matching the
module's rule that an uncertain time never invents a "closed".

The Call Rules / hours editor still has to start saving a `periods` array for a
customer to use this; the router change is the safe half and ships first.

Apply / check
-------------
    python3 patch_split_hours.py --check [DIALPLAN_PATH]
    python3 patch_split_hours.py [DIALPLAN_PATH]
Idempotent, asserts its anchor once, backs up, py_compiles the result.
"""
import io
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"

OLD = '''    if not day.get("open"):
        return OPERATIONAL_HOURS_CLOSED

    start = _parse_hhmm(day.get("start"))
    end = _parse_hhmm(day.get("end"))
    if start is None or end is None or start == end:
        return OPERATIONAL_HOURS_UNKNOWN

    minutes = local.hour * 60 + local.minute'''

NEW = '''    if not day.get("open"):
        return OPERATIONAL_HOURS_CLOSED

    minutes = local.hour * 60 + local.minute

    # Multiple open periods in one day (e.g. 09:00-12:00 and 13:00-17:00). When
    # the day carries a `periods` list, the day is open if NOW falls in ANY of
    # them; a period that will not parse is skipped rather than closing the day.
    # No `periods` means fall through to the single start/end below, so a day
    # that never used split hours is evaluated exactly as before.
    periods = day.get("periods")
    if isinstance(periods, list) and periods:
        for period in periods:
            if not isinstance(period, dict):
                continue
            p_start = _parse_hhmm(period.get("start"))
            p_end = _parse_hhmm(period.get("end"))
            if p_start is None or p_end is None or p_start == p_end:
                continue
            if p_start < p_end:
                if p_start <= minutes < p_end:
                    return OPERATIONAL_HOURS_OPEN
            elif minutes >= p_start or minutes < p_end:
                return OPERATIONAL_HOURS_OPEN
        return OPERATIONAL_HOURS_CLOSED

    start = _parse_hhmm(day.get("start"))
    end = _parse_hhmm(day.get("end"))
    if start is None or end is None or start == end:
        return OPERATIONAL_HOURS_UNKNOWN'''

APPLIED_MARKER = "Multiple open periods in one day"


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
        raise SystemExit("ABORT: expected one hours-evaluation anchor, found %d" % src.count(OLD))
    out = src.replace(OLD, NEW, 1)
    if APPLIED_MARKER not in out:
        raise SystemExit("ABORT: result did not contain the expected marker")
    if check_only:
        print("check ok: anchor matched, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-splithours-%s" % (target, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\n%s" % exc)
    print("applied. backup: %s" % backup)
    print("restart the router so the running process picks it up, then live-test a split-hours day.")


if __name__ == "__main__":
    main()
