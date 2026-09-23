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
PATCHER = os.path.join(HERE, "patch_routing_options.py")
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


def stub(module, hours, routing, group_routing=None, queue_routing=None):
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

    if hasattr(module, "c13_group_options"):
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
    patched = os.path.join(folder, "patched", "dialplan_service.py")
    os.makedirs(os.path.dirname(plain))
    os.makedirs(os.path.dirname(patched))
    shutil.copy2(original, plain)
    shutil.copy2(original, patched)
    shutil.copy2(os.path.join(HERE, "routing_options.py"),
                 os.path.join(os.path.dirname(patched), "routing_options.py"))
    with io.open(original, "r", encoding="utf-8") as fh:
        if "MCM_C13_ROUTING_OPTIONS" in fh.read():
            raise SystemExit("ABORT: the source file is already patched; point this at a clean copy")
    subprocess.check_call([sys.executable, PATCHER, patched, "--apply"], stdout=subprocess.DEVNULL)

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

    shutil.rmtree(folder, ignore_errors=True)
    failed = len([1 for _, ok in results if not ok])
    print("\n  %d passed, %d failed" % (len(results) - failed, failed))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
