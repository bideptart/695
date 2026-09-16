"""python3 backend-patches/switch/test_park_pickup_empty.py <patched dialplan_service.py>
Runs the two helpers on the real text of a patched router copy with the event
socket stubbed, then checks the pickup branch text does what the patch says."""
import re
import sys

path = sys.argv[1]
src = open(path, encoding="utf-8").read()

start = src.index("PARK_EMPTY_PROMPTS = (")
end = src.index('SIT_TONE = "tone_stream://')
region = src[start:end]
assert "def parse_valet_slots" in region and "def park_slot_state" in region

logs = []
ns = dict(re=re, log=lambda lvl, msg, **kw: logs.append((lvl, msg, kw)),
          esl_api=lambda cmd: (_ for _ in ()).throw(RuntimeError("no socket in test")))
exec(region, ns)
parse_valet_slots, park_slot_state = ns["parse_valet_slots"], ns["park_slot_state"]

fails = 0
def check(name, got, want):
    global fails
    ok = got == want
    print(("PASS" if ok else "FAIL"), name, "->", got)
    fails += (not ok)

LOT = "park-1785851118409.mycountrymobile.com"
OTHER = "park-1787400463485.mycountrymobile.com"
EMPTY = "<lots>\n  <lot name=\"%s\">\n  </lot>\n</lots>\n" % LOT
NAMED = ("<lots>\n  <lot name=\"%s\">\n    <extension name=\"71\">aaaa-1</extension>\n"
         "    <extension name=\"73\">aaaa-3</extension>\n  </lot>\n</lots>\n" % LOT)
BODY = ("<lots>\n  <lot name=\"%s\">\n    <extension uuid=\"bbbb-2\">72</extension>\n  </lot>\n"
        "  <lot name=\"%s\">\n    <extension uuid=\"cccc-1\">71</extension>\n  </lot>\n</lots>\n" % (OTHER, LOT))
NOLOT = "<lots>\n</lots>\n"

# --- parse_valet_slots
check("empty lot has no slots", parse_valet_slots(EMPTY, LOT), set())
check("name-attribute shape", parse_valet_slots(NAMED, LOT), {"71", "73"})
check("body shape", parse_valet_slots(BODY, LOT), {"71"})
check("other company's lot is ignored", parse_valet_slots(BODY, OTHER), {"72"})
check("lot never used", parse_valet_slots(NOLOT, LOT), set())
check("garbage is no slots", parse_valet_slots("-ERR no such lot", LOT), set())
check("None is no slots", parse_valet_slots(None, LOT), set())

# --- park_slot_state
check("occupied slot", park_slot_state(LOT, "71", api=lambda c: NAMED), "occupied")
check("empty slot in a used lot", park_slot_state(LOT, "72", api=lambda c: NAMED), "empty")
check("slot as int", park_slot_state(LOT, 73, api=lambda c: NAMED), "occupied")
check("lot never used is empty", park_slot_state(LOT, "71", api=lambda c: NOLOT), "empty")
check("another company's call does not count", park_slot_state(LOT, "72", api=lambda c: BODY), "empty")
check("socket failure -> None (fail open)", park_slot_state(LOT, "71"), None)
check("failure was logged as warn", logs[-1][0], "warn")
check("empty reply -> None", park_slot_state(LOT, "71", api=lambda c: ""), None)
check("odd reply -> None", park_slot_state(LOT, "71", api=lambda c: "-ERR"), None)
asked = []
park_slot_state(LOT, "71", api=lambda c: asked.append(c) or NAMED)
check("asks valet_info for that lot", asked, ["valet_info " + LOT])

# --- the branch text
i = src.index('park = re.match(r\'^\\*7([0-9])$\', dest_clean)')
branch = src[i:i + 2600]
check("branch asks the slot state", "park_slot_state(lot, slot)" in branch, True)
check("empty slot plays the prompts", "PARK_EMPTY_PROMPTS" in branch, True)
check("empty slot hangs up cleanly", '{"application": "hangup", "data": "NORMAL_CLEARING"}' in branch, True)
check("occupied/unknown still picks up", 'f"{lot} {slot}"' in branch, True)
check("auto park untouched", 'f"{lot} auto in 71 79"' in branch, True)
check("empty check comes before valet_park",
      branch.index('state == "empty"') < branch.index('f"{lot} {slot}"'), True)
check("esl_api imported", "from call_waiting import person_on_call, on_call_extensions, esl_api" in src, True)
check("prompt files exist in the stock library",
      ns["PARK_EMPTY_PROMPTS"], ("ivr-im_sorry.wav", "ivr-no_calls_waiting_in_queue.wav"))

print("%d failure(s)" % fails)
sys.exit(1 if fails else 0)
