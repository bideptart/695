"""Checks for Priority callers and the Do Not Disturb schedule.

    python3 dnd_priority_test.py            # helpers only
    python3 dnd_priority_test.py --plan     # also the patched person_call_plan

Run from a folder holding dnd_priority.py (and, for --plan, the PATCHED
dialplan_service.py). The apply script runs both against its patched copy
before anything live is touched.
"""
import datetime
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.getcwd())
from dnd_priority import dnd_schedule_active, is_priority_caller  # noqa: E402

passed = 0


def check(what, ok):
    global passed
    if not ok:
        raise SystemExit("  FAIL " + what)
    passed += 1
    print("  ok  " + what)


ON = {"priority_callers": {"enabled": True, "list": [{"name": "Umar", "number": "+13159616248"},
                                                     {"name": "Neel", "number": "7242"}]}}

# ---- priority callers
check("exact number with +", is_priority_caller(ON, "+13159616248"))
check("same number without +", is_priority_caller(ON, "13159616248"))
check("same number as the carrier sends it with a trunk prefix", is_priority_caller(ON, "7770113159616248"))
check("a colleague extension matches exactly", is_priority_caller(ON, "7242"))
check("CONTROL a different number is not a priority caller", not is_priority_caller(ON, "+13159616249"))
check("CONTROL a short number never matches a long one by its tail", not is_priority_caller(ON, "6248"))
check("CONTROL an extension that only shares digits does not match", not is_priority_caller(ON, "72421"))
check("list switched off lets nobody through",
      not is_priority_caller({"priority_callers": {"enabled": False, "list": ON["priority_callers"]["list"]}}, "7242"))
check("no caller number lets nobody through", not is_priority_caller(ON, ""))
check("unreadable block lets nobody through", not is_priority_caller({"priority_callers": "nonsense"}, "7242"))
check("a JSON string record is read", is_priority_caller({"priority_callers": '{"enabled": true, "list": [{"number": "7242"}]}'}, "7242"))

# ---- schedule
IST = {"operational_hours": {"regional": {"timezone": {"label": "Asia/Kolkata", "value": "Asia/Kolkata"}}}}
SCHED = {"dnd_schedule": {"enabled": True, "days": ["mon", "tue", "wed", "thu", "fri"], "start": "18:00", "end": "08:00"}}


def at_ist(y, m, d, hh, mm):
    # IST is UTC+5:30
    return datetime.datetime(y, m, d, hh, mm, tzinfo=datetime.timezone.utc) - datetime.timedelta(hours=5, minutes=30)


# 5 Oct 2026 is a Monday.
check("Monday 19:00 IST is inside Mon 18:00-08:00", dnd_schedule_active(SCHED, IST, at_ist(2026, 10, 5, 19, 0)))
check("Tuesday 07:59 IST is the tail of Monday night", dnd_schedule_active(SCHED, IST, at_ist(2026, 10, 6, 7, 59)))
check("CONTROL Tuesday 08:00 IST is outside", not dnd_schedule_active(SCHED, IST, at_ist(2026, 10, 6, 8, 0)))
check("CONTROL Monday 12:00 IST is outside", not dnd_schedule_active(SCHED, IST, at_ist(2026, 10, 5, 12, 0)))
check("Saturday 07:00 IST is the tail of Friday night", dnd_schedule_active(SCHED, IST, at_ist(2026, 10, 10, 7, 0)))
check("CONTROL Sunday 07:00 IST is outside (Saturday is not a day)", not dnd_schedule_active(SCHED, IST, at_ist(2026, 10, 11, 7, 0)))
DAY = {"dnd_schedule": {"enabled": True, "days": ["mon"], "start": "13:00", "end": "14:00"}}
check("a same-day window is inside at its start", dnd_schedule_active(DAY, IST, at_ist(2026, 10, 5, 13, 0)))
check("CONTROL a same-day window is outside at its end", not dnd_schedule_active(DAY, IST, at_ist(2026, 10, 5, 14, 0)))
check("no timezone means not in force", not dnd_schedule_active(SCHED, {}, at_ist(2026, 10, 5, 19, 0)))
check("a timezone that will not resolve means not in force",
      not dnd_schedule_active(SCHED, {"operational_hours": {"regional": {"timezone": {"value": "Mars/Base"}}}},
                              at_ist(2026, 10, 5, 19, 0)))
