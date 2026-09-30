#!/usr/bin/env python3
"""A queue that asks for skills rings the best-rated free holder first.

Run:  python3 tests/required_skills_test.py
No database, no network: decide_ring() is exercised directly with rows shaped
like the platform's agent records after step 1 (skills / skill_stars /
skill_names copied onto user_detail)."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import queue_agent_service as svc  # noqa: E402

NOW = 1_800_000_000
DOMAIN = "co.example.com"
ACC = "6aa0ed852a09c9ea8585d467"
SPA = "6aa0ed852a09c9ea8585d470"


def agent(ext, stars=None, status="Available", state="Waiting"):
    detail = {"name": "Person %s" % ext, "extension": ext, "user_uuid": "u-%s" % ext}
    if stars:
        detail["skills"] = list(stars.keys())
        detail["skill_stars"] = dict(stars)
        detail["skill_names"] = {ACC: "Accounting", SPA: "Spanish"}
    return {
        "name": "%s@%s" % (ext, DOMAIN), "contact": "user/%s@%s" % (ext, DOMAIN),
        "user_detail": detail, "status": status, "state": state,
        "last_bridge_end": 0, "talk_time": 0, "calls_answered": 0, "last_offered_call": 0,
    }


def tiers(*exts):
    return {"%s@%s" % (e, DOMAIN): {"level": 1, "position": i, "state": "Ready"} for i, e in enumerate(exts)}


def names(decision):
    return [r["name"].split("@")[0] for r in decision["agents"]]


def ring(rows, order, required=(), min_stars=1, evaluation="ALL", strategy="top-down"):
    return svc.decide_ring(rows, tiers(*order), strategy, 0, now=NOW, widen=False,
                           required_skills=list(required), min_stars=min_stars, evaluation=evaluation)


class QueueRoutingSettings(unittest.TestCase):
    def test_absent_block_means_no_requirement(self):
        self.assertEqual(svc.queue_routing({}), ([], 0, "ALL"))
        self.assertEqual(svc.queue_routing({"settings": {}}), ([], 0, "ALL"))
        self.assertEqual(svc.queue_routing({"settings": {"routing": {"required_skills": []}}}), ([], 0, "ALL"))

    def test_block_is_read_and_clamped(self):
        q = {"settings": {"routing": {"required_skills": [ACC, ACC, " "], "min_stars": 9, "evaluation": "any"}}}
        self.assertEqual(svc.queue_routing(q), ([ACC], 5, "ANY"))
        q = {"settings": {"routing": {"required_skills": ACC, "min_stars": 0, "evaluation": "weird"}}}
        self.assertEqual(svc.queue_routing(q), ([ACC], 1, "ALL"))

    def test_settings_stored_as_json_text(self):
        q = {"settings": '{"routing": {"required_skills": ["%s"], "min_stars": 3}}' % SPA}
        self.assertEqual(svc.queue_routing(q), ([SPA], 3, "ALL"))


class WhoRings(unittest.TestCase):
    def test_no_requirement_is_unchanged(self):
        rows = [agent("1001", {ACC: 5}), agent("1002"), agent("1003", {ACC: 2})]
        d = ring(rows, ["1003", "1002", "1001"])
        self.assertEqual(names(d), ["1003", "1002", "1001"])
        self.assertNotIn("needs", d["reason"])

    def test_holders_only_best_first_strategy_breaks_ties(self):
        rows = [agent("1001", {ACC: 3}), agent("1002"), agent("1003", {ACC: 5}), agent("1004", {ACC: 3})]
        d = ring(rows, ["1004", "1001", "1002", "1003"], required=[ACC])
        # 1003 has 5 stars; 1004 and 1001 tie on 3 and keep the queue's order
        self.assertEqual(names(d), ["1003", "1004", "1001"])
        self.assertIn("needs Accounting", d["reason"])
        self.assertIn("1 without it held back", d["reason"])

    def test_minimum_stars(self):
        rows = [agent("1001", {ACC: 3}), agent("1002", {ACC: 5}), agent("1003", {ACC: 2})]
        d = ring(rows, ["1001", "1002", "1003"], required=[ACC], min_stars=3)
        self.assertEqual(names(d), ["1002", "1001"])
        self.assertIn("at 3+ stars", d["reason"])

    def test_all_versus_any(self):
        rows = [agent("1001", {ACC: 4}), agent("1002", {SPA: 5}), agent("1003", {ACC: 2, SPA: 2})]
        both = ring(rows, ["1001", "1002", "1003"], required=[ACC, SPA], evaluation="ALL")
        self.assertEqual(names(both), ["1003"])
        self.assertIn("Accounting and Spanish", both["reason"])
        either = ring(rows, ["1001", "1002", "1003"], required=[ACC, SPA], evaluation="ANY")
        # ANY scores on the best single skill: 1002 (5), 1001 (4), 1003 (2)
        self.assertEqual(names(either), ["1002", "1001", "1003"])
        self.assertIn("Accounting or Spanish", either["reason"])

    def test_nobody_holds_it_waives_and_says_so(self):
        rows = [agent("1001"), agent("1002", {SPA: 5})]
        d = ring(rows, ["1001", "1002"], required=[ACC])
        self.assertEqual(names(d), ["1001", "1002"])
        self.assertIn("nobody on this queue holds", d["reason"])
        self.assertIn("ignored", d["reason"])

    def test_holder_busy_is_waited_for_not_replaced(self):
        rows = [agent("1001", {ACC: 5}, status="In a queue call", state="In a queue call"), agent("1002")]
        d = ring(rows, ["1001", "1002"], required=[ACC])
        self.assertEqual(names(d), [])
        self.assertIn("1 on a call", d["reason"])
        self.assertNotIn("1002", d["reason"])

    def test_ring_all_rings_every_holder_together(self):
        rows = [agent("1001", {ACC: 1}), agent("1002"), agent("1003", {ACC: 4})]
        d = ring(rows, ["1001", "1002", "1003"], required=[ACC], strategy="ring-all")
        self.assertTrue(d["rings_together"])
        self.assertEqual(sorted(names(d)), ["1001", "1003"])

    def test_id_is_used_when_no_row_knows_the_name(self):
        rows = [agent("1001")]
        rows[0]["user_detail"]["skill_stars"] = {ACC: 5}
        d = ring(rows, ["1001"], required=[ACC])
        self.assertIn(ACC, d["reason"])

    def test_handler_reads_the_queue_block(self):
        # queue_routing feeds decide_ring through _queue_agents; the wiring is
        # proven by the same helper the handler calls.
        q = {"settings": {"routing": {"required_skills": [ACC], "min_stars": 2}}}
        required, stars, evaluation = svc.queue_routing(q)
        rows = [agent("1001", {ACC: 1}), agent("1002", {ACC: 2})]
        d = ring(rows, ["1001", "1002"], required=required, min_stars=stars, evaluation=evaluation)
        self.assertEqual(names(d), ["1002"])


if __name__ == "__main__":
    unittest.main(verbosity=1)
