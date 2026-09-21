#!/usr/bin/env python3
"""Runs routing_options.py against the REAL business_hours_state out of the
live dialplan, so the switch's clock rules and this module's decision are
proved together rather than separately.

    python3 test_routing_options.py [/path/to/dialplan_service.py]
"""
import ast
import datetime
import io
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import routing_options as ro  # noqa: E402

try:
    from zoneinfo import ZoneInfo
except ImportError:
    ZoneInfo = None

WANTED = ["_as_object", "_parse_hhmm", "_one_date", "_holiday_dates", "business_hours_state"]
CONSTANTS = ["OPERATIONAL_HOURS_OPEN", "OPERATIONAL_HOURS_CLOSED",
             "OPERATIONAL_HOURS_UNKNOWN", "_HOURS_DAYS", "HOLIDAY_RANGE_LIMIT_DAYS"]

results = []


def check(name, condition):
    results.append((name, bool(condition)))
    print("    %s  %s" % ("PASS" if condition else "FAIL", name))


def load_switch_clock(path):
    with io.open(path, "r", encoding="utf-8") as fh:
        tree = ast.parse(fh.read())
    ns = {"datetime": datetime, "ZoneInfo": ZoneInfo, "re": __import__("re"),
          "json": __import__("json"), "log": lambda *a, **k: None}
    for node in tree.body:
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name) and target.id in CONSTANTS:
                    exec(compile(ast.Module([node], []), path, "exec"), ns)
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name in WANTED:
            exec(compile(ast.Module([node], []), path, "exec"), ns)
    return ns


WEEK_9_5 = dict((d, {"open": True, "start": "09:00", "end": "17:00"})
                for d in ("monday", "tuesday", "wednesday", "thursday", "friday"))
WEEK_9_5["saturday"] = {"open": False, "start": "", "end": ""}
WEEK_9_5["sunday"] = {"open": False, "start": "", "end": ""}

NY_HOURS = {"type": "weekly", "value": WEEK_9_5,
            "regional": {"timezone": {"value": "America/New_York"}}, "holidays": []}
XMAS = {"title": "Christmas", "from": "2026-12-25", "to": "2026-12-25"}

OPS = {"first_action": "RING_OPERATORS", "operators": ["101", {"value": "102"}, None, ""],
       "ring_strategy": "round_robin",
       "fallback": {"type": "VOICEMAIL", "value": "900", "label": "Night mailbox"}}
MENU = {"first_action": "MENU",
        "menu": {"type": "IVR", "value": "ivr-uuid", "label": "Daytime menu"},
        "fallback": {"type": "HANGUP", "value": "HANGUP"}}
ROUTING = {"open": MENU, "closed": OPS}

MON_1400Z = datetime.datetime(2026, 6, 15, 14, 0, tzinfo=datetime.timezone.utc)
MON_0300Z = datetime.datetime(2026, 6, 15, 3, 0, tzinfo=datetime.timezone.utc)
XMAS_1400Z = datetime.datetime(2026, 12, 25, 14, 0, tzinfo=datetime.timezone.utc)


