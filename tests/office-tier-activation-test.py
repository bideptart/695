#!/usr/bin/env python3
"""What changes, and what must NOT, when the Location tier is allowed to act.

HOW THIS TEST AVOIDS LYING TO ITSELF
  It reimplements nothing. It extracts the REAL function bodies out of
  dialplan_service.py with `ast` - site_policy_section, resolve_policy_node,
  effective_policy_node, _rule_flags, _recording_mode, _masking_of,
  company_recording_policy, effective_recording_policy, business_hours_state,
  display_number_caller_id and their helpers - and runs them. Only the things
  that touch MySQL or the journal are stubbed: get_db(), company_section(),
  user_policy_record(), company_owns_did() and log().

  It runs every case TWICE, once against the original file and once against
  the patched one, and it reports the UNCHANGED cases as loudly as the changed
  ones. The unchanged cases are the blast-radius proof, and they are most of
  the platform.

  The company shapes are not invented. All 13 of them were read off
  104.194.8.181 on 20 Sep 2026 by reading `recording` out of every tenant's
  company_settings, falling back to the "Company Default" user_template row
  exactly as company_section() does. Together they account for all 83 live
  tenants; the count beside each one is how many tenants have that shape.

USAGE
  office-tier-activation-test.py ORIGINAL.py PATCHED.py
"""
import ast
import datetime
import json
import re
import sys
import time

try:
    from zoneinfo import ZoneInfo
except Exception:                                    # pragma: no cover
    ZoneInfo = None

WANT = [
    "_as_object", "_mysql_error_code", "_rule_flags", "_masking_of",
    "_recording_mode", "_parse_hhmm", "_one_date", "_holiday_dates",
    "business_hours_state", "site_policy_section", "resolve_policy_node",
    "effective_policy_node", "company_recording_policy",
    "effective_recording_policy", "display_number_caller_id",
]


# ---------------------------------------------------------------------------
# Extraction
# ---------------------------------------------------------------------------

def function_source(path, name):
    """The exact bytes of one function, so 'untouched' can be asserted."""
    text = open(path, encoding="utf-8").read()
    src = text.splitlines(keepends=True)
    for node in ast.parse(text).body:
        if isinstance(node, ast.FunctionDef) and node.name == name:
            return "".join(src[node.lineno - 1:node.end_lineno])
    raise SystemExit("ABORT: %s not found in %s" % (name, path))


class Cursor:
    """A DictCursor that answers only the columns the SQL actually selects.

    That distinction is the whole point of FIX A: the original query selects
    `p.settings` alone, so `row.get("timezone")` is absent there and present in
    the patched one. A stub that always returned the timezone would hide the
    defect instead of proving it.
    """

    def __init__(self, world):
        self.world = world
        self.row = None

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def execute(self, sql, params=()):
        cols = {"settings": self.world.get("office_settings")}
        if "s.timezone" in sql:
            cols["timezone"] = self.world.get("site_timezone")
        self.row = None if self.world.get("office_settings") is None else cols

    def fetchone(self):
        return self.row


class Conn:
    def __init__(self, world):
        self.world = world

    def cursor(self):
        return Cursor(self.world)


