#!/usr/bin/env python3
"""A free person goes to the caller who should have them. Run: python3 tests/queue_priority_test.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import queue_agent_service as svc  # noqa: E402

NOW = 1_800_000_000
DOMAIN = "co.example.com"


def agent(ext):
    return {"name": "%s@%s" % (ext, DOMAIN), "contact": "user/%s@%s" % (ext, DOMAIN),
            "user_detail": {"name": "P" + ext, "extension": ext, "user_uuid": "u-" + ext},
            "status": "Available", "state": "Waiting",
            "last_bridge_end": 0, "talk_time": 0, "calls_answered": 0, "last_offered_call": 0}


def tiers(*exts):
    return {"%s@%s" % (e, DOMAIN): {"level": 1, "position": i, "state": "Ready"} for i, e in enumerate(exts)}


def queue(name, priority=None, strategy="top-down"):
    q = {"_id": name, "name": name, "settings": {"ring_strategy": {"value": {"value": strategy}}}}
    if priority is not None:
        q["settings"]["routing"] = {"priority": priority}
    return q


class Priority(unittest.TestCase):
    """Two queues share 1001; VIP and Sales. Rosters are served from a fake
    cache so nothing touches a database."""

    def setUp(self):
        self.rosters = {
            "vip": ([agent("1001"), agent("1002")], tiers("1001", "1002"), queue("VIP", 9)),
            "sales": ([agent("1001"), agent("1003")], tiers("1001", "1003"), queue("Sales", 5)),
            "other": ([agent("1001")], tiers("1001"), queue("Other")),
        }
        self._orig = svc.cached_queue_agents
        svc.cached_queue_agents = lambda key, loader, now=None: self.rosters[key]
        svc._calls.clear()

    def tearDown(self):
        svc.cached_queue_agents = self._orig
        svc._calls.clear()

    def waiting(self, uuid, key, first_seen, last_seen=NOW, strategy="top-down"):
        rows, _, q = self.rosters[key]
        svc._calls[uuid] = {"first_seen": first_seen, "tried": {}, "queue": key, "queue_name": q["name"],
                            "priority": svc.queue_priority(q), "strategy": strategy, "call_timeout": 30,
                            "skills": [], "last_seen": last_seen}

    def names(self, rows):
        return [r["name"].split("@")[0] for r in rows]

    def test_priority_is_read_and_clamped(self):
        self.assertEqual(svc.queue_priority(queue("x")), 5)
        self.assertEqual(svc.queue_priority(queue("x", 12)), 10)
        self.assertEqual(svc.queue_priority(queue("x", 0)), 1)
        self.assertEqual(svc.queue_priority({"settings": '{"routing": {"priority": 8}}'}), 8)

    def test_nobody_else_waiting_is_unchanged(self):
        chosen = [agent("1001"), agent("1003")]
        kept, held = svc.apply_priority(chosen, "call-s", 5, NOW, NOW)
        self.assertEqual(self.names(kept), ["1001", "1003"])
        self.assertEqual(held, [])

    def test_higher_priority_caller_keeps_the_shared_person(self):
        self.waiting("call-v", "vip", first_seen=NOW)          # arrived just now, but VIP
        chosen = [agent("1001"), agent("1003")]
        kept, held = svc.apply_priority(chosen, "call-s", 5, NOW - 60, NOW)
        self.assertEqual(self.names(kept), ["1003"])
        self.assertEqual(held[0][0].split("@")[0], "1001")
        self.assertIn("higher-priority caller in VIP", held[0][1])

    def test_same_priority_longest_waiting_wins(self):
        self.waiting("call-o", "other", first_seen=NOW - 40)   # priority 5, waited longer
        chosen = [agent("1001"), agent("1003")]
        kept, held = svc.apply_priority(chosen, "call-s", 5, NOW - 10, NOW)
        self.assertEqual(self.names(kept), ["1003"])
        self.assertIn("waited longer in Other", held[0][1])
        # and the other way round: the newer caller does not hold anything
        kept2, held2 = svc.apply_priority([agent("1001")], "call-o", 5, NOW - 40, NOW)
        self.assertEqual(self.names(kept2), ["1001"])
        self.assertEqual(held2, [])

    def test_lower_priority_caller_holds_nothing(self):
        self.waiting("call-s", "sales", first_seen=NOW - 300)  # waited long, but lower priority
        kept, held = svc.apply_priority([agent("1001"), agent("1002")], "call-v", 9, NOW, NOW)
        self.assertEqual(self.names(kept), ["1001", "1002"])
        self.assertEqual(held, [])

    def test_only_the_person_they_would_ring_is_claimed(self):
        # VIP is top-down: it claims 1001 only, so Sales keeps 1003 and would
        # keep 1001 too if VIP's first choice were somebody else.
        self.rosters["vip"] = ([agent("1002"), agent("1001")], tiers("1002", "1001"), queue("VIP", 9))
        self.waiting("call-v", "vip", first_seen=NOW)
        kept, held = svc.apply_priority([agent("1001"), agent("1003")], "call-s", 5, NOW - 60, NOW)
        self.assertEqual(self.names(kept), ["1001", "1003"])
        self.assertEqual(held, [])

    def test_ring_all_claims_everyone_it_rings(self):
        self.rosters["vip"] = ([agent("1001"), agent("1002")], tiers("1001", "1002"), queue("VIP", 9, "ring-all"))
        self.waiting("call-v", "vip", first_seen=NOW, strategy="ring-all")
        kept, held = svc.apply_priority([agent("1001"), agent("1002"), agent("1003")], "call-s", 5, NOW - 60, NOW)
        self.assertEqual(self.names(kept), ["1003"])
        self.assertEqual(len(held), 2)

    def test_a_caller_no_longer_polling_stops_holding(self):
        self.waiting("call-v", "vip", first_seen=NOW - 30, last_seen=NOW - 20)  # ringing or gone
        kept, held = svc.apply_priority([agent("1001")], "call-s", 5, NOW - 60, NOW)
        self.assertEqual(self.names(kept), ["1001"])
        self.assertEqual(held, [])

    def test_everyone_held_means_wait_not_nobody(self):
        self.waiting("call-v", "vip", first_seen=NOW)
        kept, held = svc.apply_priority([agent("1001")], "call-s", 5, NOW - 60, NOW)
        self.assertEqual(kept, [])
        self.assertEqual(len(held), 1)


if __name__ == "__main__":
    unittest.main(verbosity=1)
