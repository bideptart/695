#!/usr/bin/env python3
"""C13 generator: run the REAL build_inbound_dialplan, before and after the patch.

This imports `dialplan_service.py` itself - not a reconstruction of it - with a
stub layer in place of the database, and calls `build_inbound_dialplan` for all
five route types a number can carry, in all four states.

Two things are asserted, and the second is the one that matters most:

  (a) with a routing configuration saved, the destination the generator produces
      OUTSIDE the hours differs from the one it produces INSIDE them, and a
      holiday produces the closed one at midday;
  (b) with NO routing configuration saved, the XML the patched generator
      produces is byte-for-byte IDENTICAL to the XML the unpatched generator
      produces from the same fixture. That is the regression control, and it is
      valid whatever the stubs do, because both runs use the same stubs.

    python3 test_generator_routing_options.py [/path/to/dialplan_service.py]
"""
import datetime
import importlib.util
import io
import os
import shutil
import subprocess
import sys
import tempfile
import types

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
from fixtures_real_shapes import (  # noqa: E402
    OFFICE_ROW_REAL_SHAPE,
    OFFICE_TIMEZONE_REAL,
    REAL_OBJECTS,
)

PATCHER = os.path.join(HERE, "patch_routing_options.py")
C4_PATCHER = os.path.normpath(os.path.join(
    HERE, "..", "c4-office-hours-resolved", "patch_office_hours_resolved.py"))
RESCUED = os.path.normpath(os.path.join(
    HERE, "..", "..", "default-api", "rescued-dist-only-source", "fs-xml-api"))

results = []


def check(name, condition, detail=""):
    results.append((name, bool(condition)))
    print("    %s  %s%s" % ("PASS" if condition else "FAIL", name,
                            "" if condition else ("  <- " + detail)))


# ---------------------------------------------------------------- fixtures --
WEEK_9_5 = dict((d, {"open": True, "start": "09:00", "end": "17:00"})
                for d in ("monday", "tuesday", "wednesday", "thursday", "friday"))
WEEK_9_5["saturday"] = {"open": False, "start": "", "end": ""}
WEEK_9_5["sunday"] = {"open": False, "start": "", "end": ""}

TZ = "America/New_York"
OPEN_HOURS = {"type": "weekly", "value": WEEK_9_5,
              "regional": {"timezone": {"value": TZ, "label": TZ}}, "holidays": []}


def hours_now(state):
    """A schedule that is open, shut, or shut because today is a holiday."""
    if state == "holiday":
        today = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
        return {"type": "24_hours",
                "regional": {"timezone": {"value": "UTC"}},
                "holidays": [{"title": "A holiday", "from": today, "to": today}]}
    if state == "open":
        return {"type": "24_hours", "regional": {"timezone": {"value": "UTC"}}, "holidays": []}
    # closed by hours: a weekly schedule with every day shut
    shut = dict((d, {"open": False, "start": "", "end": ""}) for d in WEEK_9_5)
    return {"type": "weekly", "value": shut,
            "regional": {"timezone": {"value": "UTC"}}, "holidays": []}


ROUTING = {
    "open": {"first_action": "MENU",
             "menu": {"type": "IVR", "value": "daytime-menu-uuid", "label": "Daytime menu"},
             "fallback": {"type": "VOICEMAIL", "value": "500", "label": "Reception"}},
    "closed": {"first_action": "RING_OPERATORS",
               "operators": ["701", "702"],
               "ring_strategy": "round_robin",
               "fallback": {"type": "VOICEMAIL", "value": "900", "label": "Night mailbox"}},
    "holidays_follow": "closed",
}

ROUTE_TYPES = [
    ("EXTENSION", "101"),
    ("DEPARTMENT", "group-uuid"),
    ("QUEUE", "queue-id"),
    ("IVR", "ivr-uuid"),
    ("PHONE", "12135550100"),
]

DID_ROW = {
    "did_number": "12135551234",
    "site_uuid": "site-uuid",
    "owner_uuid": "owner-uuid",
    "company_uuid": "company-uuid",
}
PARAMS = {
    "Caller-Destination-Number": "12135551234",
    "Caller-Caller-ID-Number": "12135559999",
    "variable_sip_h_X-Domain": "acme.mycountrymobile.com",
}