def main():
    # Default to the byte-identical rescued copy in this repo, not to the LIVE
    # path. A test that points at /opt/fs-xml-api-1.2.5 by default is one
    # `--apply` typo away from being run against the switch itself.
    _rescued = os.path.normpath(os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "..", "..",
        "default-api", "rescued-dist-only-source", "fs-xml-api", "dialplan_service.py"))
    path = sys.argv[1] if len(sys.argv) > 1 else _rescued
    if not os.path.isfile(path):
        raise SystemExit("ABORT: not found: %s" % path)
    ns = load_switch_clock(path)
    state_of = ns["business_hours_state"]
    holidays_of = ns["_holiday_dates"]

    def at(when):
        return lambda hours: state_of(hours, when)

    def holiday_at(when):
        def finder(hours):
            exact, yearly, _ = holidays_of(ns["_as_object"](hours).get("holidays"))
            local = when.date()
            return XMAS if (local in exact or (local.month, local.day) in yearly) else None
        return finder

    # Reading the stored field
    check("nothing stored reads as nothing", ro.read_routing_options(None) is None
          and ro.read_routing_options({}) is None
          and ro.read_routing_options({"open": {}, "closed": {}}) is None)
    check("operators accept both saved shapes",
          ro.read_configuration(OPS)["operators"] == ["101", "102"])
    check("a menu with no menu and no fallback is nothing",
          ro.read_configuration({"first_action": "MENU"}) is None)
    check("ring strategy defaults to ring_all",
          ro.read_configuration({"operators": ["1"]})["ring_strategy"] == "ring_all")
    check("holidays select closed unless told otherwise",
          ro.read_routing_options({"closed": OPS})["holidays_follow"] == "closed"
          and ro.read_routing_options({"closed": OPS, "holidays_follow": "open"})["holidays_follow"] == "open")

    # The decision, against the switch's own clock
    state, reason, config, kw = ro.resolve_routing(
        "contact_centre", "q1", NY_HOURS, ROUTING, at(MON_1400Z), holiday_at(MON_1400Z))
    check("inside hours takes the open configuration",
          state == "open" and reason == "hours" and config["first_action"] == "MENU")

    state, reason, config, kw = ro.resolve_routing(
        "contact_centre", "q1", NY_HOURS, ROUTING, at(MON_0300Z), holiday_at(MON_0300Z))
    check("outside hours takes the closed configuration",
          state == "closed" and reason == "hours" and config["operators"] == ["101", "102"])
    check("the two calls reach two different destinations",
          config["fallback"]["value"] == "900")
    check("the log line names object, state and reason",
          ro.log_line("contact_centre", "q1", state, reason)
          == "routing-config resolved object=contact_centre:q1 state=closed reason=hours")

    holiday_hours = dict(NY_HOURS, holidays=[XMAS])
    state, reason, config, kw = ro.resolve_routing(
        "office", "s1", holiday_hours, ROUTING, at(XMAS_1400Z), holiday_at(XMAS_1400Z))
    check("a holiday selects the closed configuration at midday",
          state == "closed" and reason == "holiday")

    state, reason, config, kw = ro.resolve_routing(
        "office", "s1", holiday_hours, dict(ROUTING, holidays_follow="open"),
        at(XMAS_1400Z), holiday_at(XMAS_1400Z))
    check("holidays_follow open keeps the open configuration",
          state == "open" and reason == "holiday")

    state, reason, config, kw = ro.resolve_routing(
        "department", "g1", NY_HOURS, ROUTING, at(MON_1400Z), holiday_at(MON_1400Z),
        override="closed")
    check("an override beats the clock", state == "closed" and reason == "override")

    # Backward compatibility, the whole point
    state, reason, config, kw = ro.resolve_routing(
        "department", "g1", NY_HOURS, None, at(MON_0300Z), holiday_at(MON_0300Z))
    check("CONTROL an object with no routing options gets no configuration",
          state == "closed" and config is None and kw["configured"] is False)

    state, reason, config, kw = ro.resolve_routing(
        "department", "g1", NY_HOURS, {"open": MENU}, at(MON_0300Z), holiday_at(MON_0300Z))
    check("CONTROL an empty closed half gets no configuration",
          state == "closed" and config is None)

    state, reason, config, kw = ro.resolve_routing(
        "office", "s1", {}, ROUTING, at(MON_0300Z), holiday_at(MON_0300Z))
    check("CONTROL no hours set resolves open, never closed",
          state == "open" and reason == "hours")

    state, reason, config, kw = ro.resolve_routing(
        "office", "s1", {"type": "weekly", "value": WEEK_9_5}, ROUTING,
        at(MON_0300Z), holiday_at(MON_0300Z))
    check("CONTROL a weekly schedule with no clock is unknown, and unknown never diverts",
          state == "open")

    def exploding(_hours):
        raise ValueError("the clock blew up")

    state, reason, config, kw = ro.resolve_routing(
        "office", "s1", NY_HOURS, ROUTING, exploding, holiday_at(MON_0300Z))
    check("CONTROL a clock that throws leaves the call open", state == "open")

    failed = len([1 for _, ok in results if not ok])
    print("\n  %d passed, %d failed" % (len(results) - failed, failed))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
