"""The 3rd-call scenario, end to end, against the real channel parser.

Feeds the service the exact channel list FreeSWITCH would report at each step
of three overlapping calls into a Ring All queue with three agents.
"""
import json
import time

import queue_agent_service as q

DOM = "1787400463485.mycountrymobile.com"
AGENTS = [
    {"name": "5806@%s" % DOM, "contact": "user/5806_web@%s" % DOM,
     "status": "Available", "state": "Waiting"},
    {"name": "6031@%s" % DOM, "contact": "user/6031_web@%s" % DOM,
     "status": "Available", "state": "Waiting"},
    {"name": "5541@%s" % DOM, "contact": "user/5541_web@%s" % DOM,
     "status": "Available", "state": "Waiting"},
]
now = int(time.time())


def chan(ext, state):
    return {
        "name": "sofia/internal/%s_web@%s" % (ext, DOM),
        "presence_id": "%s@%s" % (ext, DOM),
        "cid_num": ext,
        "dest": ext,
        "callstate": state,
    }


def feed(rows):
    """Push a channel list through the real parser, as ESL would."""
    payload = json.dumps({"row_count": len(rows), "rows": rows})
    orig = q._esl_api
    q._esl_api = lambda cmd: payload
    try:
        with q._busy_lock:
            q._busy_cache["at"] = 0.0
            q._busy_cache["names"] = None
        return q.busy_agent_names()
    finally:
        q._esl_api = orig


def ringable(rows, label):
    feed(rows)
    out = [a["name"].split("@")[0] for a in AGENTS if q.is_ringable(a, now)]
    print("  %-46s -> free: %s" % (label, out))
    return out


print("=== THE REPORTED BUG: 3 overlapping calls, Ring All, 3 agents ===")
r = ringable([], "no calls at all")
assert r == ["5806", "6031", "5541"], r

r = ringable([chan("5806", "RINGING"), chan("6031", "RINGING"), chan("5541", "RINGING")],
             "call 1 ringing all three (nobody answered yet)")
assert r == ["5806", "6031", "5541"], "ringing agents wrongly excluded: %s" % r

r = ringable([chan("5806", "ACTIVE")], "5806 answered call 1")
assert r == ["6031", "5541"], r

r = ringable([chan("5806", "ACTIVE"), chan("6031", "RINGING"), chan("5541", "RINGING")],
             "call 2 ringing the other two")
assert r == ["6031", "5541"], "call 3 would find nobody: %s" % r

r = ringable([chan("5806", "ACTIVE"), chan("6031", "ACTIVE")], "6031 answered call 2")
assert r == ["5541"], r

r = ringable([chan("5806", "ACTIVE"), chan("6031", "ACTIVE"), chan("5541", "RINGING")],
             "CALL 3 ringing the last free agent")
assert r == ["5541"], "THE BUG: call 3 has nobody to ring: %s" % r

r = ringable([chan("5806", "ACTIVE"), chan("6031", "ACTIVE"), chan("5541", "ACTIVE")],
             "all three on calls")
assert r == [], r

print()
print("=== Ring All losing legs must not linger as busy ===")
r = ringable([chan("5806", "ACTIVE"), chan("6031", "EARLY"), chan("5541", "EARLY")],
             "one answered, losers tearing down (EARLY)")
assert r == ["6031", "5541"], r

print()
print("=== held call still counts as busy ===")
r = ringable([chan("5806", "HELD")], "5806 has the caller on hold")
assert r == ["6031", "5541"], r

print()
print("=== unknown state still counts (no silent disable) ===")
r = ringable([{"name": "sofia/internal/5806_web@%s" % DOM, "presence_id": "5806@%s" % DOM}],
             "channel with no callstate")
assert r == ["6031", "5541"], r

print()
print("ALL ASSERTIONS PASSED")