def load(path, company_nodes=None, office_settings=None, site_timezone=None,
         person_settings=None, owned_numbers=()):
    """Run the real functions out of `path` against one stubbed world."""
    text = open(path, encoding="utf-8").read()
    tree = ast.parse(text)
    src = text.splitlines(keepends=True)
    world = {"office_settings": office_settings, "site_timezone": site_timezone}
    company_nodes = company_nodes or {}
    ns = {
        "time": time, "json": json, "re": re, "datetime": datetime,
        "ZoneInfo": ZoneInfo,
        "DEFAULT_RECORDING_MODE": "off",
        "DISPLAY_NUMBER_TYPES": ("R", "P", "E", "S"),
        "MYSQL_NO_SUCH_TABLE": 1146,
        "OPERATIONAL_HOURS_OPEN": "open",
        "OPERATIONAL_HOURS_CLOSED": "closed",
        "OPERATIONAL_HOURS_UNKNOWN": "unknown",
        "_HOURS_DAYS": ["monday", "tuesday", "wednesday", "thursday",
                        "friday", "saturday", "sunday"],
        "CALLING_RULES_CACHE_SECONDS": 0,      # never serve a cached answer
        "OFFICE_POLICY_SECTIONS": ("voicemail_pin", "recording", "transcription",
                                   "ai_call_monitoring", "display_number",
                                   "operational_hours"),
        "_site_policy_cache": {}, "_site_policy_time": {},
        "_recording_cache": {}, "_recording_cache_time": {},
        "_effective_recording_cache": {}, "_effective_recording_time": {},
        "_display_number_cache": {}, "_display_number_time": {},
        "_company_settings_missing": {},
        "log": lambda *a, **k: None,
        "get_db": lambda: Conn(world),
        "company_section": lambda db, section: company_nodes.get(section),
        "company_owns_did": lambda c, n: n in owned_numbers,
        "user_policy_record": lambda c, user_uuid=None, extension=None: (
            {"uuid": "u1", "site_uuid": "s1", "settings": person_settings}
            if person_settings is not None else None),
    }
    found = set()
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name in WANT:
            exec("".join(src[node.lineno - 1:node.end_lineno]), ns)
            found.add(node.name)
    missing = set(WANT) - found
    if missing:
        raise SystemExit("ABORT: could not extract %s from %s" % (sorted(missing), path))
    return ns


# ---------------------------------------------------------------------------
# Real shapes, read off 104.194.8.181 on 20 Sep 2026
# ---------------------------------------------------------------------------

def rec(**kw):
    """One company recording node in the shape the estate actually stores."""
    node = {}
    for flag in ("apply", "locked", "override"):
        if flag in kw:
            node[flag] = kw[flag]
    node["automatic"] = {"label": kw.get("label", "All"),
                         "value": kw.get("value", ""),
                         "enabled": kw.get("enabled", False)}
    node["on_demand"] = {"enabled": False}
    return node


# (tenants with this shape, name, node) - all 83 live tenants are here.
COMPANY_SHAPES = [
    (53, "no recording node at all", None),
    (11, "off, no flags", rec(enabled=False, value="incoming")),
    (6, "ON all, NO flags", rec(enabled=True, value="all")),
    (3, "off, empty value, no flags", rec(enabled=False, value="")),
    (2, "ON all, applied+locked", rec(apply=True, locked=True, override=True, enabled=True, value="all")),
    (1, "ON all, override:false only", rec(override=False, enabled=True, value="all")),
    (1, "ON incoming, applied+locked", rec(apply=True, locked=True, override=True, enabled=True, value="incoming")),
    (1, "ON all, apply:false locked:false", rec(apply=False, locked=False, override=False, enabled=True, value="all")),
    (1, "off, apply:false locked:true", rec(apply=False, locked=True, override=False, enabled=False, value="")),
    (1, "off, apply:false locked:false", rec(apply=False, locked=False, override=False, enabled=False, value="")),
    (1, "off incoming, applied+locked", rec(apply=True, locked=True, override=True, enabled=False, value="incoming")),
    (1, "off incoming, apply:false locked:false", rec(apply=False, locked=False, override=False, enabled=False, value="incoming")),
    (1, "off incoming, apply:false locked:true", rec(apply=False, locked=True, override=False, enabled=False, value="incoming")),
]

PERSON_OFF = {"recording": {"automatic": {"value": "all", "enabled": False}}}
PERSON_ON = {"recording": {"automatic": {"value": "all", "enabled": True}}}
PERSON_NO_NODE = {"role": {"label": "ADMIN"}}     # 12 of 139 live people
NO_PERSON_ROW = None                              # a queue or IVR leg: no person at all

PEOPLE = [
    ("person recording OFF", PERSON_OFF),
    ("person recording ON", PERSON_ON),
    ("person has no recording node", PERSON_NO_NODE),
    ("no person at all (queue/IVR leg)", NO_PERSON_ROW),
]

