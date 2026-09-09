#!/usr/bin/env python3
"""Only the unsatisfiable part of the requirement is dropped.
Run: python3 tests/partial_waive_test.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import queue_agent_service as svc  # noqa: E402

NOW = 1_800_000_000
DOMAIN = "co.example.com"
ACC, SPA = "6aa0ed852a09c9ea8585d467", "6aa0ed852a09c9ea8585d470"


def agent(ext, stars=None):
    detail = {"name": "P" + ext, "extension": ext, "user_uuid": "u-" + ext}
    if stars:
        detail["skills"] = list(stars); detail["skill_stars"] = dict(stars)
        detail["skill_names"] = {ACC: "Accounting", SPA: "Spanish"}
    return {"name": "%s@%s" % (ext, DOMAIN), "contact": "user/%s@%s" % (ext, DOMAIN), "user_detail": detail,
            "status": "Available", "state": "Waiting", "last_bridge_end": 0, "talk_time": 0,
            "calls_answered": 0, "last_offered_call": 0}


def tiers(*e):
    return {"%s@%s" % (x, DOMAIN): {"level": 1, "position": i, "state": "Ready"} for i, x in enumerate(e)}


def names(d):
    return [r["name"].split("@")[0] for r in d["agents"]]


def ring(rows, order, required=(), caller=(), min_stars=1):
    return svc.decide_ring(rows, tiers(*order), "top-down", 0, now=NOW, widen=False,
                           required_skills=list(required), min_stars=min_stars,
                           evaluation="ALL", caller_skills=list(caller))


class PartialWaive(unittest.TestCase):
    def test_caller_choice_dropped_queue_skill_kept(self):
        rows = [agent("1001", {ACC: 5}), agent("1002", {ACC: 2}), agent("1003")]
        d = ring(rows, ["1001", "1002", "1003"], required=[ACC], caller=[SPA])
        self.assertEqual(names(d), ["1001", "1002"])
        self.assertIn("nobody here holds Spanish, which the caller asked for", d["reason"])
        self.assertIn("needs Accounting", d["reason"])
        self.assertTrue(d["routing"]["caller_waived"])
        self.assertFalse(d["routing"]["waived"])

    def test_everything_waived_when_the_queue_skill_is_unheld_too(self):
        rows = [agent("1001"), agent("1002")]
        d = ring(rows, ["1001", "1002"], required=[ACC], caller=[SPA])
        self.assertEqual(names(d), ["1001", "1002"])
        self.assertIn("so the skill requirement was ignored", d["reason"])
        self.assertTrue(d["routing"]["waived"])

    def test_caller_choice_alone_still_waives_whole(self):
        rows = [agent("1001", {ACC: 5}), agent("1002")]
        d = ring(rows, ["1001", "1002"], caller=[SPA])
        self.assertEqual(names(d), ["1001", "1002"])
        self.assertTrue(d["routing"]["waived"])
        self.assertFalse(d["routing"]["caller_waived"])

    def test_satisfiable_combination_is_untouched(self):
        rows = [agent("1001", {ACC: 5, SPA: 4}), agent("1002", {ACC: 5}), agent("1003")]
        d = ring(rows, ["1001", "1002", "1003"], required=[ACC], caller=[SPA])
        self.assertEqual(names(d), ["1001"])
        self.assertFalse(d["routing"]["caller_waived"])
        self.assertFalse(d["routing"]["waived"])


if __name__ == "__main__":
    unittest.main(verbosity=1)