check("switched off means not in force",
      not dnd_schedule_active({"dnd_schedule": dict(SCHED["dnd_schedule"], enabled=False)}, IST, at_ist(2026, 10, 5, 19, 0)))
check("start equal to end means not in force",
      not dnd_schedule_active({"dnd_schedule": dict(SCHED["dnd_schedule"], end="18:00")}, IST, at_ist(2026, 10, 5, 19, 0)))
check("no days means not in force",
      not dnd_schedule_active({"dnd_schedule": dict(SCHED["dnd_schedule"], days=[])}, IST, at_ist(2026, 10, 5, 19, 0)))

if "--plan" in sys.argv:
    import dialplan_service as d

    def plan(fw, settings=None, caller=None, priority_from=None, internal=False):
        rec = {"settings": settings or {}, "call_forwarding": fw}
        return d.person_call_plan(rec, "1000", 30, internal=internal, caller=caller, priority_from=priority_from)

    pc = ON["priority_callers"]
    p = plan({"dnd": True}, caller="+13159616249")
    check("plan: DND sends an ordinary caller to voicemail", p["rule"] == "do not disturb" and p["reroute"]["type"] == "VOICEMAIL")
    p = plan({"dnd": True, "priority_callers": pc}, caller="+13159616248")
    check("plan: DND lets a priority caller ring", p["reroute"] is None)
    p = plan({"dnd": True, "priority_callers": dict(pc, enabled=False)}, caller="+13159616248")
    check("plan: CONTROL list off, the same caller goes to voicemail", p["rule"] == "do not disturb")
    p = plan({"status": "dnd", "priority_callers": pc}, caller="+13159616248")
    check("plan: avatar-menu Do not disturb lets a priority caller ring", p["reroute"] is None)
    p = plan({"status": "dnd", "priority_callers": pc}, caller="+19998887777")
    check("plan: CONTROL avatar-menu Do not disturb still stops others", p["rule"] == "do not disturb")
    fwd = {"enabled": True, "type": "EXTENSION", "value": "2000", "name": "Desk", "personal": False}
    p = plan({"dnd": True, "forward_calls": fwd, "priority_callers": pc}, caller="+13159616248")
    check("plan: Forward all still applies to a priority caller", p["rule"] == "forward all calls")
    p = plan({"dnd": True, "priority_callers": pc}, internal=True, priority_from="7242")
    check("plan: a colleague on the list rings through DND", p["reroute"] is None)
    p = plan({"dnd": True, "priority_callers": pc}, internal=True, priority_from="7243")
    check("plan: CONTROL another colleague goes to voicemail", p["rule"] == "do not disturb")
    now = datetime.datetime.now(datetime.timezone.utc)
    start = (now - datetime.timedelta(minutes=30)).strftime("%H:%M")
    end = (now + datetime.timedelta(minutes=30)).strftime("%H:%M")
    utc = {"operational_hours": {"regional": {"timezone": {"value": "UTC"}}}}
    sched = {"dnd_schedule": {"enabled": True, "days": ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
                              "start": start, "end": end}}
    p = plan(dict(sched), settings=utc, caller="+19998887777")
    check("plan: inside the schedule an ordinary caller goes to voicemail", p["rule"] == "do not disturb (schedule)")
    p = plan(dict(sched, priority_callers=pc), settings=utc, caller="+13159616248")
    check("plan: inside the schedule a priority caller rings", p["reroute"] is None)
    p = plan({}, caller="+19998887777")
    check("plan: CONTROL no rules at all, the call rings", p["reroute"] is None)
    blocked = {"blocked_numbers": ["7242"]}
    p = plan({}, settings=blocked, internal=True, priority_from="7242")
    check("plan: the block list is not applied to colleague calls (unchanged)", p["reroute"] is None)

print("dnd-priority: %d passed, 0 failed" % passed)