# What the live Office Policy screen can actually save. It refuses to create a
# row unless apply or locked is ticked (office-policy.tsx:227), so "lock only"
# is a real, reachable shape and "no flags at all" is not.
OFFICES = [
    ("no office row (all 98 locations today)", None),
    ("office row, LOCK ONLY", {"apply": False, "locked": True}),
    ("office row, APPLIED, recording off", {"apply": True, "locked": False,
                                            "automatic": {"value": "all", "enabled": False}}),
    ("office row, APPLIED, recording all", {"apply": True, "locked": False,
                                            "automatic": {"value": "all", "enabled": True}}),
]


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    original, patched = sys.argv[1], sys.argv[2]

    failures = []
    print("=" * 78)
    print("ORIGINAL  %s" % original)
    print("PATCHED   %s" % patched)
    print("=" * 78)

    # ---------------------------------------------------------------- 1 ----
    print("\n1. THE UNTOUCHED FUNCTIONS - byte-identical source in both files")
    print("-" * 78)
    for name in ("resolve_policy_node", "_rule_flags", "_masking_of",
                 "_recording_mode", "company_recording_policy",
                 "effective_policy_node", "business_hours_state",
                 "display_number_caller_id"):
        same = function_source(original, name) == function_source(patched, name)
        print("   %-28s %s" % (name, "IDENTICAL" if same else "*** CHANGED ***"))
        if not same:
            failures.append("%s was edited and should not have been" % name)

    # ---------------------------------------------------------------- 2 ----
    print("\n2. RECORDING - every company shape on the platform, every person")
    print("   shape, every office row the screen can save.")
    print("-" * 78)
    unchanged = changed = 0
    today_rows = 0
    for office_label, office in OFFICES:
        print("\n   %s" % office_label)
        for tenants, cname, cnode in COMPANY_SHAPES:
            for pname, person in PEOPLE:
                args = dict(company_nodes={"recording": cnode},
                            office_settings=office, person_settings=person)
                before = load(original, **args)["effective_recording_policy"](
                    "db", "c1", "s1", extension="100")
                after = load(patched, **args)["effective_recording_policy"](
                    "db", "c1", "s1", extension="100")
                if before == after:
                    unchanged += 1
                    if office is None:
                        today_rows += 1
                    continue
                changed += 1
                print("      CHANGES  %-2dx %-38s | %-33s %s -> %s"
                      % (tenants, cname, pname, before, after))
                if office is None:
                    failures.append(
                        "a call with NO office row changed: %s / %s" % (cname, pname))
    print("\n   %d combinations byte-identical, %d changed." % (unchanged, changed))
    print("   %d of the identical ones have NO office row - that is every call on" % today_rows)
    print("   the platform today, because site_policy_sections holds 0 rows.")

    # ---------------------------------------------------------------- 3 ----
    print("\n3. THE REGRESSION THIS PATCH EXISTS TO PREVENT")
    print("   A lock-only office row, saved by an admin who ticked only 'lock'.")
    print("-" * 78)
    at_risk = 0
    for tenants, cname, cnode in COMPANY_SHAPES:
        args_no = dict(company_nodes={"recording": cnode}, office_settings=None,
                       person_settings=PERSON_NO_NODE)
        args_lock = dict(args_no, office_settings={"apply": False, "locked": True})
        today = load(original, **args_no)["effective_recording_policy"]("db", "c1", "s1", extension="100")
        old_after = load(original, **args_lock)["effective_recording_policy"]("db", "c1", "s1", extension="100")
        new_after = load(patched, **args_lock)["effective_recording_policy"]("db", "c1", "s1", extension="100")
        if today == old_after:
            continue
        at_risk += tenants
        ok = new_after == today
        print("      %-2dx %-40s today=%-4s before-fix=%-4s after-fix=%-4s %s"
              % (tenants, cname, today, old_after, new_after, "OK" if ok else "*** STILL BROKEN ***"))
        if not ok:
            failures.append("lock-only office row still changes %s" % cname)
    print("\n   %d of 83 tenants would have lost recording on the first lock-only" % at_risk)
    print("   office row. After the patch, none of them do.")
    if at_risk != 8:
        failures.append("expected 8 tenants at risk, measured %d" % at_risk)

    # ---------------------------------------------------------------- 4 ----
    print("\n4. THE OFFICE CLOCK - can a location's own business hours shut a call?")
    print("-" * 78)
    # A Monday 09:00-17:00 schedule, saved exactly as the API contract allows:
    # type, value, holidays, closed_hour_action, apply/locked. No `regional`,
    # because policyRegistry.js rejects it and office-policy.tsx strips it.
    OFFICE_HOURS = {
        "apply": True, "locked": False, "type": "weekly",
        "value": {"monday": {"open": True, "start": "09:00", "end": "17:00"},
                  "tuesday": {"open": True, "start": "09:00", "end": "17:00"},
                  "wednesday": {"open": True, "start": "09:00", "end": "17:00"},
                  "thursday": {"open": True, "start": "09:00", "end": "17:00"},
                  "friday": {"open": True, "start": "09:00", "end": "17:00"},
                  "saturday": {"open": False, "start": "", "end": ""},
                  "sunday": {"open": False, "start": "", "end": ""}},
    }
    # 02:00 UTC on a Monday is 07:30 in Asia/Kolkata - before the office opens.
    MONDAY_EARLY = datetime.datetime(2026, 9, 21, 2, 0, tzinfo=datetime.timezone.utc)
    # 06:00 UTC the same day is 11:30 Asia/Kolkata - open.
    MONDAY_MID = datetime.datetime(2026, 9, 21, 6, 0, tzinfo=datetime.timezone.utc)

    for when, label in ((MONDAY_EARLY, "07:30 Asia/Kolkata, office shut"),
                        (MONDAY_MID, "11:30 Asia/Kolkata, office open")):
        row = []
        for path in (original, patched):
            ns = load(path, office_settings=OFFICE_HOURS, site_timezone="Asia/Kolkata")
            node = ns["site_policy_section"]("c1", "s1", "operational_hours")
            row.append(ns["business_hours_state"](node, now_utc=when))
        print("      %-34s before=%-8s after=%s" % (label, row[0], row[1]))
        if row[0] != "unknown":
            failures.append("the unpatched office clock was expected to be unknown")
    ns = load(patched, office_settings=OFFICE_HOURS, site_timezone="Asia/Kolkata")
    node = ns["site_policy_section"]("c1", "s1", "operational_hours")
    if ns["business_hours_state"](node, now_utc=MONDAY_EARLY) != "closed":
        failures.append("a patched office schedule still cannot shut a call")
    if ns["business_hours_state"](node, now_utc=MONDAY_MID) != "open":
        failures.append("a patched office schedule is not open during its hours")

    print("\n      CONTROL - a location with no timezone stored:")
    for path in (original, patched):
        ns = load(path, office_settings=OFFICE_HOURS, site_timezone=None)
        node = ns["site_policy_section"]("c1", "s1", "operational_hours")
        state = ns["business_hours_state"](node, now_utc=MONDAY_EARLY)
        print("         %-40s %s" % ("unknown, and it must stay unknown", state))
        if state != "unknown":
            failures.append("a location with no timezone stopped answering unknown")

    print("      CONTROL - an office node that carries its own regional block")
    print("                keeps it, and is not overwritten:")
    OWN_TZ = dict(OFFICE_HOURS, regional={"timezone": {"value": "America/New_York"}})
    ns = load(patched, office_settings=OWN_TZ, site_timezone="Asia/Kolkata")
    node = ns["site_policy_section"]("c1", "s1", "operational_hours")
    kept = node["regional"]["timezone"]["value"]
    print("         %-40s %s" % ("timezone on the node", kept))
    if kept != "America/New_York":
        failures.append("the patch overwrote a timezone the node already carried")

    print("      CONTROL - a non-hours section gets no regional key at all:")
    for section in ("recording", "display_number", "voicemail_pin"):
        ns = load(patched, office_settings={"apply": True}, site_timezone="Asia/Kolkata")
        node = ns["site_policy_section"]("c1", "s1", section)
        has = "regional" in node
        print("         %-40s %s" % (section, "regional injected" if has else "untouched"))
        if has:
            failures.append("%s acquired a regional key" % section)

    # ---------------------------------------------------------------- 5 ----
    print("\n5. DISPLAY NUMBER - deliberately not edited. Every answer must match.")
    print("-" * 78)
    MASK = {"masking": {"type": "R", "value": "12135103420"}}
    dn_cases = 0
    for cflags in ({}, {"apply": True}, {"apply": True, "locked": True},
                   {"override": True}, {"override": False},
                   {"apply": False, "locked": False}):
        for cmask in (None, dict(MASK, **cflags)):
            for pmask in (None, {"display_number": {"masking": {"type": "R", "value": "12135103421"}}}):
                for office in (None, {"apply": False, "locked": True}, {"apply": True}):
                    args = dict(company_nodes={"display_number": cmask},
                                office_settings=office, person_settings=pmask,
                                owned_numbers=("+12135103420", "12135103420",
                                               "+12135103421", "12135103421"))
                    b = load(original, **args)["display_number_caller_id"](
                        "db", "c1", "u1", "s1", "+15550000000")
                    a = load(patched, **args)["display_number_caller_id"](
                        "db", "c1", "u1", "s1", "+15550000000")
                    dn_cases += 1
                    if a != b:
                        failures.append("display number changed: %s / %s / %s -> %s vs %s"
                                        % (cflags, pmask, office, b, a))
    print("   %d display-number combinations, all byte-identical." % dn_cases)

    # ---------------------------------------------------------------- 6 ----
    print("\n6. THE OFFICE LOCK - does a location's lock outrank the person,")
    print("   and is it read-only rather than an overwrite?")
    print("-" * 78)
    ns = load(patched)
    resolve = ns["resolve_policy_node"]
    COMPANY = {"apply": True, "automatic": {"value": "incoming", "enabled": True}}
    OFFICE = {"apply": True, "locked": True, "automatic": {"value": "all", "enabled": True}}
    PERSON = {"automatic": {"value": "all", "enabled": False}}
    lock_cases = [
        ("office applied + locked, person has a value",
         COMPANY, OFFICE, PERSON, "office", "office"),
        ("office applied, NOT locked, person has a value",
         COMPANY, dict(OFFICE, locked=False), PERSON, "user", None),
        ("office LOCK ONLY, person has a value - read-only, not overwritten",
         dict(COMPANY, apply=False), {"apply": False, "locked": True}, PERSON, "user", "office"),
        ("office LOCK ONLY, person has nothing - nothing to preserve",
         dict(COMPANY, apply=False), {"apply": False, "locked": True}, None, "none", "office"),
        ("company locked beats an applied office rule",
         dict(COMPANY, locked=True), OFFICE, PERSON, "company", "company"),
    ]
    for label, c, o, u, want_source, want_lock in lock_cases:
        value, source, locked_by = resolve(c, o, u)
        ok = source == want_source and locked_by == want_lock
        print("      %-62s source=%-8s locked_by=%-8s %s"
              % (label, source, locked_by, "OK" if ok else "*** WRONG ***"))
        if not ok:
            failures.append("office lock case wrong: %s" % label)
    print("\n      The office tier already has a real lock, implemented exactly like")
    print("      the company's, and a lock without apply keeps the person's stored")
    print("      value rather than replacing it. Nothing here was changed.")

    print("\n" + "=" * 78)
    if failures:
        print("FAILED - %d problem(s):" % len(failures))
        for f in failures:
            print("   * %s" % f)
        return 1
    print("PASSED - every assertion held.")
    print("Nothing was deployed, no call was placed and no live file was touched.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
