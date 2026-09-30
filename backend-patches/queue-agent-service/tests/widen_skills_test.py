#!/usr/bin/env python3
"""Widening lowers the skill bar as it adds tiers.

Run:  python3 tests/widen_skills_test.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import queue_agent_service as svc  # noqa: E402

NOW = 1_800_000_000
DOMAIN = "co.example.com"
ACC = "6aa0ed852a09c9ea8585d467"


def agent(ext, stars=None):
    detail = {"name": "Person %s" % ext, "extension": ext, "user_uuid": "u-%s" % ext}
    if stars:
        detail["skills"] = list(stars.keys())
        detail["skill_stars"] = dict(stars)
        detail["skill_names"] = {ACC: "Accounting"}
    return {
        "name": "%s@%s" % (ext, DOMAIN), "contact": "user/%s@%s" % (ext, DOMAIN),
        "user_detail": detail, "status": "Available", "state": "Waiting",
        "last_bridge_end": 0, "talk_time": 0, "calls_answered": 0, "last_offered_call": 0,
    }


def tiers(levels):
    """{ext: level}"""
    return {"%s@%s" % (e, DOMAIN): {"level": lvl, "position": i, "state": "Ready"}
            for i, (e, lvl) in enumerate(levels.items())}


def names(d):
    return [r["name"].split("@")[0] for r in d["agents"]]


def ring(rows, levels, waited, widen=True, min_stars=1, required=(ACC,), step=30):
    return svc.decide_ring(rows, tiers(levels), "top-down", waited, now=NOW, widen=widen,
                           step_seconds=step, required_skills=list(required),
                           min_stars=min_stars, evaluation="ALL")


class Stages(unittest.TestCase):
    def test_stages(self):
        self.assertEqual(svc.skill_stages(1), [1, 0])
        self.assertEqual(svc.skill_stages(3), [3, 1, 0])
        self.assertEqual(svc.skill_stages(9), [5, 1, 0])
        self.assertEqual(svc.skill_stages(None), [1, 0])


class Ladder(unittest.TestCase):
    # 1001 tier1 5 stars, 1002 tier1 2 stars, 1003 tier1 no skill, 1004 tier2 4 stars, 1005 tier2 no skill
    ROWS = [agent("1001", {ACC: 5}), agent("1002", {ACC: 2}), agent("1003"),
            agent("1004", {ACC: 4}), agent("1005")]
    LEVELS = {"1001": 1, "1002": 1, "1003": 1, "1004": 2, "1005": 2}

    def test_ring_one_is_tier_one_at_the_bar(self):
        d = ring(self.ROWS, self.LEVELS, 0, min_stars=3)
        self.assertEqual(names(d), ["1001"])
        self.assertEqual((d["step"], d["steps"]), (1, 3))
        self.assertEqual(d["changes_in_seconds"], 30)
        self.assertIn("at 3+ stars", d["reason"])

    def test_ring_two_adds_tier_two_and_drops_to_one_star(self):
        d = ring(self.ROWS, self.LEVELS, 31, min_stars=3)
        # tier 1-2 holders at 1+ star, best first: 1001 (5), 1004 (4), 1002 (2)
        self.assertEqual(names(d), ["1001", "1004", "1002"])
        self.assertEqual((d["step"], d["steps"]), (2, 3))
        self.assertIn("Round 2 of 3", d["reason"])
        self.assertIn("2 without it held back", d["reason"])

    def test_ring_three_drops_the_requirement(self):
        d = ring(self.ROWS, self.LEVELS, 61, min_stars=3)
        self.assertEqual(sorted(names(d)), ["1001", "1002", "1003", "1004", "1005"])
        self.assertIn("skill requirement dropped", d["reason"])
        self.assertIsNone(d["changes_in_seconds"])

    def test_min_one_star_has_two_rings(self):
        d0 = ring(self.ROWS, self.LEVELS, 0, min_stars=1)
        self.assertEqual(names(d0), ["1001", "1002"])
        self.assertEqual(d0["steps"], 2)
        d1 = ring(self.ROWS, self.LEVELS, 31, min_stars=1)
        self.assertEqual(sorted(names(d1)), ["1001", "1002", "1003", "1004", "1005"])

    def test_no_skills_widens_exactly_as_before(self):
        d0 = ring(self.ROWS, self.LEVELS, 0, required=())
        self.assertEqual(names(d0), ["1001", "1002", "1003"])
        self.assertEqual(d0["steps"], 2)
        d1 = ring(self.ROWS, self.LEVELS, 31, required=())
        self.assertEqual(len(names(d1)), 5)

    def test_widening_off_keeps_the_bar_for_ever(self):
        d = ring(self.ROWS, self.LEVELS, 600, widen=False, min_stars=3)
        # all tiers open, but the bar never drops: 1001 (5) and 1004 (4) only
        self.assertEqual(names(d), ["1001", "1004"])
        # "steps" still counts the tiers, as it did before skills existed
        self.assertEqual(d["steps"], 2)
        self.assertNotIn("dropped", d["reason"])

    def test_nobody_at_the_bar_waives_that_ring(self):
        rows = [agent("1001", {ACC: 2}), agent("1002")]
        d = ring(rows, {"1001": 1, "1002": 1}, 0, min_stars=4)
        self.assertEqual(names(d), ["1001", "1002"])
        self.assertIn("ignored", d["reason"])
        # ring 2 (1+ star) is met by 1001, so 1002 is held back there
        d2 = ring(rows, {"1001": 1, "1002": 1}, 31, min_stars=4)
        self.assertEqual(names(d2), ["1001"])


if __name__ == "__main__":
    unittest.main(verbosity=1)
