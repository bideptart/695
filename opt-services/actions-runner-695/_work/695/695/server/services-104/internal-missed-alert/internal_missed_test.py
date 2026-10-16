#!/usr/bin/env python3
"""Checks for MCM_MISSED_ALERT_LOCAL_V1, run against a PATCHED COPY of cdr-ingest.py.

    python3 internal_missed_test.py /tmp/copy/cdr-ingest.py

Needs no database and no network: connect() and urlopen are replaced.
"""
import importlib.util
import json
import sys
import unittest

PATH = sys.argv.pop(1) if len(sys.argv) > 1 else "cdr-ingest.py"
spec = importlib.util.spec_from_file_location("cdr_ingest_under_test", PATH)
ci = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ci)

LOCAL_MISSED = {
    "direction": "Local", "caller_id_number": "1001", "destination_number": "1002",
    "display_caller_number": "1001", "extension": "1001", "contact_name": None,
    "is_missed": 1, "is_voicemail": 0, "is_deleted": "N", "status": "NO_ANSWER",
    "forward_type": None, "forward_value": None, "accountcode": "co-1",
    "xml_cdr_uuid": "call-1", "start_stamp": "2026-10-16 10:00:00", "hangup_cause": "ORIGINATOR_CANCEL",
    "caller_destination": None,
}


class FakeCursor:
    def __init__(self, row):
        self.row, self.args = row, None

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def execute(self, sql, args):
        self.args = args

    def fetchone(self):
        return self.row


class FakeConn:
    def __init__(self, row):
        self.cur = FakeCursor(row)

    def cursor(self):
        return self.cur

    def close(self):
        pass


class LocalMissedCall(unittest.TestCase):
    def test_unanswered_colleague_call_is_the_callee_missed_call(self):
        self.assertTrue(ci.is_person_missed_call(LOCAL_MISSED))
        self.assertEqual(ci.person_extension(LOCAL_MISSED), "1002")
        body = ci.missed_alert_decision(None, LOCAL_MISSED)
        self.assertEqual(body["extension"], "1002")
        self.assertEqual(body["from"], "1001")
        self.assertEqual(body["did"], "")
        self.assertEqual(body["call_uuid"], "call-1")

    def test_answered_voicemail_deleted_or_queue_rows_are_not(self):
        for change in ({"is_missed": 0}, {"is_voicemail": 1}, {"is_deleted": "Y"},
                       {"forward_type": "QUEUE"}, {"status": "BLOCKED"}):
            self.assertFalse(ci.is_person_missed_call({**LOCAL_MISSED, **change}), change)

    def test_ringing_your_own_extension_is_not(self):
        self.assertFalse(ci.is_person_missed_call(
            {**LOCAL_MISSED, "caller_id_number": "1002_web", "destination_number": "1002"}))

    def test_a_row_already_counted_is_not_alerted_twice(self):
        self.assertIsNone(ci.missed_alert_decision(LOCAL_MISSED, LOCAL_MISSED))

    def test_outside_calls_decide_as_before(self):
        inbound = {**LOCAL_MISSED, "direction": "Inbound", "extension": "1002",
                   "caller_id_number": "+14155550100", "display_caller_number": "+14155550100",
                   "destination_number": "+12125550199", "caller_destination": "+12125550199",
                   "contact_name": "Pat"}
        body = ci.missed_alert_decision(None, inbound)
        self.assertEqual(body["extension"], "1002")
        self.assertEqual(body["from"], "+14155550100")
        self.assertEqual(body["from_name"], "Pat")
        self.assertEqual(body["did"], "+12125550199")
        self.assertNotIn("_local", body)
        self.assertFalse(ci.is_person_missed_call({**inbound, "direction": "Outbound"}))

    def test_the_alert_names_the_caller_and_never_sends_the_internal_flag(self):
        sent = {}

        class Resp:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self, n):
                return b'{"success":true}'

        def fake_urlopen(req, timeout=None):
            sent["body"] = json.loads(req.data.decode())
            return Resp()

        real_connect, real_urlopen = ci.connect, ci.urllib.request.urlopen
        ci.connect = lambda env, db=None: FakeConn({"first_name": "Asha", "last_name": "Rao"})
        ci.urllib.request.urlopen = fake_urlopen
        try:
            ci.missed_call_alert({"PRIVATE_CALL_SECRET": "x"}, None, LOCAL_MISSED)
        finally:
            ci.connect, ci.urllib.request.urlopen = real_connect, real_urlopen
        self.assertEqual(sent["body"]["from_name"], "Asha Rao")
        self.assertEqual(sent["body"]["extension"], "1002")
        self.assertNotIn("_local", sent["body"])

    def test_a_name_lookup_failure_still_sends_the_alert(self):
        def boom(env, db=None):
            raise RuntimeError("db down")

        real = ci.connect
        ci.connect = boom
        try:
            self.assertEqual(ci.colleague_name({}, "co-1", "1001"), "")
        finally:
            ci.connect = real
        self.assertEqual(ci.colleague_name({}, "co-1", "not-an-ext"), "")


if __name__ == "__main__":
    unittest.main(verbosity=2)
