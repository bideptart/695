"""MCM_CAMPAIGN_SESSION_MODE_V1 - the PATCHED dialplan_service.person_call_plan.

Run from a folder holding the patched dialplan_service.py, its sibling
modules and campaign_session.py (the kit script builds one from copies):

    cd <copy> && python3 -B dialplan_plan_test.py

No database, switch or HTTP is used: person_call_plan is given the record
directly, with no domain (so the "already on a call" check is skipped).
"""
import io
import os
import re
import sys
import time
import unittest
from contextlib import redirect_stdout

sys.path.insert(0, os.getcwd())

import dialplan_service as d  # noqa: E402

MARK = "MCM_CAMPAIGN_SESSION_MODE_V1"
SRC = open(d.__file__, encoding="utf-8").read()
OUTSIDE = "+15550001111"
PRIORITY = "+13159616248"


def session(until_in=600, mode="protected"):
    return {"mode": mode, "campaign_id": "6ad0852c7e1b8fc9021fbee0",
            "until": time.time() + until_in, "set_at": time.time()}


def plan(fw, caller=None, internal=False, priority_from=None, settings=None):
    rec = {"settings": settings or {}, "call_forwarding": fw}
    return d.person_call_plan(rec, "1000", 30, internal=internal, caller=caller, priority_from=priority_from)


class PatchedPlan(unittest.TestCase):
    def test_marker_and_rule_present(self):
        self.assertIn(MARK, SRC)
        self.assertEqual(SRC.count('"protected campaign session"'), 1)
        self.assertIsNotNone(d._mcm_csm_active, "campaign_session.py is importable next to the dialplan")

    def test_outside_caller_goes_to_own_voicemail(self):
        p = plan({"campaign_session": session()}, caller=OUTSIDE)
        self.assertEqual(p["rule"], "protected campaign session")
        self.assertEqual(p["reroute"]["type"], "VOICEMAIL")
        self.assertEqual(p["reroute"]["value"], "1000")

    def test_transfer_without_caller_still_rings(self):
        for caller in ("", None):
            p = plan({"campaign_session": session()}, caller=caller)
            self.assertIsNone(p["reroute"], repr(caller))

    def test_colleague_still_rings(self):
        p = plan({"campaign_session": session()}, internal=True, priority_from="7242")
        self.assertIsNone(p["reroute"])
        p = plan({"campaign_session": session()}, caller=OUTSIDE, internal=True)
        self.assertIsNone(p["reroute"], "internal wins even with a caller")

    def test_priority_caller_still_rings(self):
        fw = {"campaign_session": session(),
              "priority_callers": {"enabled": True, "list": [{"number": PRIORITY}]}}
        self.assertIsNone(plan(fw, caller=PRIORITY)["reroute"])
        self.assertEqual(plan(fw, caller=OUTSIDE)["rule"], "protected campaign session", "CONTROL")

    def test_expired_blended_or_garbage_session_rings(self):
        for s in (session(until_in=-1), session(mode="off"), session(mode="blended"), session(until_in=99999),
                  "protected", None, {"mode": "protected", "until": "soon"}):
            p = plan({"campaign_session": s}, caller=OUTSIDE)
            self.assertIsNone(p["reroute"], repr(s))
        self.assertIsNone(plan({}, caller=OUTSIDE)["reroute"], "no session at all")

    def test_presence_checks_still_come_first(self):
        p = plan({"status": "dnd", "campaign_session": session()}, caller=OUTSIDE)
        self.assertEqual(p["rule"], "do not disturb")

    def test_comes_before_block_list_and_forward_all(self):
        fwd = {"enabled": True, "type": "EXTENSION", "value": "2000", "name": "Desk", "personal": False}
        p = plan({"forward_calls": fwd, "campaign_session": session()}, caller=OUTSIDE)
        self.assertEqual(p["rule"], "protected campaign session")
        p = plan({"forward_calls": fwd}, caller=OUTSIDE)
        self.assertEqual(p["rule"], "forward all calls", "CONTROL: without a session forward-all applies")

    def test_missing_module_means_no_rule_logged_once(self):
        saved, saved_warned = d._mcm_csm_active, d._mcm_csm_warned
        try:
            d._mcm_csm_active, d._mcm_csm_warned = None, False
            out = io.StringIO()
            with redirect_stdout(out):
                p1 = plan({"campaign_session": session()}, caller=OUTSIDE)
                p2 = plan({"campaign_session": session()}, caller=OUTSIDE)
            self.assertIsNone(p1["reroute"])
            self.assertIsNone(p2["reroute"])
            self.assertEqual(out.getvalue().count("campaign_session.py not loaded"), 1)
        finally:
            d._mcm_csm_active, d._mcm_csm_warned = saved, saved_warned

    def test_judge_that_raises_means_no_rule(self):
        saved = d._mcm_csm_active
        try:
            def boom(_fw):
                raise RuntimeError("boom")
            d._mcm_csm_active = boom
            self.assertIsNone(plan({"campaign_session": session()}, caller=OUTSIDE)["reroute"])
        finally:
            d._mcm_csm_active = saved


class CallSites(unittest.TestCase):
    """What reaches person_call_plan, read from the source (these lines are
    not edited by the kit; the test fails if a later build changes them)."""

    def calls(self):
        return [m.start() for m in re.finditer(r"person_call_plan\(", SRC) if not SRC[m.start() - 4:m.start()] == "def "]

    def snippet(self, at, n=400):
        return SRC[at:at + n]

    def test_three_call_sites(self):
        self.assertEqual(len(self.calls()), 3)

    def test_did_extension_path_passes_the_caller(self):
        hits = [c for c in self.calls() if "caller=(\"\" if transfer else (params.get(\"Caller-Caller-ID-Number\")" in self.snippet(c)]
        self.assertEqual(len(hits), 1)
        self.assertIn('if route_type == "EXTENSION":', SRC[hits[0] - 400:hits[0]])

    def test_transfer_fallback_passes_no_caller(self):
        hits = [c for c in self.calls() if "target_ext, ring_seconds)" in self.snippet(c, 160)]
        self.assertEqual(len(hits), 1)
        self.assertNotIn("caller=", self.snippet(hits[0], 160))
        self.assertIn("def transfer_fallback_actions(", SRC[hits[0] - 2000:hits[0]])

    def test_extension_to_extension_is_internal(self):
        hits = [c for c in self.calls() if "internal=True" in self.snippet(c, 260)]
        self.assertEqual(len(hits), 1)
        end = SRC.index("priority_from=caller_ext)", hits[0])
        self.assertLess(end - hits[0], 260)
        self.assertNotIn("caller=", SRC[hits[0]:end], "a colleague call passes no outside caller")
        self.assertIn("if is_extension:", SRC[hits[0] - 2000:hits[0]])

    def test_queue_and_campaign_legs_do_not_use_person_call_plan(self):
        for fn in ("def build_campaign_dialplan(", "def build_queue_callback_dialplan("):
            start = SRC.index(fn)
            end = SRC.find("\ndef ", start + 1)
            self.assertNotIn("person_call_plan(", SRC[start:end], fn)


if __name__ == "__main__":
    unittest.main(verbosity=2)
