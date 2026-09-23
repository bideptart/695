#!/usr/bin/env python3
"""Run the REAL business_hours_state() from both files and compare them.

Nothing here reimplements the switch. Each function body is lifted out of the
source with `ast` and executed as-is, so if the patch changes behaviour the
test sees the change rather than a model of it.

The point of this test is mostly NEGATIVE. Two of its three sections prove
that the patch changes nothing:

  1. IDENTICAL RETURNS - a matrix of schedules and clocks, every one of them
     answered the same by the original and the patched function. This is the
     blast-radius proof: business_hours_state() decides whether a real caller
     is diverted, and the only acceptable difference is none.
  2. THE OLD CALLING CONVENTION STILL WORKS - one and two positional
     arguments, exactly as the seven untouched call sites use it.
  3. THE NEW REASON IS CORRECT - and only then, the thing the patch adds.

  usage:  holiday-attribution-test.py ORIGINAL.py PATCHED.py
          holiday-attribution-test.py            (uses ./dialplan_live.py and
                                                  a patched copy it makes)
"""
import ast
import copy
import datetime
import os
import subprocess
import shutil
import sys
import tempfile

# Everything business_hours_state() reaches for, and nothing else.
WANTED_FUNCS = ("_as_object", "_parse_hhmm", "_one_date", "_holiday_dates",
                "business_hours_state")
WANTED_CONSTS = ("OPERATIONAL_HOURS_OPEN", "OPERATIONAL_HOURS_CLOSED",
                 "OPERATIONAL_HOURS_UNKNOWN", "_HOURS_DAYS",
                 "HOLIDAY_RANGE_LIMIT_DAYS")

PRELUDE = (
    "import datetime, json, re\n"
    "try:\n"
    "    from zoneinfo import ZoneInfo\n"
    "except Exception:\n"
    "    ZoneInfo = None\n"
)


def load(path):
    """Exec the named functions and constants out of `path`, nothing else."""
    tree = ast.parse(open(path, encoding="utf-8").read())
    chunks = []
    seen = set()
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef,)) and node.name in WANTED_FUNCS:
            chunks.append(ast.get_source_segment(open(path, encoding="utf-8").read(), node))
            seen.add(node.name)
        elif isinstance(node, ast.Assign):
            for t in node.targets:
                if isinstance(t, ast.Name) and t.id in WANTED_CONSTS:
                    chunks.append(ast.get_source_segment(
                        open(path, encoding="utf-8").read(), node))
                    seen.add(t.id)
    missing = (set(WANTED_FUNCS) | set(WANTED_CONSTS)) - seen
    if missing:
        raise SystemExit("ABORT: %s is missing %s" % (path, sorted(missing)))
    ns = {}
    exec(compile(PRELUDE + "\n\n".join(chunks), path, "exec"), ns)
    return ns


UTC = datetime.timezone.utc


def T(y, m, d, hh, mm):
    return datetime.datetime(y, m, d, hh, mm, tzinfo=UTC)


TZ = {"regional": {"timezone": {"value": "UTC"}}}


def weekly(**days):
    out = dict(TZ)
    out["type"] = "weekly"
    out["value"] = days
    return out


