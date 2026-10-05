#!/usr/bin/env python3
"""Make the switch follow Priority callers and the Do Not Disturb schedule.

    python3 patch_dialplan_dnd_priority.py <path to dialplan_service.py>

The portal's My Phone screen stores both on call_forwarding (see
dnd_priority.py). Until now the switch never read them: Do Not Disturb sent
every caller to voicemail, and the schedule did nothing. This changes only
`person_call_plan`, the function that judges a direct call to a person:

  1. a caller on the person's priority list gets past Do Not Disturb - the
     presence set from the avatar menu, the My Phone switch, and the schedule.
     Forward All Calls is checked before Do Not Disturb, so it still applies to
     them, exactly as the screen says;
  2. while the schedule is in force, a call is treated as Do Not Disturb (own
     voicemail), rule "do not disturb (schedule)" in the log;
  3. a colleague calling from their extension is judged as a possible priority
     caller too, through a new `priority_from` argument - deliberately NOT the
     existing `caller` argument, so the personal block list is not switched on
     for colleague calls as a side effect.

Every edit is anchored on text that must appear exactly once, is marked, and a
second run changes nothing.
"""
import sys
from pathlib import Path

MARK = "MCM_DND_PRIORITY"

EDITS = [
    (
        "import",
        "from call_waiting import person_on_call, on_call_extensions, esl_api",
        "from dnd_priority import is_priority_caller, dnd_schedule_active  # @@MARK@@\n"
        "from call_waiting import person_on_call, on_call_extensions, esl_api",
    ),
    (
        "signature",
        "def person_call_plan(record, own_ext, company_seconds, internal=False, caller=None, domain=None):",
        "def person_call_plan(record, own_ext, company_seconds, internal=False, caller=None, domain=None,\n"
        "                     priority_from=None):  # @@MARK@@ priority_from: a colleague's extension",
    ),
    (
        "priority",
        '    settings = _person_dict(record.get("settings"))\n'
        '    forwarding = _person_dict(record.get("call_forwarding"))\n'
        '    incoming = _person_dict(forwarding.get("incoming_calls"))\n',
        '    settings = _person_dict(record.get("settings"))\n'
        '    forwarding = _person_dict(record.get("call_forwarding"))\n'
        '    incoming = _person_dict(forwarding.get("incoming_calls"))\n'
        "    # @@MARK@@ - a caller on this person's priority list (My Phone) gets past\n"
        "    # Do not disturb: the presence, the switch and the schedule. Forward all\n"
        "    # is still checked first for them. Unreadable list = nobody is let through.\n"
        "    priority = is_priority_caller(forwarding, caller or priority_from)\n",
    ),
    (
        "presence",
        '    if presence == PRESENCE_DND:\n'
        '        plan["reroute"], plan["rule"] = _own_voicemail(own_ext), "do not disturb"\n',
        '    if presence == PRESENCE_DND and not priority:  # @@MARK@@\n'
        '        plan["reroute"], plan["rule"] = _own_voicemail(own_ext), "do not disturb"\n',
    ),
    (
        "dnd",
        '    dnd = forwarding.get("dnd")\n'
        '    if dnd is True or (isinstance(dnd, dict) and dnd.get("enabled")):\n',
        '    dnd = forwarding.get("dnd")\n'
        '    # @@MARK@@ - the schedule counts as Do not disturb while it is in force.\n'
        '    dnd_on = dnd is True or (isinstance(dnd, dict) and dnd.get("enabled"))\n'
        '    scheduled = (not dnd_on) and dnd_schedule_active(forwarding, settings)\n'
        '    if (dnd_on or scheduled) and not priority:\n',
    ),
    (
        "dnd-rule",
        '        plan["reroute"], plan["rule"] = route, "do not disturb"\n',
        '        plan["reroute"], plan["rule"] = route, (  # @@MARK@@\n'
        '            "do not disturb (schedule)" if scheduled else "do not disturb")\n',
    ),
    (
        "internal-caller",
        "                    person_record(company_uuid, dest_clean), dest_clean, ring_seconds,\n"
        "                    internal=True, domain=domain)\n",
        "                    person_record(company_uuid, dest_clean), dest_clean, ring_seconds,\n"
        "                    internal=True, domain=domain, priority_from=caller_ext)  # @@MARK@@\n",
    ),
]


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    path = Path(sys.argv[1])
    text = path.read_text()
    if MARK in text:
        print("  dialplan: already applied")
        return
    for label, anchor, _ in EDITS:
        count = text.count(anchor)
        if count != 1:
            raise SystemExit(f"{path.name}: expected exactly one anchor for {label}, found {count} - nothing changed")
    for label, anchor, replacement in EDITS:
        text = text.replace(anchor, replacement.replace("@@MARK@@", MARK))
        print(f"  {label}: applied")
    path.write_text(text)


if __name__ == "__main__":
    main()
