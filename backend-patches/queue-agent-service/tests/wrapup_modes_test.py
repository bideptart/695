#!/usr/bin/env python3
"""The wrap-up rule saved on a queue decides when a person is free again.

Runs against any copy of the service:
    QAS_PATH=/path/to/patched/queue_agent_service.py python3 tests/wrapup_modes_test.py
Without QAS_PATH it loads ../queue_agent_service.py (the checked-in copy).
"""
import importlib.util
import json
import os
import sys
import threading
import unittest
from http.server import ThreadingHTTPServer
from urllib.request import Request, urlopen

HERE = os.path.dirname(os.path.abspath(__file__))
PATH = os.environ.get("QAS_PATH") or os.path.join(os.path.dirname(HERE), "queue_agent_service.py")
sys.path.insert(0, os.path.dirname(os.path.abspath(PATH)))  # queue_exit.py lives beside the service
spec = importlib.util.spec_from_file_location("queue_agent_service", PATH)
svc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(svc)

NOW = 1_800_000_000


def row(**kw):
    base = {"name": "1001@co.example.com", "contact": "user/1001_web@co.example.com",
            "status": "Available", "state": "Waiting",
            "last_bridge_start": NOW - 100, "last_bridge_end": NOW - 10, "wrap_up_time": 30}
    base.update(kw)
    return base


class WrapWindow(unittest.TestCase):
    """duty_state() and seconds_until_free() per rule, with the timer at 30 s
    and the call having ended 10 s ago."""

    def state(self, **kw):
        return svc.duty_state(row(**kw), NOW)

    def left(self, **kw):
        return svc.seconds_until_free(row(**kw), NOW)

    # -- no rule: byte-for-byte the old sum ---------------------------------
    def test_no_rule_is_the_timer_alone(self):
        self.assertEqual(self.state(), svc.WRAPPING_UP)
        self.assertEqual(self.left(), 20)
        self.assertEqual(self.state(last_bridge_end=NOW - 31), svc.AVAILABLE)
        # An explicit end means nothing without a rule (today's behaviour).
        self.assertEqual(self.state(wrapup_ended_at=NOW - 5), svc.WRAPPING_UP)
        # No timer at all: free at once, as before.
        self.assertEqual(self.state(wrap_up_time=0), svc.AVAILABLE)

    def test_unknown_rule_is_the_timer_alone(self):
        self.assertEqual(self.state(wrap_mode="SOMETHING_NEW"), svc.WRAPPING_UP)
        self.assertEqual(self.left(wrap_mode="SOMETHING_NEW"), 20)

    # -- timer rules: timer, or an explicit end, whichever first ---------------
    def test_timer_rules_honour_the_timer_and_an_early_end(self):
        for mode in ("OPTIONAL", "MANDATORY_TIMEOUT", "MANDATORY_FORCED_TIMEOUT"):
            self.assertEqual(self.state(wrap_mode=mode), svc.WRAPPING_UP, mode)
            self.assertEqual(self.left(wrap_mode=mode), 20, mode)
            self.assertEqual(self.state(wrap_mode=mode, last_bridge_end=NOW - 31), svc.AVAILABLE, mode)
            self.assertEqual(self.state(wrap_mode=mode, wrapup_ended_at=NOW - 5), svc.AVAILABLE, mode)
            # An end stamped before this call ended belongs to an earlier call.
            self.assertEqual(self.state(wrap_mode=mode, wrapup_ended_at=NOW - 60), svc.WRAPPING_UP, mode)

    # -- MANDATORY: no clock, held until they say so (ceiling underneath) -------
    def test_mandatory_has_no_timer(self):
        self.assertEqual(self.state(wrap_mode="MANDATORY", last_bridge_end=NOW - 600), svc.WRAPPING_UP)
        self.assertIsNone(self.left(wrap_mode="MANDATORY"))
        self.assertEqual(self.state(wrap_mode="MANDATORY", wrapup_ended_at=NOW - 5), svc.AVAILABLE)
        ceiling = svc.WRAPUP_MANDATORY_CEILING_SECONDS
        self.assertEqual(self.state(wrap_mode="MANDATORY", last_bridge_end=NOW - ceiling - 1), svc.AVAILABLE)
        # The ceiling never undercuts the queue's own timer.
        self.assertEqual(self.state(wrap_mode="MANDATORY", wrap_up_time=ceiling + 100,
                                    last_bridge_end=NOW - ceiling - 1), svc.WRAPPING_UP)

    # -- AGENT_REQUESTED: nothing unless asked, then the timer from the ask -----
    def test_agent_requested_needs_a_request_on_this_call(self):
        self.assertEqual(self.state(wrap_mode="AGENT_REQUESTED"), svc.AVAILABLE)
        # Asked 6 s ago (4 s after the call ended): 30 s from the ask, 24 left.
        self.assertEqual(self.state(wrap_mode="AGENT_REQUESTED", wrapup_requested_at=NOW - 6), svc.WRAPPING_UP)
        self.assertEqual(self.left(wrap_mode="AGENT_REQUESTED", wrapup_requested_at=NOW - 6), 24)
        # Asked during the call: the timer runs from the call's end.
        self.assertEqual(self.left(wrap_mode="AGENT_REQUESTED", wrapup_requested_at=NOW - 50), 20)
        # A request from before this call began is not this call's.
        self.assertEqual(self.state(wrap_mode="AGENT_REQUESTED", wrapup_requested_at=NOW - 200), svc.AVAILABLE)
        # And they can end it early.
        self.assertEqual(self.state(wrap_mode="AGENT_REQUESTED", wrapup_requested_at=NOW - 6,
                                    wrapup_ended_at=NOW - 2), svc.AVAILABLE)

    # -- the other duty answers are untouched ----------------------------------
    def test_other_states_untouched(self):
        self.assertEqual(self.state(status="On Break", wrap_mode="MANDATORY"), svc.BUSY)
        self.assertEqual(self.state(status="Logged Out", wrap_mode="MANDATORY"), svc.OFF_DUTY)
        self.assertEqual(self.state(status="On Queue Call", wrap_mode="MANDATORY"), svc.ON_A_CALL)

    def test_queue_wrap_mode_reader(self):
        self.assertEqual(svc.queue_wrap_mode({"settings": {"after_call": {"wrapup_prompt": "mandatory"}}}), "MANDATORY")
        self.assertEqual(svc.queue_wrap_mode({"settings": {"after_call": {"wrapup_prompt": ""}}}), "")
        self.assertEqual(svc.queue_wrap_mode({"settings": {"after_call": {"wrapup_prompt": "NOPE"}}}), "")
        self.assertEqual(svc.queue_wrap_mode({"settings": {}}), "")
        self.assertEqual(svc.queue_wrap_mode(None), "")


