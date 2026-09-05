"""Proves the fix: an agent the switch shows on a call is no longer ringable,
and every other agent still is. Simulates the switch's answer so the whole
path can be exercised without placing real calls."""
import time

import queue_agent_service as q

now = int(time.time())

AGENTS = [
    {"name": "1000@d.com", "contact": "user/1000_web@d.com", "status": "Available", "state": "Waiting"},
    {"name": "2000@d.com", "contact": "user/2000_web@d.com", "status": "Available", "state": "Waiting"},
    {"name": "3000@d.com", "contact": "user/3000_web@d.com", "status": "Available", "state": "Waiting"},
]


def set_busy(names):
    """Stand in for the switch's channel list."""
    with q._busy_lock:
        q._busy_cache["at"] = time.time()
        q._busy_cache["names"] = names


print("=== BEFORE: nobody on a call (Ring All should ring all three) ===")
set_busy(set())
for a in AGENTS:
    print("  %-12s duty=%-12s ringable=%s"
          % (a["name"], q.duty_state(a, now), q.is_ringable(a, now)))

print()
print("=== agent 1000 answers; a second caller arrives ===")
set_busy({"1000@d.com", "1000_web@d.com"})
rung = []
for a in AGENTS:
    ringable = q.is_ringable(a, now)
    if ringable:
        rung.append(a["name"])
    print("  %-12s duty=%-12s ringable=%s"
          % (a["name"], q.duty_state(a, now), ringable))
print("  -> would ring: %s" % rung)
assert "1000@d.com" not in rung, "BUSY AGENT STILL RUNG"
assert rung == ["2000@d.com", "3000@d.com"], "wrong set rung: %s" % rung

print()
print("=== two of three busy ===")
set_busy({"1000@d.com", "2000@d.com"})
rung = [a["name"] for a in AGENTS if q.is_ringable(a, now)]
print("  -> would ring: %s" % rung)
assert rung == ["3000@d.com"], "wrong set rung: %s" % rung

print()
print("=== call ends: channel gone, agent free again (self-healing) ===")
set_busy(set())
rung = [a["name"] for a in AGENTS if q.is_ringable(a, now)]
print("  -> would ring: %s" % rung)
assert len(rung) == 3, "agents did not become free again: %s" % rung

print()
print("=== switch unreachable: fail open, behaviour unchanged ===")
set_busy(None)
rung = [a["name"] for a in AGENTS if q.is_ringable(a, now)]
print("  -> would ring: %s" % rung)
assert len(rung) == 3, "failed closed - queues would go silent: %s" % rung

print()
print("ALL ASSERTIONS PASSED")
