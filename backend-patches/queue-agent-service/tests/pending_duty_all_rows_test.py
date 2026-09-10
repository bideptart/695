#!/usr/bin/env python3
"""A parked duty change reaches every queue row of the person at call end, and
a call end with nothing parked touches no other row.

Run:  python3 tests/pending_duty_all_rows_test.py   (after patch_pending_duty_all_rows.py)"""
import json
import os
import sys
import threading
import unittest
from http.server import ThreadingHTTPServer
from urllib.request import Request, urlopen

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import queue_agent_service as svc  # noqa: E402


class FakeCollection:
    def __init__(self, log):
        self.log = log

    def update_many(self, query, changes):
        self.log.append((query, changes))


class FakeDatabase:
    def __init__(self, log):
        self.log = log

    def __getitem__(self, name):
        return FakeCollection(self.log)


class PendingDutyAllRows(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), svc.QueueAgentHandler)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def setUp(self):
        self.orig = (svc.update_agent, svc.find_one_doc, svc.remember_last_agent, svc.get_database)
        self.updates, self.many = [], []
        svc.update_agent = lambda name, queue_id, assignments, increments=None, history=None: (
            self.updates.append((name, queue_id, assignments, increments, history)) or True)
        svc.remember_last_agent = lambda *a, **k: None
        svc.get_database = lambda: FakeDatabase(self.many)
        self.parked = None
        svc.find_one_doc = lambda coll, query, projection=None: self.parked

    def tearDown(self):
        svc.update_agent, svc.find_one_doc, svc.remember_last_agent, svc.get_database = self.orig

    def post(self, path, body):
        req = Request("http://127.0.0.1:%d%s" % (self.port, path), data=json.dumps(body).encode(),
                      headers={"Content-Type": "application/json"}, method="POST")
        with urlopen(req) as r:
            return r.status, json.loads(r.read().decode())

    def test_parked_change_reaches_every_row(self):
        self.parked = {"pending_duty": {"status": "On Break", "state": "Idle", "reason": "Lunch", "reason_id": "lunch",
                                        "source": "agent", "by_user_uuid": "u-1003"},
                       "user_detail": {"user_uuid": "u-1003"}}
        status, payload = self.post("/api/callcenter/agents/call-end",
                                    {"extension": "1003", "domain": "co.example.com", "queue_id": "q1"})
        self.assertEqual(status, 200)
        self.assertTrue(payload["recorded"])
        self.assertEqual(len(self.updates), 1, "the queue's own row goes through update_agent (one history row)")
        self.assertEqual(len(self.many), 1, "the other rows are written once, together")
        query, changes = self.many[0]
        self.assertEqual(query, {"name": "1003@co.example.com", "pending_duty": {"$ne": None}},
                         "only rows of this person that still carry the marker")
        spread = changes["$set"]
        self.assertEqual(spread["status"], "On Break")
        self.assertEqual(spread["state"], "Idle")
        self.assertEqual(spread["break_reason"], {"id": "lunch", "name": "Lunch"})
        self.assertIsNone(spread["pending_duty"])
        self.assertIn("last_status_change", spread)
        self.assertNotIn("last_bridge_end", spread, "call bookkeeping stays on the queue's own row")
        self.assertNotIn("talk_time", json.dumps(changes))

    def test_parked_end_shift_reaches_every_row(self):
        self.parked = {"pending_duty": {"status": "Logged Out", "state": "Logged Out", "source": "supervisor",
                                        "by_user_uuid": "u-mgr"},
                       "user_detail": {"user_uuid": "u-1003"}}
        self.post("/api/callcenter/agents/handled",
                  {"extension": "1003", "domain": "co.example.com", "queue_id": "q1", "talk_time_seconds": 30})
        self.assertEqual(len(self.many), 1)
        spread = self.many[0][1]["$set"]
        self.assertEqual(spread["status"], "Logged Out")
        self.assertIsNone(spread["break_reason"])
        self.assertIsNone(spread["pending_duty"])

    def test_nothing_parked_touches_no_other_row(self):
        self.parked = {"pending_duty": None, "user_detail": {"user_uuid": "u-1003"}}
        self.post("/api/callcenter/agents/call-end",
                  {"extension": "1003", "domain": "co.example.com", "queue_id": "q1"})
        self.assertEqual(len(self.updates), 1)
        self.assertEqual(self.many, [], "no marker, no spread")

    def test_call_start_never_spreads(self):
        self.parked = {"pending_duty": {"status": "On Break", "state": "Idle"}, "user_detail": {}}
        self.post("/api/callcenter/agents/call-start",
                  {"extension": "1003", "domain": "co.example.com", "queue_id": "q1"})
        self.assertEqual(self.many, [], "a parked change waits for the call to END")

    def test_database_failure_is_logged_not_raised(self):
        class Broken:
            def __getitem__(self, name):
                raise RuntimeError("down")
        svc.get_database = lambda: Broken()
        self.parked = {"pending_duty": {"status": "On Break", "state": "Idle", "reason": "Lunch", "reason_id": "lunch"},
                       "user_detail": {}}
        status, payload = self.post("/api/callcenter/agents/call-end",
                                    {"extension": "1003", "domain": "co.example.com", "queue_id": "q1"})
        self.assertEqual(status, 200)
        self.assertTrue(payload["recorded"], "the queue's own row was still recorded")


if __name__ == "__main__":
    unittest.main()
