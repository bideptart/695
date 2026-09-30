#!/usr/bin/env python3
"""Skills in categories: "Spanish or French, AND Billing", each row on its own clock.

Run:  python3 tests/skill_categories_test.py
No database, no network: decide_ring() is exercised directly."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import queue_agent_service as svc  # noqa: E402

NOW = 1_800_000_000
DOMAIN = "co.example.com"
SPA, FRA, BIL, ACC = "s1", "f1", "b1", "a1"
NAMES = {SPA: "Spanish", FRA: "French", BIL: "Billing", ACC: "Accounting"}


def agent(ext, stars=None, status="Available", state="Waiting"):
    detail = {"name": "Person %s" % ext, "extension": ext, "user_uuid": "u-%s" % ext}
    if stars:
        detail["skills"] = list(stars.keys())
        detail["skill_stars"] = dict(stars)
        detail["skill_names"] = dict(NAMES)
    return {
        "name": "%s@%s" % (ext, DOMAIN), "contact": "user/%s@%s" % (ext, DOMAIN),
        "user_detail": detail, "status": status, "state": state,
        "last_bridge_end": 0, "talk_time": 0, "calls_answered": 0, "last_offered_call": 0,
    }


def tiers(*exts):
    return {"%s@%s" % (e, DOMAIN): {"level": 1, "position": i, "state": "Ready"} for i, e in enumerate(exts)}


def names(decision):
    return [r["name"].split("@")[0] for r in decision["agents"]]


def row(skills, min_stars=3, match="ANY", weight=1, relax="never", after=0, name="Row"):
    return {"category_id": "c-" + name, "category_name": name, "skill_ids": list(skills),
            "min_stars": min_stars, "match": match, "weight": weight,
            "relax": {"after_seconds": after, "to": relax}}


LANG = row([SPA, FRA], 3, weight=2, name="Language")
KNOW = row([BIL], 3, relax="one_star_then_drop", after=60, name="Customer service")


def ring(rows, order, requirements, waited=0, caller=(), mode="best_first", widen=False, strategy="top-down"):
    spec, _ = svc.queue_requirements({"settings": {"routing": {"requirements": requirements, "order": mode}}})
    return svc.decide_ring(rows, tiers(*order), strategy, waited, now=NOW, widen=widen,
                           step_seconds=30, caller_skills=list(caller), requirements=spec, order=mode)


class Reading(unittest.TestCase):
    def test_absent_means_legacy(self):
        self.assertEqual(svc.queue_requirements({}), (None, "best_first"))
        self.assertEqual(svc.queue_requirements({"settings": {"routing": {"required_skills": [SPA]}}}), (None, "best_first"))
        self.assertEqual(svc.queue_requirements({"settings": {"routing": {"requirements": []}}}), (None, "best_first"))

    def test_rows_are_read_and_clamped(self):
        q = {"settings": {"routing": {"order": "FAIR", "requirements": [
            {"category_name": "Language", "skill_ids": [SPA, SPA, " ", FRA], "min_stars": 9, "match": "any",
             "weight": 0, "relax": {"after_seconds": -5, "to": "bogus"}},
            {"skill_ids": []},
            "junk",
        ]}}}
        rows, order = svc.queue_requirements(q)
        self.assertEqual(order, "fair")
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["skills"], [SPA, FRA])
        self.assertEqual((rows[0]["min_stars"], rows[0]["match"], rows[0]["weight"], rows[0]["relax"], rows[0]["after"]),
                         (5, "ANY", 1, "never", 0))

    def test_settings_as_text(self):
        q = {"settings": '{"routing": {"requirements": [{"skill_ids": ["%s"], "min_stars": 2}]}}' % BIL}
        rows, _ = svc.queue_requirements(q)
        self.assertEqual(rows[0]["skills"], [BIL])
        self.assertEqual(rows[0]["min_stars"], 2)


class Qualify(unittest.TestCase):
    """Maria: Spanish 4, French 2, Billing 3. Diego: Spanish 5, Billing 3 (busy).
    Anne: French 4, Billing 4. Tom: Spanish 2, Billing 5. Priya: Spanish 5, no billing."""

    def people(self):
        return [
            agent("1001", {SPA: 4, FRA: 2, BIL: 3}),
            agent("1002", {SPA: 5, BIL: 3}, status="In a queue call", state="In a queue call"),
            agent("1003", {FRA: 4, BIL: 4}),
            agent("1004", {SPA: 2, BIL: 5}),
            agent("1005", {SPA: 5}),
        ]

    def test_all_rows_must_be_met_best_fit_first(self):
        d = ring(self.people(), ["1005", "1004", "1003", "1001", "1002"], [LANG, KNOW])
        # Maria 4*2+3 = 11, Anne 4*2+4 = 12 -> Anne first; Tom (Spanish 2) and Priya (no billing) out
        self.assertEqual(names(d), ["1003", "1001"])
        self.assertIn("needs Spanish or French at 3+ stars, and Billing at 3+ stars", d["reason"])
        self.assertIn("2 without it held back", d["reason"])
        self.assertEqual([r["state"] for r in d["routing"]["rows"]], ["held", "held"])
        self.assertEqual(d["routing"]["skills"], ["Spanish", "French", "Billing"])
        self.assertEqual(d["routing"]["bar"], 3)

    def test_weight_changes_order_not_who(self):
        lang1 = dict(LANG, weight=1)
        know3 = dict(KNOW, weight=3)
        d = ring(self.people(), ["1001", "1003"], [lang1, know3])
        self.assertEqual(names(d), ["1003", "1001"])   # Anne: 4+12=16 vs Maria: 4+9=13
        d = ring(self.people(), ["1001", "1003"], [dict(LANG, weight=5), dict(KNOW, weight=1)])
        self.assertEqual(names(d), ["1003", "1001"])   # Anne 4*5+4=24 vs Maria 4*5+3=23
        d = ring(self.people(), ["1001", "1003"], [dict(LANG, skill_ids=[SPA], weight=5), dict(KNOW, weight=1)])
        self.assertEqual(names(d), ["1001"])           # only Maria speaks Spanish

    def test_fair_order_keeps_the_strategy(self):
        d = ring(self.people(), ["1001", "1003"], [LANG, KNOW], mode="fair")
        self.assertEqual(names(d), ["1001", "1003"])
        d = ring(self.people(), ["1001", "1003"], [LANG, KNOW], mode="best_first")
        self.assertEqual(names(d), ["1003", "1001"])

    def test_all_inside_a_row(self):
        both = row([SPA, FRA], 2, match="ALL", name="Language")
        d = ring(self.people(), ["1001", "1003", "1005"], [both])
        self.assertEqual(names(d), ["1001"])
        self.assertIn("Spanish and French at 2+ stars", d["reason"])


class CallerNarrows(unittest.TestCase):
    def people(self):
        return [agent("1001", {SPA: 4, BIL: 3}), agent("1003", {FRA: 4, BIL: 4}), agent("1005", {SPA: 5})]

    def test_menu_choice_narrows_the_language_row(self):
        d = ring(self.people(), ["1003", "1001"], [LANG, KNOW])
        self.assertEqual(names(d), ["1003", "1001"])          # no choice: Anne (French) is fine
        d = ring(self.people(), ["1003", "1001"], [LANG, KNOW], caller=[SPA])
        self.assertEqual(names(d), ["1001"])                  # pressed Spanish: Anne is not
        self.assertIn("Spanish (the caller's choice) at 3+ stars, and Billing", d["reason"])
        self.assertEqual(d["routing"]["caller"], ["Spanish"])
        self.assertEqual(d["routing"]["skills"], ["Spanish", "French", "Billing"])
        self.assertFalse(d["routing"]["caller_waived"])
        self.assertEqual(len(d["routing"]["rows"]), 2)        # narrowing adds no row

    def test_choice_outside_every_row_is_a_row_of_its_own(self):
        d = ring(self.people(), ["1003", "1001"], [KNOW], caller=[SPA])
        self.assertEqual(names(d), ["1001"])
        self.assertIn("Spanish which the caller asked for", d["reason"])
        self.assertEqual(len(d["routing"]["rows"]), 2)
        self.assertTrue(d["routing"]["rows"][1]["caller"])

    def test_narrowing_gives_way_when_nobody_speaks_it(self):
        people = [agent("1003", {FRA: 4, BIL: 4}), agent("1004", {FRA: 3, BIL: 5})]
        d = ring(people, ["1004", "1003"], [LANG, KNOW], caller=[SPA])
        self.assertEqual(names(d), ["1003", "1004"])          # French speakers (Anne scores 12, 1004 11), billing kept
        self.assertTrue(d["routing"]["caller_waived"])
        self.assertFalse(d["routing"]["waived"])
        self.assertIn("nobody here holds Spanish, which the caller asked for", d["reason"])
        self.assertIn("needs Spanish or French at 3+ stars, and Billing", d["reason"])
        self.assertEqual(d["routing"]["caller"], ["Spanish"])


class OwnClock(unittest.TestCase):
    def people(self):
        return [agent("1001", {SPA: 4, BIL: 3}), agent("1006", {SPA: 4, BIL: 1}), agent("1005", {SPA: 5}),
                agent("1003", {FRA: 4, BIL: 4})]

    def test_rows_relax_independently(self):
        order = ["1005", "1006", "1001"]
        d0 = ring(self.people(), order, [LANG, KNOW], waited=0, caller=[SPA])
        self.assertEqual(names(d0), ["1001"])
        self.assertEqual(d0["changes_in_seconds"], 60)
        d1 = ring(self.people(), order, [LANG, KNOW], waited=61, caller=[SPA])
        self.assertEqual(names(d1), ["1001", "1006"])        # billing at 1 star now counts
        self.assertEqual([r["state"] for r in d1["routing"]["rows"]], ["held", "relaxed"])
        self.assertEqual(d1["routing"]["bar"], 1)
        self.assertEqual(d1["changes_in_seconds"], 59)
        d2 = ring(self.people(), order, [LANG, KNOW], waited=121, caller=[SPA])
        # billing gone, Spanish still required; 1006 and 1001 tie on Spanish 4 and keep the queue's order
        self.assertEqual(names(d2), ["1005", "1006", "1001"])
        self.assertEqual([r["state"] for r in d2["routing"]["rows"]], ["held", "dropped"])
        self.assertIn("Billing dropped for now", d2["reason"])
        self.assertFalse(d2["routing"]["dropped"])
        self.assertIsNone(d2["changes_in_seconds"])

    def test_never_holds_for_the_whole_wait(self):
        d = ring(self.people(), ["1003", "1001"], [LANG, KNOW], waited=9999, caller=[SPA])
        self.assertNotIn("1003", names(d))                    # still no French-only agent
        self.assertIn("1001", names(d))

    def test_everything_dropped_reads_as_dropped(self):
        both = [row([SPA], 3, relax="drop", after=30, name="Language"), row([BIL], 3, relax="drop", after=30)]
        d = ring(self.people(), ["1003", "1001"], both, waited=31)
        self.assertEqual(sorted(names(d)), ["1001", "1003", "1005", "1006"])
        self.assertTrue(d["routing"]["dropped"])
        self.assertIn("skill requirement dropped for this round", d["reason"])

    def test_ladder_rows_follow_the_ring(self):
        lad = row([BIL], 3, relax="ladder", name="Customer service")
        people = [agent("1001", {SPA: 4, BIL: 3}), agent("1006", {SPA: 4, BIL: 1})]
        d0 = ring(people, ["1006", "1001"], [lad], waited=0, widen=True)
        self.assertEqual(names(d0), ["1001"])
        d1 = ring(people, ["1006", "1001"], [lad], waited=31, widen=True)
        self.assertEqual(names(d1), ["1001", "1006"])
        self.assertIn("Round 2 of 3", d1["reason"])


class SetAside(unittest.TestCase):
    def test_a_row_nobody_holds_is_set_aside_alone(self):
        people = [agent("1001", {SPA: 4}), agent("1003", {FRA: 4}), agent("1007", {ACC: 5})]
        d = ring(people, ["1007", "1003", "1001"], [LANG, KNOW])
        self.assertEqual(names(d), ["1003", "1001"])          # language still enforced
        self.assertTrue(d["routing"]["waived"])
        self.assertIn("nobody here holds Billing at 3+ stars, so it was set aside", d["reason"])
        self.assertEqual([r["state"] for r in d["routing"]["rows"]], ["held", "waived"])

    def test_nobody_holds_anything(self):
        people = [agent("1007", {ACC: 5}), agent("1008")]
        d = ring(people, ["1008", "1007"], [LANG, KNOW])
        self.assertEqual(names(d), ["1008", "1007"])
        self.assertTrue(d["routing"]["waived"])
        self.assertIn("so the skill requirement was ignored", d["reason"])

    def test_rows_held_apart_but_not_together(self):
        people = [agent("1001", {SPA: 4}), agent("1004", {BIL: 5})]
        d = ring(people, ["1004", "1001"], [LANG, KNOW])     # language weighs 2, billing 1
        self.assertEqual(names(d), ["1001"])                  # billing set aside, Spanish kept
        self.assertEqual([r["state"] for r in d["routing"]["rows"]], ["held", "waived"])
        d = ring(people, ["1004", "1001"], [dict(LANG, weight=1), dict(KNOW, weight=3)])
        self.assertEqual(names(d), ["1004"])                  # the lighter row gives way


class LegacyUnchanged(unittest.TestCase):
    def test_flat_list_is_one_ladder_row(self):
        rows = [agent("1001", {ACC: 3}), agent("1002"), agent("1003", {ACC: 5})]
        d = svc.decide_ring(rows, tiers("1001", "1002", "1003"), "top-down", 0, now=NOW, widen=False,
                            required_skills=[ACC], min_stars=3, evaluation="ALL")
        self.assertEqual(names(d), ["1003", "1001"])
        self.assertIn("needs Accounting at 3+ stars", d["reason"])
        self.assertEqual(d["routing"]["rows"][0]["state"], "held")
        self.assertNotIn("rows", svc.decide_ring(rows, tiers("1001"), "top-down", 0, now=NOW, widen=False)["routing"])


if __name__ == "__main__":
    unittest.main(verbosity=1)
