#!/usr/bin/env python3
"""A caller's menu choice adds a skill to the call. Run: python3 tests/caller_skill_test.py"""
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
    detail = {"name": "Person %s" % ext, "extension": ext, "user_uuid": "u-%s" % ext}
    if stars:
        detail["skills"] = list(stars.keys())
        detail["skill_stars"] = dict(stars)
        detail["skill_names"] = {ACC: "Accounting", SPA: "Spanish"}
    return {"name": "%s@%s" % (ext, DOMAIN), "contact": "user/%s@%s" % (ext, DOMAIN),
            "user_detail": detail, "status": "Available", "state": "Waiting",
            "last_bridge_end": 0, "talk_time": 0, "calls_answered": 0, "last_offered_call": 0}


def tiers(*exts):
    return {"%s@%s" % (e, DOMAIN): {"level": 1, "position": i, "state": "Ready"} for i, e in enumerate(exts)}


def names(d):
    return [r["name"].split("@")[0] for r in d["agents"]]


def ring(rows, order, waited=0, widen=False, required=(), min_stars=1, evaluation="ALL", caller=()):
    return svc.decide_ring(rows, tiers(*order), "top-down", waited, now=NOW, widen=widen, step_seconds=30,
                           required_skills=list(required), min_stars=min_stars, evaluation=evaluation,
                           caller_skills=list(caller))


class CallerSkill(unittest.TestCase):
    ROWS = [agent("1001", {ACC: 5}), agent("1002", {ACC: 4, SPA: 5}), agent("1003", {SPA: 3}), agent("1004")]
    ORDER = ["1001", "1002", "1003", "1004"]

    def test_no_choice_is_unchanged(self):
        d = ring(self.ROWS, self.ORDER, required=[ACC])
        self.assertEqual(names(d), ["1001", "1002"])

    def test_choice_on_top_of_the_queue_skill(self):
        d = ring(self.ROWS, self.ORDER, required=[ACC], caller=[SPA])
        self.assertEqual(names(d), ["1002"])
        self.assertIn("Spanish which the caller asked for", d["reason"])
        self.assertIn("Accounting", d["reason"])

    def test_choice_alone_on_a_queue_without_skills(self):
        d = ring(self.ROWS, self.ORDER, caller=[SPA])
        # best Spanish first: 1002 (5), 1003 (3)
        self.assertEqual(names(d), ["1002", "1003"])
        self.assertIn("which the caller asked for", d["reason"])

    def test_any_queue_skill_and_the_choice(self):
        d = ring(self.ROWS, self.ORDER, required=[ACC, SPA], evaluation="ANY", caller=[SPA])
        self.assertEqual(names(d), ["1002", "1003"])

    def test_nobody_speaks_it_waives_with_a_reason(self):
        rows = [agent("1001", {ACC: 5}), agent("1004")]
        d = ring(rows, ["1001", "1004"], caller=[SPA])
        self.assertEqual(names(d), ["1001", "1004"])
        self.assertIn("nobody on this queue holds", d["reason"])

    def test_choice_widens_like_a_queue_skill(self):
        d0 = ring(self.ROWS, self.ORDER, widen=True, caller=[SPA])
        self.assertEqual(names(d0), ["1002", "1003"])
        self.assertEqual(d0["steps"], 2)
        d1 = ring(self.ROWS, self.ORDER, waited=31, widen=True, caller=[SPA])
        self.assertEqual(len(names(d1)), 4)
        self.assertIn("dropped", d1["reason"])

    def test_bar_applies_to_the_choice(self):
        d = ring(self.ROWS, self.ORDER, min_stars=4, caller=[SPA])
        self.assertEqual(names(d), ["1002"])


if __name__ == "__main__":
    unittest.main(verbosity=1)
