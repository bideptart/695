#!/usr/bin/env python3
"""Call Park, round 4: what *70 does (OPT-IN; the owner chooses one).

    python3 patch_dialplan_star70.py <dialplan_service.py> facts
    python3 patch_dialplan_star70.py <dialplan_service.py> remove

Today *70 (park by feature code: desk phones, blind transfer to *70) runs
`valet_park park-<domain> auto in 71 79` and nothing else: no time limit, no
ring-back, nobody named as the parker, no call_park_events row (spec h.3).

  facts   (MCM_PARK_ROUND4_STAR70_FACTS) - make *70 a full park:
          park_parked_by = the person who pressed transfer (Referred-By) or
          the dialler; park_log += "<epoch>:auto:<ext>"; park_caller_number /
          _name = the parked leg's caller ID; valet_parking_timeout = 430 s
          (the console path's last resort with default timings);
          valet_parking_orbit_* = back to the parker's extension. esl-manager
          round 4's sweep (every 30 s) sees park_parked_by on a parked leg
          nobody scheduled and schedules the same ring-backs as for a console
          park; the round 4 loader records it from park_log.
  remove  (MCM_PARK_ROUND4_STAR70_REMOVED) - *70 is withdrawn: the caller
          hears "I'm sorry ... the call cannot be completed as dialled" and
          is hung up. NOTE: on a blind transfer to *70 that caller is the
          CUSTOMER, who is then cut off.

*71-*79 (pickup) is not touched by either. Exact anchor; refuses when it is
missing; exit 3 "already patched" when either marker is present (patching
the other option requires restoring the backup first).
"""
import sys
from pathlib import Path

FACTS = "MCM_PARK_ROUND4_STAR70_FACTS"
REMOVED = "MCM_PARK_ROUND4_STAR70_REMOVED"
STAR70_LAST_RESORT_SECONDS = 430  # = esl-manager PARK_LAST_RESORT_SECONDS with default PARK_* settings

ANCHOR = '''        if slot == "70":
            log("info", "park", src=caller_ext, lot=lot, domain=domain)
            actions = common + [{"application": "valet_park", "data": f"{lot} auto in 71 79"}]
            return build_internal_xml(context, "park-auto", actions)
'''

NEW_FACTS = '''        if slot == "70":
            # MCM_PARK_ROUND4_STAR70_FACTS: a *70 park is a full park - who
            # parked it, when, a time limit and a way back to the parker,
            # like a park from the console. The parker is the person who
            # pressed transfer (Referred-By) or, when dialled directly, the
            # dialler. esl-manager's sweep schedules the ring-backs from these.
            parker = caller_ext
            if transfer:
                referred, _referred_domain = referring_party(params)
                parker = referred or caller_ext
            parker = re.sub(r"[^0-9A-Za-z]", "", strip_suffix(str(parker or "")))[:16]
            log("info", "park", src=caller_ext, parked_by=parker, lot=lot, domain=domain, facts="yes")
            facts = []
            if parker:
                facts = [
                    {"application": "set", "data": "park_log=${park_log}|${strepoch}:auto:%s" % parker},
                    {"application": "set", "data": "park_parked_by=%s" % parker},
                    {"application": "set", "data": "park_caller_number=${caller_id_number}"},
                    {"application": "set", "data": "park_caller_name=${caller_id_name}"},
                    {"application": "set", "data": "valet_parking_timeout=__TIMEOUT__"},
                    {"application": "set", "data": "valet_parking_orbit_exten=%s" % parker},
                    {"application": "set", "data": "valet_parking_orbit_dialplan=XML"},
                    {"application": "set", "data": "valet_parking_orbit_context=extension"},
                ]
            actions = common + facts + [{"application": "valet_park", "data": f"{lot} auto in 71 79"}]
            return build_internal_xml(context, "park-auto", actions)
'''.replace("__TIMEOUT__", str(STAR70_LAST_RESORT_SECONDS))

NEW_REMOVED = '''        if slot == "70":
            # MCM_PARK_ROUND4_STAR70_REMOVED: park by feature code is withdrawn
            # (it parked with no time limit, no ring-back and no record). Say
            # so and release the caller. Pickup (*71-*79) is unchanged.
            log("info", "park by *70 refused: feature code withdrawn", src=caller_ext, lot=lot,
                domain=domain, transfer="yes" if transfer else "no")
            actions = common + [
                {"application": "playback", "data": CALLIE_IVR + "ivr-im_sorry.wav"},
                {"application": "playback", "data": CALLIE_IVR + "ivr-call_cannot_be_completed_as_dialed.wav"},
                {"application": "hangup", "data": "NORMAL_CLEARING"},
            ]
            return build_internal_xml(context, "park-auto-withdrawn", actions)
'''


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("facts", "remove"):
        raise SystemExit(__doc__)
    path = Path(sys.argv[1])
    text = path.read_text()
    if FACTS in text or REMOVED in text:
        print(f"star70: already patched ({'facts' if FACTS in text else 'remove'}) - nothing changed")
        sys.exit(3)
    if text.count(ANCHOR) != 1:
        raise SystemExit(f"star70: the *70 block is not the expected version (found {text.count(ANCHOR)} times) - nothing written")
    for needed in ("def referring_party(", "def strip_suffix(", "CALLIE_IVR = "):
        if needed not in text:
            raise SystemExit(f"star70: {needed!r} is missing from {path} - nothing written")
    text = text.replace(ANCHOR, NEW_FACTS if sys.argv[2] == "facts" else NEW_REMOVED)
    path.write_text(text)
    print(f"  star70: *70 set to '{sys.argv[2]}' in {path}")


if __name__ == "__main__":
    main()
