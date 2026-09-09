#!/usr/bin/env python3
"""The picker reports how it decided. Run: python3 tests/routing_summary_test.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import queue_agent_service as svc  # noqa: E402

NOW = 1_800_000_000
DOMAIN = "co.example.com"
ACC = "6aa0ed852a09c9ea8585d467"
SPA = "6aa0ed852a09c9ea8585d470"


def agent(ext, stars=None):
    detail = {"name": "P" + ext, "extension": ext, "user_uuid": "u-" + ext}
    if stars:
        detail["skills"] = list(stars.keys()); detail["skill_stars"] = dict(stars)
        detail["skill_names"] = {ACC: "Accounting", SPA: "Spanish"}
    return {"name": "%s@%s" % (ext, DOMAIN), "contact": "user/%s@%s" % (ext, DOMAIN), "user_detail": detail,
            "status": "Available", "state": "Waiting", "last_bridge_end": 0, "talk_time": 0, "calls_answered": 0, "last_offered_call": 0}


def tiers(*exts):
    return {"%s@%s" % (e, DOMAIN): {"level": 1, "position": i, "state": "Ready"} for i, e in enumerate(exts)}


class RoutingSummary(unittest.TestCase):
    ROWS = [agent("1001", {ACC: 5}), agent("1002")]

    def test_plain_queue(self):
        d = svc.decide_ring(self.ROWS, tiers("1001", "1002"), "top-down", 0, now=NOW, widen=False)
        self.assertEqual(d["routing"], {"round": 1, "rounds": 1, "skills": [], "caller": [], "bar": 0, "dropped": False, "waived": False, "caller_waived": False})

    def test_skills_named_and_bar(self):
        d = svc.decide_ring(self.ROWS, tiers("1001", "1002"), "top-down", 0, now=NOW, widen=True, step_seconds=30,
                            required_skills=[ACC], min_stars=3, caller_skills=[SPA])
        r = d["routing"]
        self.assertEqual((r["skills"], r["caller"], r["bar"], r["round"], r["rounds"]), (["Accounting"], ["Spanish"], 3, 1, 3))
        # nobody speaks Spanish, but 1001 holds Accounting: only the caller's choice is dropped
        self.assertTrue(r["caller_waived"]); self.assertFalse(r["waived"]); self.assertFalse(r["dropped"])

    def test_dropped_after_widening(self):
        d = svc.decide_ring(self.ROWS, tiers("1001", "1002"), "top-down", 61, now=NOW, widen=True, step_seconds=30,
                            required_skills=[ACC], min_stars=3)
        r = d["routing"]
        self.assertEqual((r["round"], r["rounds"], r["bar"]), (3, 3, 0))
        self.assertTrue(r["dropped"]); self.assertFalse(r["waived"])

    def test_unknown_skill_id_kept_as_id(self):
        d = svc.decide_ring(self.ROWS, tiers("1001", "1002"), "top-down", 0, now=NOW, widen=False, required_skills=["deadbeef"])
        self.assertEqual(d["routing"]["skills"], ["deadbeef"])


if __name__ == "__main__":
    unittest.main(verbosity=1)