def forward_actions_for(route_type, route_value):
    return {
        "call_handling": {"business_hours": {
            "type": route_type, "value": route_value,
            "name": "Fixture target", "extension": "600"}},
        "condition": {"operational_hours": {"type": "24_hours"}},
        "ring_strategy": "ring_all",
    }


# ------------------------------------------------------------------ loader --
def fake_pymysql():
    module = types.ModuleType("pymysql")

    def refuse(**_kw):
        raise RuntimeError("this test never opens a database")

    module.connect = refuse
    cursors = types.ModuleType("pymysql.cursors")
    cursors.DictCursor = object
    module.cursors = cursors
    return module, cursors


def load(path, name):
    mysql, cursors = fake_pymysql()
    sys.modules["pymysql"] = mysql
    sys.modules["pymysql.cursors"] = cursors
    if RESCUED not in sys.path:
        sys.path.insert(0, RESCUED)
    if HERE not in sys.path:
        sys.path.insert(0, HERE)
    folder = os.path.dirname(os.path.abspath(path))
    if folder not in sys.path:
        sys.path.insert(0, folder)
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def stub(module, hours, routing, group_routing=None, queue_routing=None,
         keep_c13_readers=False):
    """One deterministic answer for every reader the generator reaches.

    Both the patched and the unpatched module get exactly this, which is what
    makes the byte-identity comparison meaningful."""
    lines = []
    real_log = module.log
    module.log = lambda level, msg, **kw: lines.append((level, msg, kw))

    module.get_db = lambda: (_ for _ in ()).throw(RuntimeError("no database in this test"))
    module.campaign_callback_route = lambda *a, **k: None
    module.campaign_routing_in_force = lambda biz_hours, *a, **k: biz_hours
    module.blocked_caller_rule = lambda *a, **k: None
    module.blocked_caller_actions = lambda *a, **k: []
    module.geographic_route = lambda *a, **k: None
    module.limit_actions = lambda *a, **k: []
    module.company_licence_count = lambda *a, **k: 10
    module.company_ring_seconds = lambda *a, **k: 30
    module.company_on_demand_enabled = lambda *a, **k: False
    module.coaching_recording_mode = lambda *a, **k: "off"
    module.effective_recording_policy = lambda *a, **k: "off"
    module.should_record = lambda *a, **k: False
    module.recording_actions = lambda *a, **k: []
    module.ondemand_actions = lambda *a, **k: []
    module.call_audio_actions = lambda *a, **k: []
    module.person_greeting_actions = lambda *a, **k: []
    module.voicemail_limit_actions = lambda *a, **k: []
    module.person_bridge_legs = lambda company, ext, domain, **k: "user/%s" % ext
    module.desk_legs = lambda *a, **k: "desk"
    module.desk_logins = lambda *a, **k: []
    module.room_phone_by_extension = lambda *a, **k: None
    module.person_external_leg = lambda *a, **k: None
    module.person_record = lambda *a, **k: None
    module.person_switch_state = lambda *a, **k: None
    module.person_call_plan = lambda *a, **k: {
        "reroute": None, "rule": None, "ring_seconds": 30, "person_seconds": None,
        "after_ring": None, "after_ring_skipped": None, "endpoints": None}
    module.user_policy_record = lambda *a, **k: None
    module.queue_audio_actions = lambda *a, **k: ([], [])
    module.queue_closed_route = lambda *a, **k: ("", "")
    module.queue_member_ring_actions = lambda *a, **k: []
    module.fetch_greeting = lambda *a, **k: None
    module.ivr_operational_hours = lambda *a, **k: {}
    module.on_call_extensions = lambda *a, **k: set()
    module.get_outbound_provider = lambda *a, **k: None
    module.outbound_dialstring = lambda *a, **k: "sofia/gateway/x/%s" % a[0] if a else "sofia/x"
    module.format_outbound_number = lambda number, *a, **k: number
    module.department_record = lambda *a, **k: {
        "name": "Fixture group", "extension": "600", "extensions": ["601", "602"],
        "timeout": 20, "failover": None, "strategy": "ring_all", "call_waiting": True}
    module.department_bridge_target = lambda members, domain, strategy, *a, **k: "|".join(
        "user/%s" % m for m in members)

    # the hours the object keeps, and the policy row that carries routing_options
    module.company_operational_hours = lambda *a, **k: {}
    module.site_operational_hours = lambda *a, **k: {}
    module.number_operational_hours = lambda *a, **k: {}
    module.site_policy_section = lambda company, site, section: (
        dict(hours, routing_options=routing) if (routing and section == "operational_hours") else None)
    module.effective_operational_hours = lambda *a, **k: dict(hours)

    # keep_c13_readers leaves the real lookups in place, which is the only way
    # to test what they do when the database is down.
    if hasattr(module, "c13_group_options") and not keep_c13_readers:
        module.c13_group_options = lambda *a, **k: (dict(hours), module.read_routing_options(group_routing))
        module.c13_queue_options = lambda *a, **k: (dict(hours), module.read_routing_options(queue_routing))
    return lines, real_log


