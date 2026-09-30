#!/usr/bin/env python3
"""Holidays with reduced opening hours (audit row 2.5, Section 1 item 11).

Target (the live router on the switch):
    /opt/fs-xml-api-1.2.5/dialplan_service.py

Why
---
A holiday has meant "shut all day": `business_hours_state` answers CLOSED the
moment today is on the holiday list, before any timetable is read. The
reference products let a holiday carry its own hours ("Christmas Eve,
09:00-13:00"). Company > Holidays and the hours dialogs now write two optional
keys on a holiday entry, `open_from` and `open_until` ("HH:MM"); this teaches
the router to honour them.

What changes
------------
1. `_holiday_dates` returns a THIRD value: a dict of the day -> (start, end)
   minutes for holidays that carry both keys, keyed by exact date or by
   (month, day) for repeating ones. Entries with unparseable or equal times are
   treated as whole-day closures, exactly as before - a half-typed time never
   opens a phone by accident.
2. `business_hours_state`: a holiday with hours is OPEN when NOW (on the
   schedule's own clock, UTC when it has none, as the holiday branch already
   does) falls inside them and CLOSED otherwise. Overnight spans are honoured
   the way weekly ones are. A holiday without hours closes the day as before.

Backward compatible: every holiday written before today has no `open_from`, so
it is evaluated exactly as it always was.

Apply / check
-------------
    python3 patch_holiday_hours.py --check [DIALPLAN_PATH]
    python3 patch_holiday_hours.py [DIALPLAN_PATH]
Idempotent, asserts each anchor once, backs up, py_compiles the result and
restores the backup if that fails. Restart afterwards: systemctl restart
fs-xml-api (0-call window; the service answers FreeSWITCH per call).
"""
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
APPLIED_MARKER = "holiday_hours: reduced opening hours on a holiday"

OLD_READ_1 = '''    exact = set()
    yearly = set()
    if not isinstance(holidays, list):
        return exact, yearly

    for entry in holidays:
        repeats = False
        if isinstance(entry, str):
            start = _one_date(entry)
            end = start
        elif isinstance(entry, dict):
'''
NEW_READ_1 = '''    exact = set()
    yearly = set()
    # holiday_hours: reduced opening hours on a holiday. day -> (start, end)
    # minutes for entries that carry `open_from`/`open_until`; exact dates and
    # (month, day) pairs share one dict because the two key shapes never clash.
    hours_by_day = {}
    if not isinstance(holidays, list):
        return exact, yearly, hours_by_day

    for entry in holidays:
        repeats = False
        span_hours = None
        if isinstance(entry, str):
            start = _one_date(entry)
            end = start
        elif isinstance(entry, dict):
            h_start = _parse_hhmm(entry.get("open_from"))
            h_end = _parse_hhmm(entry.get("open_until"))
            if h_start is not None and h_end is not None and h_start != h_end:
                span_hours = (h_start, h_end)
'''
OLD_READ_2 = '''        for offset in range(span + 1):
            day = start + datetime.timedelta(days=offset)
            if repeats:
                yearly.add((day.month, day.day))
            else:
                exact.add(day)

    return exact, yearly
'''
NEW_READ_2 = '''        for offset in range(span + 1):
            day = start + datetime.timedelta(days=offset)
            if repeats:
                yearly.add((day.month, day.day))
                if span_hours:
                    hours_by_day[(day.month, day.day)] = span_hours
            else:
                exact.add(day)
                if span_hours:
                    hours_by_day[day] = span_hours

    return exact, yearly, hours_by_day
'''
OLD_STATE = '''    today = local.date()
    exact_holidays, yearly_holidays = _holiday_dates(settings.get("holidays"))
    if today in exact_holidays or (today.month, today.day) in yearly_holidays:
        return OPERATIONAL_HOURS_CLOSED
'''
NEW_STATE = '''    today = local.date()
    exact_holidays, yearly_holidays, holiday_hours = _holiday_dates(settings.get("holidays"))
    if today in exact_holidays or (today.month, today.day) in yearly_holidays:
        # A holiday with reduced hours is open inside them and shut outside;
        # one without any closes the day, as it always has. Judged on the
        # schedule's own clock (UTC when it has none), like the date above.
        reduced = holiday_hours.get(today) or holiday_hours.get((today.month, today.day))
        if reduced:
            h_start, h_end = reduced
            h_minutes = local.hour * 60 + local.minute
            if h_start < h_end:
                return OPERATIONAL_HOURS_OPEN if h_start <= h_minutes < h_end else OPERATIONAL_HOURS_CLOSED
            return OPERATIONAL_HOURS_OPEN if (h_minutes >= h_start or h_minutes < h_end) else OPERATIONAL_HOURS_CLOSED
        return OPERATIONAL_HOURS_CLOSED
'''
EDITS = [("read-1", OLD_READ_1, NEW_READ_1), ("read-2", OLD_READ_2, NEW_READ_2), ("state", OLD_STATE, NEW_STATE)]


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
    # _holiday_dates has exactly one caller; a second would break on the new arity.
    if src.count("_holiday_dates(") != 2:
        print("unexpected number of _holiday_dates references:", src.count("_holiday_dates("))
        return 3
    if check_only:
        print("check ok: 3 anchors found once; not applied")
        return 0
    out = src
    for _name, old, new in EDITS:
        out = out.replace(old, new, 1)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-holidayhours-%s" % (target, stamp)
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
