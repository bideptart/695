#!/usr/bin/env python3
"""A duty change parked during a call is applied when the call ends, with its
reason and who asked for it carried into the history row.

Run:  python3 tests/pending_duty_test.py"""
import json
import os
import sys
import threading
import unittest
from http.server import ThreadingHTTPServer
from urllib.request import Request, urlopen

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import queue_agent_service as svc  # noqa: E402


class PendingDuty(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), svc.QueueAgentHandler)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def setUp(self):
        self.orig_update, self.orig_find, self.orig_remember = svc.update_agent, svc.find_one_doc, svc.remember_last_agent
        self.updates = []
        svc.update_agent = lambda name, queue_id, assignments, increments=None, history=None: (
            self.updates.append((name, queue_id, assignments, increments, history)) or True)
        svc.remember_last_agent = lambda *a, **k: None
        self.parked = None
        svc.find_one_doc = lambda coll, query, projection=None: self.parked

    def tearDown(self):
        svc.update_agent, svc.find_one_doc, svc.remember_last_agent = self.orig_update, self.orig_find, self.orig_remember

    def post(self, path, body):
        req = Request("http://127.0.0.1:%d%s" % (self.port, path), data=json.dumps(body).encode(),
                      headers={"Content-Type": "application/json"}, method="POST")
        with urlopen(req) as r:
            return r.status, json.loads(r.read().decode())

    def test_parked_change_applies_at_call_end(self):
        self.parked = {"pending_duty": {"status": "On Break", "state": "Idle", "reason": "Lunch", "reason_id": "lunch",
                                        "source": "supervisor", "by_user_uuid": "u-admin"},
                       "user_detail": {"user_uuid": "u-1001"}}
        status, payload = self.post("/api/callcenter/agents/call-end",
                                    {"extension": "1001", "domain": "co.example.com", "queue_id": "q1"})
        self.assertEqual(status, 200)
        self.assertTrue(payload["recorded"])
        name, _, assignments, _, history = self.updates[0]
        self.assertEqual(assignments["status"], "On Break")
        self.assertEqual(assignments["state"], "Idle")
        self.assertEqual(assignments["break_reason"], {"id": "lunch", "name": "Lunch"})
        self.assertIsNone(assignments["pending_duty"])
        self.assertIn("last_bridge_end", assignments)
        self.assertEqual(history["source"], "supervisor")
        self.assertEqual(history["reason"], "Lunch")
        self.assertEqual(history["by_user_uuid"], "u-admin")
        self.assertEqual(history["user_uuid"], "u-1001")

    def test_end_shift_parked_clears_the_reason(self):
        self.parked = {"pending_duty": {"status": "Logged Out", "state": "Logged Out", "source": "agent"}, "user_detail": {}}
        self.post("/api/callcenter/agents/call-complete", {"extension": "1001", "domain": "co.example.com"})
        _, _, assignments, _, history = self.updates[0]
        self.assertEqual(assignments["status"], "Logged Out")
        self.assertIsNone(assignments["break_reason"])
        self.assertEqual(history["source"], "agent")

    def test_no_parked_change_means_the_old_four_argument_call(self):
        self.parked = {"pending_duty": None, "user_detail": {}}
        self.post("/api/callcenter/agents/call-end", {"extension": "1001", "domain": "co.example.com"})
        _, _, assignments, _, history = self.updates[0]
        self.assertNotIn("status", assignments)
        self.assertIsNone(history)

    def test_a_call_start_never_looks_for_a_parked_change(self):
        self.parked = {"pending_duty": {"status": "On Break", "state": "Idle"}, "user_detail": {}}
        self.post("/api/callcenter/agents/call-start", {"extension": "1001", "domain": "co.example.com"})
        _, _, assignments, _, history = self.updates[0]
        self.assertNotIn("status", assignments)
        self.assertIsNone(history)


class HistoryRow(unittest.TestCase):
    def test_previous_open_row_is_closed_and_the_new_row_carries_reason_and_source(self):
        calls = {"updated": [], "inserted": []}

        class FakeCollection:
            def find_one(self, query, sort=None, projection=None):
                return {"_id": "prev"} if query.get("ended_at", 1) is None else None
            def update_one(self, q, u):
                calls["updated"].append((q, u))
            def insert_one(self, row):
                calls["inserted"].append(row)

        class FakeDb(dict):
            def __getitem__(self, name):
                return FakeCollection()

        orig_db, orig_idx = svc.get_database, svc._ensure_history_index
        svc.get_database = lambda: FakeDb()
        svc._ensure_history_index = lambda: None
        try:
            svc.record_status_change("1001@co.example.com", "q1", {"status": "Available"}, "On Break", "Idle", 1_800_000_000,
                                     reason="Lunch", reason_id="lunch", source="supervisor", by_user_uuid="u-admin", user_uuid="u-1001")
        finally:
            svc.get_database, svc._ensure_history_index = orig_db, orig_idx
        self.assertEqual(calls["updated"][0][0], {"_id": "prev"})
        row = calls["inserted"][0]
        self.assertEqual((row["status"], row["previous_status"], row["reason"], row["source"], row["by_user_uuid"], row["user_uuid"], row["ended_at"]),
                         ("On Break", "Available", "Lunch", "supervisor", "u-admin", "u-1001", None))


if __name__ == "__main__":
    unittest.main(verbosity=1)
