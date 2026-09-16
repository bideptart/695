#!/usr/bin/env python3
"""Park pickup on an empty slot: say so and hang up, instead of parking the picker.

Target (the live router on the switch):
    /opt/fs-xml-api-1.2.5/dialplan_service.py
Needs `call_waiting.py` beside it (live since 10 Sep 2026) for `esl_api`.

What was wrong (found 15 Sep 2026 in the 14 Sep call records)
--------------------------------------------------------------
`*71`..`*79` run `valet_park <lot> <slot>`. When the slot holds a call the
switch bridges the picker to it - proven (2004 picked up 2002's caller, 38 s).
When the slot is EMPTY the very same application PARKS the picker there: they
hear the slot number and hold music and nobody is coming. Two browser users
(5806 dialled *71, 1880 dialled *72) hit exactly that on 14 Sep and hung up.
A market PBX tells you "nothing to pick up" and releases you.

How
---
Before building the pickup, the router asks the switch `valet_info <lot>` over
the event socket (the same 127.0.0.1:8021 link call waiting already uses) and
reads which slots hold a call. Empty slot -> play "I'm sorry" + "there are no
calls waiting" (stock prompts, present in the container) and hang up
NORMAL_CLEARING. Occupied -> the pickup exactly as today. If the switch cannot
be asked (socket down, odd output) -> today's behaviour, so nothing gets worse.

Apply / check
-------------
    python3 patch_park_pickup_empty.py --check [DIALPLAN_PATH]
    python3 patch_park_pickup_empty.py [DIALPLAN_PATH]
Idempotent, asserts each anchor once, backs up, py_compiles the result.
Restart `fs-xml-api` afterwards (the router loads this file once).
"""
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
MARK = "def park_slot_state("

IMPORT_OLD = "from call_waiting import person_on_call, on_call_extensions  # call waiting (10 Sep 2026)\n"
IMPORT_NEW = "from call_waiting import person_on_call, on_call_extensions, esl_api  # call waiting (10 Sep 2026); esl_api for park pickup (15 Sep)\n"

HELPER_ANCHOR = 'SIT_TONE = "tone_stream://'
HELPER_NEW = '''# Park pickup on an empty slot (15 Sep 2026). `valet_park <lot> <slot>` picks
# a call up when the slot holds one and PARKS the caller when it does not, so
# *71 with nothing parked used to leave the person listening to hold music
# with nobody coming. The router asks the switch first; the stock prompts
# below are what an empty slot hears. Replace them with a recorded
# "no call is parked on that slot" when one exists.
PARK_EMPTY_PROMPTS = ("ivr-im_sorry.wav", "ivr-no_calls_waiting_in_queue.wav")


def parse_valet_slots(xml, lot):
    """Slots holding a call in ONE lot, read from `valet_info` output. Both
    shapes the switch has printed are accepted:
    <extension name="71">uuid</extension> and <extension uuid="...">71</extension>.
    Other lots (other companies) are ignored."""
    slots = set()
    for m in re.finditer(r'<lot\\b([^>]*)>([\\s\\S]*?)</lot>', xml or ""):
        name = re.search(r'name="([^"]*)"', m.group(1))
        if not name or name.group(1) != lot:
            continue
        for e in re.finditer(r'<extension\\b([^>]*?)(?:/>|>([^<]*)</extension>)', m.group(2)):
            attrs, body = e.group(1), (e.group(2) or "").strip()
            named = re.search(r'name="([^"]*)"', attrs)
            slot = (named.group(1) if named else body).strip()
            if slot.isdigit():
                slots.add(slot)
    return slots


def park_slot_state(lot, slot, api=None):
    """'occupied', 'empty', or None when the switch could not be asked - the
    caller then gets today's behaviour and valet_park decides."""
    api = api or esl_api
    try:
        xml = api("valet_info %s" % lot)
    except Exception as exc:
        log("warn", "valet_info failed, letting the switch decide",
            lot=lot, slot=str(slot), error=str(exc))
        return None
    if not xml or "<lots" not in xml:
        return None
    return "occupied" if str(slot) in parse_valet_slots(xml, lot) else "empty"


'''

BRANCH_OLD = '''        log("info", "park pickup", src=caller_ext, lot=lot, slot=slot, domain=domain)
        actions = common + [{"application": "valet_park", "data": f"{lot} {slot}"}]
        return build_internal_xml(context, "park-pickup-%s" % slot, actions)
'''
BRANCH_NEW = '''        state = park_slot_state(lot, slot)
        if state == "empty":
            # Nothing to pick up: say so and release the caller. valet_park
            # would have parked THEM in the free slot instead.
            log("info", "park pickup: nothing parked on that slot",
                src=caller_ext, lot=lot, slot=slot, domain=domain)
            actions = common + [
                {"application": "playback", "data": CALLIE_IVR + f} for f in PARK_EMPTY_PROMPTS
            ] + [{"application": "hangup", "data": "NORMAL_CLEARING"}]
            return build_internal_xml(context, "park-pickup-empty-%s" % slot, actions)
        log("info", "park pickup", src=caller_ext, lot=lot, slot=slot, domain=domain,
            slot_state=state or "unknown")
        actions = common + [{"application": "valet_park", "data": f"{lot} {slot}"}]
        return build_internal_xml(context, "park-pickup-%s" % slot, actions)
'''


def patch(src):
    if MARK in src:
        return src, False
    for anchor, label in ((IMPORT_OLD, "call_waiting import"),
                          (HELPER_ANCHOR, "SIT_TONE constant"),
                          (BRANCH_OLD, "park pickup branch")):
        n = src.count(anchor)
        if n != 1:
            raise SystemExit("anchor %r found %d times, expected 1 - not patching" % (label, n))
    src = src.replace(IMPORT_OLD, IMPORT_NEW, 1)
    src = src.replace(HELPER_ANCHOR, HELPER_NEW + HELPER_ANCHOR, 1)
    src = src.replace(BRANCH_OLD, BRANCH_NEW, 1)
    return src, True


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv
    target = args[0] if args else DEFAULT_TARGET
    src = open(target, encoding="utf-8").read()
    out, changed = patch(src)
    if not changed:
        print("already patched:", target)
        return 0
    if check:
        print("would patch:", target, "(%d -> %d bytes)" % (len(src), len(out)))
        return 0
    backup = "%s.bak-park-pickup-empty-%s" % (target, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(target, backup)
    tmp = target + ".tmp-park-pickup"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(out)
    py_compile.compile(tmp, doraise=True)
    os.replace(tmp, target)
    print("patched:", target, "backup:", backup)
    return 0


if __name__ == "__main__":
    sys.exit(main())