def generate(module, route_type, route_value):
    did_row = dict(DID_ROW, forward_call_actions=forward_actions_for(route_type, route_value))
    return module.build_inbound_dialplan(dict(PARAMS), did_row, "acme.mycountrymobile.com")


def destination_of(xml):
    """The part of the generated XML that says where the caller ended up."""
    import re
    bridges = re.findall(r'application="bridge" data="([^"]*)"', xml)
    ivrs = re.findall(r'application="ivr" data="([^"]*)"', xml)
    vms = re.findall(r'vm_target_extension=([^"]*)"', xml)
    name = re.findall(r'<context name="[^"]*">\s*<extension name="([^"]*)"', xml)
    return "|".join(bridges + ivrs + vms + name)


def main():
    original = sys.argv[1] if len(sys.argv) > 1 else os.path.join(RESCUED, "dialplan_service.py")
    if not os.path.isfile(original):
        raise SystemExit("ABORT: not found: %s" % original)
    folder = tempfile.mkdtemp(prefix="c13-generator-")
    plain = os.path.join(folder, "plain", "dialplan_service.py")
    c4only = os.path.join(folder, "c4only", "dialplan_service.py")
    patched = os.path.join(folder, "patched", "dialplan_service.py")
    for path in (plain, c4only, patched):
        os.makedirs(os.path.dirname(path))
        shutil.copy2(original, path)
    shutil.copy2(os.path.join(HERE, "routing_options.py"),
                 os.path.join(os.path.dirname(patched), "routing_options.py"))
    with io.open(original, "r", encoding="utf-8") as fh:
        if "MCM_C13_ROUTING_OPTIONS" in fh.read():
            raise SystemExit("ABORT: the source file is already patched; point this at a clean copy")
    # C4 goes on first - C13 refuses a dialplan without it, because the office
    # clock this patch judges holidays on is what C4 joins up.
    subprocess.check_call([sys.executable, C4_PATCHER, c4only, "--apply"],
                          stdout=subprocess.DEVNULL)
    subprocess.check_call([sys.executable, C4_PATCHER, patched, "--apply"],
                          stdout=subprocess.DEVNULL)
    subprocess.check_call([sys.executable, PATCHER, patched, "--apply"], stdout=subprocess.DEVNULL)

    # The ordering guard is part of the contract, so prove it here too.
    refused = subprocess.call([sys.executable, PATCHER, plain],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    check("C13 refuses a dialplan that has no C4 patch on it (exit 3)", refused == 3,
          "exit %d" % refused)

    # (b) the regression control, first, because it is the one that protects live calls
    print("\n  [no routing configuration saved - the output must not move]")
    for route_type, route_value in ROUTE_TYPES:
        before_mod = load(plain, "dp_plain_%s" % route_type)
        stub(before_mod, hours_now("closed"), None)
        before = generate(before_mod, route_type, route_value)

        after_mod = load(patched, "dp_patched_%s" % route_type)
        stub(after_mod, hours_now("closed"), None)
        after = generate(after_mod, route_type, route_value)

        check("%s with no configuration is byte-identical" % route_type,
              before == after,
              "%d vs %d bytes" % (len(before), len(after)))

    # (a) the destination actually moves
    print("\n  [a routing configuration saved - open, closed and holiday]")
    for route_type, route_value in ROUTE_TYPES:
        seen = {}
        for state in ("open", "closed", "holiday"):
            module = load(patched, "dp_%s_%s" % (route_type, state))
            lines, _real = stub(module, hours_now(state), ROUTING,
                                group_routing=ROUTING, queue_routing=ROUTING)
            xml = generate(module, route_type, route_value)
            seen[state] = destination_of(xml)
            decided = [kw for level, msg, kw in lines if msg == "routing-config resolved"]
            check("%s %s logs one decision line" % (route_type, state), len(decided) == 1,
                  "%d lines" % len(decided))
            if decided:
                expect_state = "open" if state == "open" else "closed"
                expect_reason = "holiday" if state == "holiday" else "hours"
                check("%s %s says state=%s reason=%s" % (route_type, state, expect_state, expect_reason),
                      decided[0].get("state") == expect_state and decided[0].get("reason") == expect_reason,
                      str(decided[0]))
        check("%s reaches a different destination open vs closed" % route_type,
              seen["open"] != seen["closed"], "open=%r closed=%r" % (seen["open"], seen["closed"]))
        check("%s treats a holiday exactly as closed" % route_type,
              seen["holiday"] == seen["closed"], "holiday=%r closed=%r" % (seen["holiday"], seen["closed"]))
        check("%s rings the configured operators when closed" % route_type,
              "701" in seen["closed"] and "702" in seen["closed"], seen["closed"])
        check("%s plays the configured menu when open" % route_type,
              "daytime-menu-uuid" in seen["open"], seen["open"])

    # a configuration with no fallback must still never end in silence
    print("\n  [a closed configuration with nothing in it]")
    empty_closed = {"open": ROUTING["open"],
                    "closed": {"first_action": "RING_OPERATORS", "operators": [],
                               "fallback": None}}
    module = load(patched, "dp_emptyclosed")
    lines, _real = stub(module, hours_now("closed"), empty_closed,
                        group_routing=empty_closed, queue_routing=empty_closed)
    xml = generate(module, "EXTENSION", "101")
    check("an empty closed half is read as nothing set, so the call runs as today",
          "daytime-menu-uuid" not in xml)
    check("and the caller is never dropped in silence",
          "save-voicemail.lua" in xml or "bridge" in xml, destination_of(xml))

    # ---- a number with no destination: its office, the default office, or today
    print("\n  [a number whose destination slot is empty, and one whose record is gone]")

    def unowned(module, office_has, default_has):
        """site_policy_section answers for one office only, so the three
        outcomes are distinguishable."""
        module.site_policy_section = lambda company, site, section: (
            dict(hours_now("closed"), routing_options=ROUTING)
            if section == "operational_hours" and (
                (office_has and site == "site-uuid") or
                (default_has and site == "default-site-uuid"))
            else None)
        module.effective_operational_hours = lambda *a, **k: hours_now("closed")
        module.c13_sites_default_column = lambda: ("is_default_office" if default_has else "")
        module.c13_default_site = lambda company: ("default-site-uuid" if default_has else "")

    def resolved_line(lines):
        hits = [kw.get("resolved") for level, msg, kw in lines if msg == "unowned-number fallback"]
        return hits[0] if hits else None

    for label, actions in (("empty slot", {"call_handling": {"business_hours": {"type": "", "value": ""}}}),
                           ("record gone", None)):
        # 1 the number's own office answers
        module = load(patched, "dp_unowned_office_%s" % label.replace(" ", "_"))
        lines, _r = stub(module, hours_now("closed"), None)
        unowned(module, office_has=True, default_has=False)
        did_row = dict(DID_ROW, forward_call_actions=actions)
        xml = module.build_inbound_dialplan(dict(PARAMS), did_row, "acme.mycountrymobile.com")
        check("%s: its own office answers" % label, resolved_line(lines) == "office:site-uuid",
              str(resolved_line(lines)))
        check("%s: and the caller reaches the office's closed configuration" % label,
              "701" in destination_of(xml) and "702" in destination_of(xml), destination_of(xml))

        # 2 the company's default office answers
        module = load(patched, "dp_unowned_default_%s" % label.replace(" ", "_"))
        lines, _r = stub(module, hours_now("closed"), None)
        unowned(module, office_has=False, default_has=True)
        did_row = dict(DID_ROW, forward_call_actions=actions)
        xml = module.build_inbound_dialplan(dict(PARAMS), did_row, "acme.mycountrymobile.com")
        check("%s: the company's default office answers" % label,
              resolved_line(lines) == "default-office:default-site-uuid", str(resolved_line(lines)))
        check("%s: and the caller reaches that office's configuration" % label,
              "701" in destination_of(xml), destination_of(xml))

        # 3 nothing configured anywhere - today's behaviour, byte for byte
        after_mod = load(patched, "dp_unowned_none_%s" % label.replace(" ", "_"))
        lines, _r = stub(after_mod, hours_now("closed"), None)
        unowned(after_mod, office_has=False, default_has=False)
        after = after_mod.build_inbound_dialplan(
            dict(PARAMS), dict(DID_ROW, forward_call_actions=actions), "acme.mycountrymobile.com")
        before_mod = load(plain, "dp_unowned_plain_%s" % label.replace(" ", "_"))
        stub(before_mod, hours_now("closed"), None)
        before = before_mod.build_inbound_dialplan(
            dict(PARAMS), dict(DID_ROW, forward_call_actions=actions), "acme.mycountrymobile.com")
        check("%s: nothing configured says so" % label, resolved_line(lines) == "none",
              str(resolved_line(lines)))
        check("%s: and the call is handled exactly as today, byte for byte" % label,
              before == after, "%d vs %d bytes" % (len(before), len(after)))
        check("%s: a default-office column that does not exist yet is not an error" % label,
              "Traceback" not in after)

    # the real column probe, not a stub of it: an unreachable or column-less
    # database must answer "no default office", never raise
    probe = load(patched, "dp_column_probe")
    stub(probe, hours_now("closed"), None)
    check("the default-office column probe survives a database it cannot read",
          probe.c13_sites_default_column() == "" and probe.c13_default_site("company-uuid") == "")

    # ---- C13-b.2: the REAL shapes, not shapes convenient to the patch --------
    # Two comparisons, because they answer different questions:
    #   C4-only  vs C4+C13 isolates what THIS patch changes;
    #   pristine vs C4+C13 is what a customer's call actually meets on deploy.
    print("\n  [real production shapes - the output must not move]")
    for label, hours in REAL_OBJECTS:
        for route_type, route_value in (("EXTENSION", "1000"), ("QUEUE", "queue-id"),
                                        ("DEPARTMENT", "group-uuid")):
            tag = "%s_%s" % (abs(hash(label)), route_type)

            plain_mod = load(plain, "dp_real_plain_%s" % tag)
            stub(plain_mod, hours, None)
            pristine = generate(plain_mod, route_type, route_value)

            c4_mod = load(c4only, "dp_real_c4_%s" % tag)
            stub(c4_mod, hours, None)
            after_c4 = generate(c4_mod, route_type, route_value)

            after_mod = load(patched, "dp_real_patched_%s" % tag)
            stub(after_mod, hours, None)
            after = generate(after_mod, route_type, route_value)

            check("%s / %s: C13 changes nothing (C4-only vs C4+C13)" % (label, route_type),
                  after_c4 == after, "%d vs %d bytes" % (len(after_c4), len(after)))
            check("%s / %s: and the whole deploy changes nothing vs today"
                  % (label, route_type),
                  pristine == after, "%d vs %d bytes" % (len(pristine), len(after)))

    # The control that gives those zeros meaning: the same harness on the same
    # real shapes DOES move the output once a configuration is saved. Without
    # this, byte-identity could simply mean the patch never ran.
    print("\n  [control: the same real shapes DO move once a configuration exists]")
    moved = 0
    for label, hours in REAL_OBJECTS:
        shut = dict(hours, type="weekly",
                    value=dict((d, {"open": False, "start": "", "end": ""})
                               for d in ("monday", "tuesday", "wednesday", "thursday",
                                         "friday", "saturday", "sunday")))
        before_mod = load(plain, "dp_ctl_plain_%s" % abs(hash(label)))
        stub(before_mod, shut, None)
        before = generate(before_mod, "EXTENSION", "1000")
        after_mod = load(patched, "dp_ctl_patched_%s" % abs(hash(label)))
        stub(after_mod, shut, ROUTING, group_routing=ROUTING, queue_routing=ROUTING)
        after = generate(after_mod, "EXTENSION", "1000")
        if before != after:
            moved += 1
    check("CONTROL: every real shape's output moves when one IS saved (%d of %d)"
          % (moved, len(REAL_OBJECTS)), moved == len(REAL_OBJECTS))

    # ---- D1: an office holiday is judged on the OFFICE clock, not UTC -------
    print("\n  [D1: the office clock, at the instant the auditor froze]")
    clockmod = load(patched, "dp_clock")
    stub(clockmod, hours_now("closed"), None)

    # 21 Sep 2026 20:00 UTC is 22 Sep 01:30 in Asia/Kolkata. An office with a
    # holiday on the 22nd is on holiday at that instant on its own clock, and is
    # NOT on holiday if the clock is read as UTC. 104 of 111 live offices are
    # Asia/Kolkata, so this is the majority case, not an edge one.
    frozen = datetime.datetime(2026, 9, 21, 20, 0, tzinfo=datetime.timezone.utc)
    office = dict(OFFICE_ROW_REAL_SHAPE,
                  holidays=[{"title": "A holiday", "from": "2026-09-22", "to": "2026-09-22"}])

    class FrozenNow(datetime.datetime):
        @classmethod
        def now(cls, tz=None):
            return frozen.astimezone(tz) if tz else frozen.replace(tzinfo=None)

    real_datetime = clockmod.datetime.datetime
    clockmod.datetime.datetime = FrozenNow
    try:
        # The office row itself carries no clock, which is the whole point.
        check("the real office row has no clock of its own to read",
              "regional" not in office)
        as_utc = clockmod.c13_holiday_today(office, "")
        as_office = clockmod.c13_holiday_today(office, OFFICE_TIMEZONE_REAL)
        check("DEFECT SHAPE: read as UTC the office is NOT on holiday", as_utc is None,
              str(as_utc))
        check("CONTROL: read on its own clock it IS on holiday",
              as_office == {"date": "2026-09-22"}, str(as_office))

        # And the resolution order supplies that clock without the row having one.
        clockmod.c13_site_timezone = lambda site: (
            OFFICE_TIMEZONE_REAL if site == "site-uuid" else "")
        zone, source = clockmod.c13_timezone(office, "site-uuid", "company-uuid", "db")
        check("c13_timezone falls to the office's sites.timezone",
              (zone, source) == (OFFICE_TIMEZONE_REAL, "office"), str((zone, source)))
        check("and the holiday is then found without the row carrying a clock",
              clockmod.c13_holiday_today(office, zone) == {"date": "2026-09-22"})

        # Order: the object's own clock wins over its office's.
        own = dict(office, regional={"timezone": {"value": "America/New_York"}})
        check("an object's OWN clock outranks its office's",
              clockmod.c13_timezone(own, "site-uuid", "c", "db") == ("America/New_York", "object"))

        # Then the company's, then the server's.
        clockmod.c13_site_timezone = lambda site: ""
        clockmod.company_operational_hours = lambda db: {
            "regional": {"timezone": {"value": "Europe/Paris"}}}
        check("with no office clock it falls to the company's",
              clockmod.c13_timezone(office, "site-uuid", "c", "db") == ("Europe/Paris", "company"))
        clockmod.company_operational_hours = lambda db: {}
        check("and with nothing anywhere it says so rather than pretending",
              clockmod.c13_timezone(office, "", "", "") == ("", "server"))

        # A database that cannot be read must not raise into the call path.
        clockmod.company_operational_hours = lambda db: (_ for _ in ()).throw(
            RuntimeError("mysql is down"))
        check("FAIL-OPEN: a company-hours lookup that throws returns a clock, not an exception",
              clockmod.c13_timezone(office, "", "c", "db") == ("", "server"))
    finally:
        clockmod.datetime.datetime = real_datetime

    # ---- D1: DST, overnight ranges and 24:00, on the object's own clock -----
    print("\n  [D1: DST gap and overlap, overnight ranges, 24:00]")
    dst = load(patched, "dp_dst")
    stub(dst, hours_now("closed"), None)
    NY = "America/New_York"

    def state_at(hours, when):
        return dst.business_hours_state(hours, now_utc=when)

    # A holiday on the spring-forward day is still the whole day: 2026-03-08 in
    # New York has no 02:00-03:00, and a whole-day holiday must not care.
    gap_day = dict(OFFICE_ROW_REAL_SHAPE,
                   regional={"timezone": {"value": NY}},
                   holidays=[{"title": "Spring forward", "from": "2026-03-08", "to": "2026-03-08"}])
    for hour in (5, 6, 7, 8, 16):
        when = datetime.datetime(2026, 3, 8, hour, 30, tzinfo=datetime.timezone.utc)

        class F(datetime.datetime):
            @classmethod
            def now(cls, tz=None):
                return when.astimezone(tz) if tz else when.replace(tzinfo=None)
        real = dst.datetime.datetime
        dst.datetime.datetime = F
        try:
            hit = dst.c13_holiday_today(gap_day, NY)
        finally:
            dst.datetime.datetime = real
        expect = "2026-03-08" if 5 <= hour <= 23 else None
        check("DST gap day %02d:30 UTC: holiday is %s" % (hour, expect or "not today"),
              (hit or {}).get("date") == expect, str(hit))

    # The autumn overlap: 2026-11-01 01:30 happens twice in New York. Both
    # instants are the same calendar day, so a whole-day holiday holds for both.
    overlap_day = dict(gap_day,
                       holidays=[{"title": "Overlap", "from": "2026-11-01", "to": "2026-11-01"}])
    for utc_hour in (5, 6):
        when = datetime.datetime(2026, 11, 1, utc_hour, 30, tzinfo=datetime.timezone.utc)

        class F2(datetime.datetime):
            @classmethod
            def now(cls, tz=None):
                return when.astimezone(tz) if tz else when.replace(tzinfo=None)
        real = dst.datetime.datetime
        dst.datetime.datetime = F2
        try:
            hit = dst.c13_holiday_today(overlap_day, NY)
        finally:
            dst.datetime.datetime = real
        check("DST overlap %02d:30 UTC is the same local day either side" % utc_hour,
              (hit or {}).get("date") == "2026-11-01", str(hit))

    # Overnight range: 22:00 -> 06:00 is open across midnight.
    overnight = {"type": "weekly",
                 "regional": {"timezone": {"value": "UTC"}},
                 "holidays": [],
                 "value": dict((d, {"open": True, "start": "22:00", "end": "06:00"})
                               for d in ("monday", "tuesday", "wednesday", "thursday",
                                         "friday", "saturday", "sunday"))}
    check("overnight 22:00-06:00 is OPEN at 23:00",
          state_at(overnight, datetime.datetime(2026, 9, 21, 23, 0, tzinfo=datetime.timezone.utc))
          == dst.OPERATIONAL_HOURS_OPEN)
    check("overnight 22:00-06:00 is OPEN at 02:00",
          state_at(overnight, datetime.datetime(2026, 9, 22, 2, 0, tzinfo=datetime.timezone.utc))
          == dst.OPERATIONAL_HOURS_OPEN)
    check("overnight 22:00-06:00 is CLOSED at 12:00",
          state_at(overnight, datetime.datetime(2026, 9, 21, 12, 0, tzinfo=datetime.timezone.utc))
          == dst.OPERATIONAL_HOURS_CLOSED)

    # 24:00 as an end time. The live parser does not accept it - "24" is not a
    # valid hour - so the day answers UNKNOWN, and UNKNOWN never diverts a call.
    # That is the safe direction: a wrong "closed" sends a real caller to
    # voicemail on a working day. Asserted exactly, with two controls, because a
    # check that accepts any of the three answers would pass whatever happened.
    days = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")

    def all_days(start, end):
        return {"type": "weekly", "regional": {"timezone": {"value": "UTC"}}, "holidays": [],
                "value": dict((d, {"open": True, "start": start, "end": end}) for d in days)}

    noon = datetime.datetime(2026, 9, 21, 12, 0, tzinfo=datetime.timezone.utc)
    midnight_utc = datetime.datetime(2026, 9, 21, 0, 0, tzinfo=datetime.timezone.utc)
    try:
        verdict = state_at(all_days("00:00", "24:00"), noon)
    except Exception as exc:  # pragma: no cover - this is the thing being ruled out
        verdict = "raised %s" % exc
    check("an end time of 24:00 answers UNKNOWN, which never diverts a call",
          verdict == dst.OPERATIONAL_HOURS_UNKNOWN, str(verdict))
    check("24:00 answers the same at midnight, so it is not a one-hour fluke",
          state_at(all_days("00:00", "24:00"), midnight_utc) == dst.OPERATIONAL_HOURS_UNKNOWN)
    check("CONTROL: 23:59 in the same slot IS read, and answers open",
          state_at(all_days("00:00", "23:59"), noon) == dst.OPERATIONAL_HOURS_OPEN)
    check("CONTROL: 09:00-17:00 in the same slot answers closed at midnight",
          state_at(all_days("09:00", "17:00"), midnight_utc) == dst.OPERATIONAL_HOURS_CLOSED)

    # ---- fail-open on the new lookups, and the per-call cost ----------------
    print("\n  [fail-open, and what the hot path costs]")
    failing = load(patched, "dp_failopen")
    stub(failing, hours_now("closed"), None, keep_c13_readers=True)

    def explode(*a, **k):
        raise RuntimeError("mongo is down")

    failing.get_db = explode
    for name in ("c13_group_options", "c13_queue_options"):
        try:
            value = getattr(failing, name)("db", "x") if name == "c13_group_options" \
                else getattr(failing, name)("x")
            check("%s returns 'nothing configured' when the database is down" % name,
                  value == ({}, None), str(value))
        except Exception as exc:
            check("%s returns 'nothing configured' when the database is down" % name,
                  False, "raised %s" % exc)

    # D7: a failure must be cached like a success, or an outage re-dials the
    # database on every single inbound call.
    failing._c13_cache.clear()
    failing._c13_cache_time.clear()
    calls = {"n": 0}

    def counting(*a, **k):
        calls["n"] += 1
        raise RuntimeError("mongo is down")

    failing.get_db = counting
    for _ in range(5):
        failing.c13_group_options("db", "group-1")
    check("D7: five calls during an outage make ONE lookup, not five",
          calls["n"] == 1, "%d lookups" % calls["n"])

    # The office path adds no query of its own: site_policy_section was already
    # called by the existing gate, and the column probe is cached.
    probe2 = load(patched, "dp_cost")
    stub(probe2, hours_now("closed"), None)
    schema_calls = {"n": 0}

    def count_schema(*a, **k):
        schema_calls["n"] += 1
        raise RuntimeError("no database")

    probe2.get_db = count_schema
    for _ in range(10):
        probe2.c13_sites_default_column()
    check("the information_schema probe runs ONCE for ten calls, not ten times",
          schema_calls["n"] == 1, "%d queries" % schema_calls["n"])

    shutil.rmtree(folder, ignore_errors=True)
    failed = len([1 for _, ok in results if not ok])
    print("\n  %d passed, %d failed" % (len(results) - failed, failed))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