class Strategies(unittest.TestCase):
    """The counters the other ring orders sort on still order correctly, so a
    row carrying the new fields changes nothing for them."""

    def test_orders(self):
        rows = [
            dict(name="a", talk_time=300, calls_answered=1, last_bridge_end=NOW - 5, wrap_mode="MANDATORY"),
            dict(name="b", talk_time=0, calls_answered=9, last_bridge_end=NOW - 500),
            dict(name="c", talk_time=30, calls_answered=3, last_bridge_end=NOW - 50, wrapup_ended_at=NOW),
        ]
        names = lambda strategy: [r["name"] for r in svc.order_agents(rows, strategy, {}, NOW)]  # noqa: E731
        self.assertEqual(names("agent-with-least-talk-time"), ["b", "c", "a"])
        self.assertEqual(names("agent-with-fewest-calls"), ["a", "c", "b"])
        self.assertEqual(names("longest-idle-agent"), ["b", "c", "a"])
        self.assertEqual(names("top-down"), ["a", "b", "c"])


class Endpoints(unittest.TestCase):
    """The bookkeeping endpoint snapshots the rule and records the stamps."""

    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), svc.QueueAgentHandler)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def setUp(self):
        self.saved = (svc.update_agent, svc.find_one_doc, svc.remember_last_agent, svc.load_queue)
        self.updates = []
        svc.update_agent = lambda name, queue_id, assignments, increments=None, history=None: (
            self.updates.append((name, queue_id, assignments, increments)) or True)
        svc.remember_last_agent = lambda *a, **k: None
        svc.find_one_doc = lambda coll, query, projection=None: None
        svc.load_queue = lambda queue_id: {"settings": {"after_call": {"wrapup_prompt": "MANDATORY"}}} if queue_id == "q-mand" else {}

    def tearDown(self):
        svc.update_agent, svc.find_one_doc, svc.remember_last_agent, svc.load_queue = self.saved

    def post(self, action, queue_id="q-mand", **extra):
        body = dict(extension="1001", domain="co.example.com", queue_id=queue_id, **extra)
        req = Request("http://127.0.0.1:%d/api/callcenter/agents/%s" % (self.port, action),
                      data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}, method="POST")
        with urlopen(req) as r:
            return r.status, json.loads(r.read().decode())

    def test_wrapup_start_snapshots_the_rule(self):
        status, payload = self.post("wrapup-start", wrapup_duration=30)
        self.assertEqual(status, 200)
        self.assertTrue(payload["recorded"])
        assignments = self.updates[-1][2]
        self.assertEqual(assignments["wrap_mode"], "MANDATORY")
        self.assertEqual(assignments["wrap_up_time"], 30)

    def test_wrapup_start_on_a_queue_with_no_rule_stores_blank(self):
        self.post("wrapup-start", queue_id="q-plain", wrapup_duration=30)
        self.assertEqual(self.updates[-1][2]["wrap_mode"], "")

    def test_handled_snapshots_the_rule_and_still_adds_talk_time(self):
        self.post("handled", talk_time_seconds=145, caller_number="+15550001111")
        _, _, assignments, increments = self.updates[-1]
        self.assertEqual(assignments["wrap_mode"], "MANDATORY")
        self.assertEqual(increments["talk_time"], 145)

    def test_call_start_clears_the_rule(self):
        self.post("call-start")
        assignments = self.updates[-1][2]
        self.assertEqual(assignments["wrap_mode"], "")
        self.assertIn("last_bridge_start", assignments)

    def test_end_and_request_are_stamped(self):
        self.post("wrapup-end")
        self.assertIn("wrapup_ended_at", self.updates[-1][2])
        self.post("wrapup-request")
        self.assertIn("wrapup_requested_at", self.updates[-1][2])

    def test_unreadable_queue_means_no_rule(self):
        def boom(queue_id):
            raise RuntimeError("mongo down")
        svc.load_queue = boom
        self.post("wrapup-start", wrapup_duration=30)
        self.assertEqual(self.updates[-1][2]["wrap_mode"], "")


if __name__ == "__main__":
    unittest.main(verbosity=2)