# Every shape the live estate actually holds, plus the awkward ones.
CASES = [
    ("empty settings",              {},                                   T(2026, 9, 21, 10, 0)),
    ("none",                        None,                                 T(2026, 9, 21, 10, 0)),
    ("24 hours",                    dict(TZ, type="24_hours"),            T(2026, 9, 21, 3, 0)),
    ("type missing",                dict(TZ),                             T(2026, 9, 21, 10, 0)),
    ("unknown type",                dict(TZ, type="fortnightly"),         T(2026, 9, 21, 10, 0)),
    ("weekly open now",             weekly(monday={"open": True, "start": "09:00", "end": "17:00"}),
                                                                          T(2026, 9, 21, 10, 0)),
    ("weekly shut now",             weekly(monday={"open": True, "start": "09:00", "end": "17:00"}),
                                                                          T(2026, 9, 21, 18, 0)),
    ("weekly day closed",           weekly(monday={"open": False}),       T(2026, 9, 21, 10, 0)),
    ("weekly no such day",          weekly(tuesday={"open": True, "start": "09:00", "end": "17:00"}),
                                                                          T(2026, 9, 21, 10, 0)),
    ("weekly overnight, inside",    weekly(monday={"open": True, "start": "22:00", "end": "06:00"}),
                                                                          T(2026, 9, 21, 23, 0)),
    ("weekly overnight, outside",   weekly(monday={"open": True, "start": "22:00", "end": "06:00"}),
                                                                          T(2026, 9, 21, 12, 0)),
    ("weekly unparseable times",    weekly(monday={"open": True, "start": "nope", "end": "17:00"}),
                                                                          T(2026, 9, 21, 10, 0)),
    ("split periods, in first",     weekly(monday={"open": True, "periods": [
                                        {"start": "09:00", "end": "12:00"},
                                        {"start": "13:00", "end": "17:00"}]}),
                                                                          T(2026, 9, 21, 10, 0)),
    ("split periods, in the gap",   weekly(monday={"open": True, "periods": [
                                        {"start": "09:00", "end": "12:00"},
                                        {"start": "13:00", "end": "17:00"}]}),
                                                                          T(2026, 9, 21, 12, 30)),
    # --- the holiday shapes: the branch the patch instruments ---
    ("holiday, exact date",         dict(TZ, type="weekly", value={}, holidays=[
                                        {"from": "2026-12-25", "to": "2026-12-25"}]),
                                                                          T(2026, 12, 25, 10, 0)),
    ("holiday, range mid",          dict(TZ, type="24_hours", holidays=[
                                        {"from": "2026-12-24", "to": "2026-12-27"}]),
                                                                          T(2026, 12, 26, 10, 0)),
    ("holiday, day before range",   dict(TZ, type="24_hours", holidays=[
                                        {"from": "2026-12-24", "to": "2026-12-27"}]),
                                                                          T(2026, 12, 23, 10, 0)),
    ("holiday, yearly repeat",      dict(TZ, type="24_hours", holidays=[
                                        {"from": "2020-01-01", "to": "2020-01-01",
                                         "repeats_yearly": True}]),
                                                                          T(2026, 1, 1, 10, 0)),
    ("holiday beats 24_hours",      dict(TZ, type="24_hours", holidays=[
                                        {"from": "2026-12-25", "to": "2026-12-25"}]),
                                                                          T(2026, 12, 25, 10, 0)),
    ("holiday reduced, inside",     dict(TZ, type="24_hours", holidays=[
                                        {"from": "2026-12-31", "to": "2026-12-31",
                                         "open_from": "09:00", "open_until": "13:00"}]),
                                                                          T(2026, 12, 31, 10, 0)),
    ("holiday reduced, outside",    dict(TZ, type="24_hours", holidays=[
                                        {"from": "2026-12-31", "to": "2026-12-31",
                                         "open_from": "09:00", "open_until": "13:00"}]),
                                                                          T(2026, 12, 31, 15, 0)),
    ("holiday unparseable",         dict(TZ, type="24_hours", holidays=[{"value": "4251"}]),
                                                                          T(2026, 12, 25, 10, 0)),
    ("holidays not a list",         dict(TZ, type="24_hours", holidays="christmas"),
                                                                          T(2026, 12, 25, 10, 0)),
    ("bad timezone, weekly",        {"regional": {"timezone": {"value": "Mars/Olympus"}},
                                     "type": "weekly",
                                     "value": {"monday": {"open": True, "start": "09:00",
                                                          "end": "17:00"}}},
                                                                          T(2026, 9, 21, 10, 0)),
    ("bad timezone, holiday",       {"regional": {"timezone": {"value": "Mars/Olympus"}},
                                     "type": "24_hours",
                                     "holidays": [{"from": "2026-12-25", "to": "2026-12-25"}]},
                                                                          T(2026, 12, 25, 10, 0)),
]

HOLIDAY_EXPECT = {
    "holiday, exact date":      ("closed", "holiday"),
    "holiday, range mid":       ("closed", "holiday"),
    "holiday, yearly repeat":   ("closed", "holiday"),
    "holiday beats 24_hours":   ("closed", "holiday"),
    "holiday reduced, inside":  ("open",   "holiday with reduced hours"),
    "holiday reduced, outside": ("closed", "holiday with reduced hours"),
    "bad timezone, holiday":    ("closed", "holiday"),
}


