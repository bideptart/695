#!/usr/bin/env python3
"""Runs the REAL functions out of the dialplan, before and after the patch.

Nothing here is a reimplementation: every function body is lifted out of the
file with `ast` and executed against stubs, so a case that passes here passes
against the same bytes the switch runs.

    python3 test_office_hours_resolved.py /path/to/dialplan_service.py
"""
import ast
import copy
import datetime
import io
import os
import subprocess
import sys
import tempfile

try:
    from zoneinfo import ZoneInfo
except ImportError:
    ZoneInfo = None

HERE = os.path.dirname(os.path.abspath(__file__))
PATCHER = os.path.join(HERE, "patch_office_hours_resolved.py")

WANTED = [
    "_as_object", "_rule_flags", "_parse_hhmm", "_one_date", "_holiday_dates",
    "resolve_policy_node", "business_hours_state", "effective_policy_node",
    "effective_operational_hours", "site_timezone",
]
CONSTANTS = [
    "OPERATIONAL_HOURS_OPEN", "OPERATIONAL_HOURS_CLOSED", "OPERATIONAL_HOURS_UNKNOWN",
    "_HOURS_DAYS", "CALLING_RULES_CACHE_SECONDS", "HOLIDAY_RANGE_LIMIT_DAYS",
]


class Recorder(object):
    def __init__(self):
        self.lines = []

    def __call__(self, level, msg, **kwargs):
        self.lines.append((level, msg, kwargs))

    def count(self, msg):
        return len([1 for _, m, _ in self.lines if m == msg])

    def last(self, msg):
        for level, m, kw in reversed(self.lines):
            if m == msg:
                return kw
        return None


def load(path, company_node, office_node, user_node, site_zone):
    """Every wanted function, executed with the switch's own source."""
    with io.open(path, "r", encoding="utf-8") as fh:
        src = fh.read()
    tree = ast.parse(src)
    namespace = {
        "datetime": datetime, "ZoneInfo": ZoneInfo, "copy": copy,
        "time": __import__("time"), "json": __import__("json"),
        "re": __import__("re"),
    }
    recorder = Recorder()
    namespace["log"] = recorder

    for node in tree.body:
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name) and target.id in CONSTANTS:
                    exec(compile(ast.Module([node], []), path, "exec"), namespace)
    for name in ("_site_policy_cache", "_site_policy_time", "_user_policy_cache",
                 "_user_policy_time", "_effective_hours_cache", "_effective_hours_time",
                 "_site_tz_cache", "_site_tz_time", "_hours_cache", "_hours_cache_time",
                 "_site_hours_cache", "_site_hours_time"):
        namespace[name] = {}

    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name in WANTED:
            exec(compile(ast.Module([node], []), path, "exec"), namespace)

    # Stubs for everything the wanted functions reach outside themselves.
    namespace["company_section"] = lambda db_name, section: (
        company_node if section == "operational_hours" else {})
    namespace["site_policy_section"] = lambda company, site, section: (
        office_node if site == "office-with-a-row" else None)
    namespace["user_policy_record"] = lambda company, user_uuid=None, extension=None: (
        {"uuid": "u1", "site_uuid": "office-with-a-row",
         "settings": {"operational_hours": user_node}} if user_node is not None else
        {"uuid": "u1", "site_uuid": "office-with-a-row", "settings": {}})

    class Cursor(object):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def execute(self, *a):
            pass

        def fetchone(self):
            return {"timezone": site_zone}

    class Conn(object):
        def cursor(self):
            return Cursor()

    namespace["get_db"] = lambda: Conn()
    namespace["_recorder"] = recorder
    return namespace


WEEK_9_5 = {
    "monday": {"open": True, "start": "09:00", "end": "17:00"},
    "tuesday": {"open": True, "start": "09:00", "end": "17:00"},
    "wednesday": {"open": True, "start": "09:00", "end": "17:00"},
    "thursday": {"open": True, "start": "09:00", "end": "17:00"},
    "friday": {"open": True, "start": "09:00", "end": "17:00"},
    "saturday": {"open": False, "start": "", "end": ""},
    "sunday": {"open": False, "start": "", "end": ""},
}
# What the office-policy screen posts: no `regional`, because the office policy
# contract in default-api refuses that key.
OFFICE_ROW = {"type": "weekly", "value": WEEK_9_5, "apply": True, "locked": False}
COMPANY_24 = {"type": "24_hours", "apply": True}

MONDAY_1400_UTC = datetime.datetime(2026, 6, 15, 14, 0, tzinfo=datetime.timezone.utc)
MONDAY_0300_UTC = datetime.datetime(2026, 6, 15, 3, 0, tzinfo=datetime.timezone.utc)

results = []


def check(name, condition):
    results.append((name, bool(condition)))
    print("    %s  %s" % ("PASS" if condition else "FAIL", name))


def run(path, label, patched):
    print("\n  [%s] %s" % (label, path))

    # 1. The office row exists and carries a weekly schedule but no clock.
    ns = load(path, COMPANY_24, OFFICE_ROW, None, "America/New_York")
    hours = ns["effective_operational_hours"]("db", "c1", "office-with-a-row")
    if patched:
        hours = hours[0] if isinstance(hours, tuple) else hours
    state_night = ns["business_hours_state"](hours, MONDAY_0300_UTC)
    state_day = ns["business_hours_state"](hours, MONDAY_1400_UTC)
    if patched:
        check("an office schedule closes a 3am call", state_night == ns["OPERATIONAL_HOURS_CLOSED"])
        check("the same office is open at 10am local", state_day == ns["OPERATIONAL_HOURS_OPEN"])
    else:
        check("BEFORE: the office schedule cannot be judged at all (no clock)",
              state_night == ns["OPERATIONAL_HOURS_UNKNOWN"] and
              state_day == ns["OPERATIONAL_HOURS_UNKNOWN"])
    check("the resolver logged its decision", ns["_recorder"].count("operational-hours policy resolved") == 1)
    check("the resolved source is the office", ns["_recorder"].last("operational-hours policy resolved")["source"] == "office")

    # 2. CONTROL: an office with no policy row must resolve to the company.
    ns2 = load(path, COMPANY_24, OFFICE_ROW, None, "America/New_York")
    hours2 = ns2["effective_operational_hours"]("db", "c1", "office-with-no-row")
    if patched:
        hours2 = hours2[0] if isinstance(hours2, tuple) else hours2
    check("CONTROL office with no row falls to the company, open at 3am",
          ns2["business_hours_state"](hours2, MONDAY_0300_UTC) == ns2["OPERATIONAL_HOURS_OPEN"])
    check("CONTROL the source says company",
          ns2["_recorder"].last("operational-hours policy resolved")["source"] == "company")

    # 3. CONTROL: an office row that carries its own clock must keep it.
    own_clock = dict(OFFICE_ROW)
    own_clock["regional"] = {"timezone": {"value": "Asia/Kolkata", "label": "Asia/Kolkata"}}
    ns3 = load(path, COMPANY_24, own_clock, None, "America/New_York")
    hours3 = ns3["effective_operational_hours"]("db", "c1", "office-with-a-row")
    if patched:
        hours3 = hours3[0] if isinstance(hours3, tuple) else hours3
        check("CONTROL a saved clock is not overwritten by the location one",
              hours3["regional"]["timezone"]["value"] == "Asia/Kolkata")
        # 14:00 UTC is 19:30 in Kolkata, outside 09:00-17:00.
        check("CONTROL the saved clock is the one used",
              ns3["business_hours_state"](hours3, MONDAY_1400_UTC) == ns3["OPERATIONAL_HOURS_CLOSED"])

    # 4. CONTROL: a person's own hours still win over the office.
    ns4 = load(path, COMPANY_24, OFFICE_ROW, {"type": "24_hours", "apply": True}, "America/New_York")
    hours4 = ns4["effective_operational_hours"]("db", "c1", "office-with-a-row", extension="101")
    if patched:
        hours4 = hours4[0] if isinstance(hours4, tuple) else hours4
    check("CONTROL the person beats the office when neither is locked",
          ns4["_recorder"].last("operational-hours policy resolved")["source"] == "user" and
          ns4["business_hours_state"](hours4, MONDAY_0300_UTC) == ns4["OPERATIONAL_HOURS_OPEN"])

    # 5. CONTROL: an office with nothing applied changes nothing.
    ns5 = load(path, COMPANY_24, {"type": "weekly", "value": WEEK_9_5}, None, "America/New_York")
    hours5 = ns5["effective_operational_hours"]("db", "c1", "office-with-a-row")
    if patched:
        hours5 = hours5[0] if isinstance(hours5, tuple) else hours5
    check("CONTROL an office row with apply off does not close anything",
          ns5["business_hours_state"](hours5, MONDAY_0300_UTC) == ns5["OPERATIONAL_HOURS_OPEN"])


def main():
    # Default to the byte-identical rescued copy in this repo, not to the LIVE
    # path. A test that points at /opt/fs-xml-api-1.2.5 by default is one
    # `--apply` typo away from being run against the switch itself.
    _rescued = os.path.normpath(os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "..", "..",
        "default-api", "rescued-dist-only-source", "fs-xml-api", "dialplan_service.py"))
    original = sys.argv[1] if len(sys.argv) > 1 else _rescued
    if not os.path.isfile(original):
        raise SystemExit("ABORT: not found: %s" % original)
    folder = tempfile.mkdtemp(prefix="c4-office-hours-")
    candidate = os.path.join(folder, "dialplan_service.py")
    with io.open(original, "r", encoding="utf-8") as fh:
        source = fh.read()
    with io.open(candidate, "w", encoding="utf-8") as fh:
        fh.write(source)

    run(candidate, "BEFORE the patch", patched="MCM_C4_OFFICE_HOURS" in source)
    if "MCM_C4_OFFICE_HOURS" not in source:
        subprocess.check_call([sys.executable, PATCHER, candidate, "--apply"],
                              stdout=subprocess.DEVNULL)
        run(candidate, "AFTER the patch", patched=True)

    failed = len([1 for _, ok in results if not ok])
    print("\n  %d passed, %d failed" % (len(results) - failed, failed))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