def main():
    argv = sys.argv[1:]
    tmpdir = None
    if len(argv) >= 2:
        original, patched = argv[0], argv[1]
    else:
        here = os.path.dirname(os.path.abspath(__file__))
        original = os.path.join(here, "dialplan_live.py")
        if not os.path.exists(original):
            raise SystemExit(
                "usage: holiday-attribution-test.py ORIGINAL.py PATCHED.py\n"
                "  (or drop a copy of the live dialplan_service.py beside this\n"
                "   file as dialplan_live.py and it will patch its own copy)")
        tmpdir = tempfile.mkdtemp()
        patched = os.path.join(tmpdir, "patched.py")
        shutil.copy2(original, patched)
        patcher = os.path.join(here, os.pardir, "backend-patches", "fs-xml-api",
                               "patch_holiday_attribution.py")
        rc = subprocess.call([sys.executable, patcher, patched, "--apply"],
                             stdout=subprocess.DEVNULL)
        if rc != 0:
            raise SystemExit("ABORT: could not patch the copy (rc=%d)" % rc)

    a, b = load(original), load(patched)
    fa, fb = a["business_hours_state"], b["business_hours_state"]
    failures = []

    print("=" * 72)
    print("1. IDENTICAL RETURNS  (the blast-radius proof - nothing may differ)")
    print("=" * 72)
    same = 0
    for name, settings, now in CASES:
        ra = fa(copy.deepcopy(settings), now)
        rb = fb(copy.deepcopy(settings), now)
        ok = ra == rb
        same += ok
        print("  %-28s original=%-8s patched=%-8s %s"
              % (name, ra, rb, "same" if ok else "*** DIFFERENT ***"))
        if not ok:
            failures.append("%s: %s != %s" % (name, ra, rb))
    print("\n  %d of %d cases byte-identical." % (same, len(CASES)))

    print()
    print("=" * 72)
    print("2. THE OLD CALLING CONVENTION  (the seven untouched call sites)")
    print("=" * 72)
    probe = dict(TZ, type="24_hours")
    for label, call in (
        ("one positional arg",  lambda f: f(probe)),
        ("two positional args", lambda f: f(probe, T(2026, 9, 21, 10, 0))),
        ("now_utc by keyword",  lambda f: f(probe, now_utc=T(2026, 9, 21, 10, 0))),
        ("naive datetime",      lambda f: f(probe, datetime.datetime(2026, 9, 21, 10, 0))),
    ):
        ra, rb = call(fa), call(fb)
        ok = ra == rb
        print("  %-24s original=%-8s patched=%-8s %s"
              % (label, ra, rb, "same" if ok else "*** DIFFERENT ***"))
        if not ok:
            failures.append("calling convention %s" % label)

    # And the parameter really is new: the original must refuse it.
    try:
        fa(probe, None, {})
        print("  %-24s *** the ORIGINAL accepted a third argument ***" % "why is genuinely new")
        failures.append("original already had a third parameter")
    except TypeError:
        print("  %-24s original refuses a 3rd arg (TypeError), patched accepts it"
              % "why is genuinely new")

    print()
    print("=" * 72)
    print("3. THE REASON THE PATCH ADDS")
    print("=" * 72)
    for name, settings, now in CASES:
        why = {}
        state = fb(copy.deepcopy(settings), now, why=why)
        expect = HOLIDAY_EXPECT.get(name)
        if expect:
            want_state, want_rule = expect
            ok = state == want_state and why.get("rule") == want_rule
            print("  %-28s state=%-7s rule=%-26s %s"
                  % (name, state, why.get("rule"), "ok" if ok else "*** WRONG ***"))
            if not ok:
                failures.append("reason for %s: state=%s why=%s" % (name, state, why))
        elif why:
            print("  %-28s *** reason set on a NON-holiday case: %s ***" % (name, why))
            failures.append("non-holiday case %s set a reason" % name)

    non_holiday_silent = sum(
        1 for name, s, n in CASES
        if name not in HOLIDAY_EXPECT and not _why_of(fb, s, n))
    print("\n  %d non-holiday cases left the reason empty, as they must."
          % non_holiday_silent)

    print()
    print("=" * 72)
    if failures:
        print("FAILED - %d problem(s):" % len(failures))
        for f in failures:
            print("  - %s" % f)
        return 1
    print("PASSED - returns identical in all %d cases; the old calling convention"
          % len(CASES))
    print("         is intact; the reason is recorded only on holidays.")
    print()
    print("  This is a branch test against a copy of the live file. It is NOT")
    print("  evidence that a real call was diverted. That still needs a call.")
    if tmpdir:
        shutil.rmtree(tmpdir, ignore_errors=True)
    return 0


def _why_of(fn, settings, now):
    why = {}
    fn(copy.deepcopy(settings), now, why=why)
    return why


if __name__ == "__main__":
    sys.exit(main())
