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


# MCM_MISSED_ALERT_LOCAL_V2: the caller's own leg, the only visible row of an
# unanswered colleague call. Shaped like the real 10 Oct 2026 leg 1000 -> 6336.
CALLER_LEG = {
    "direction": "Outbound", "context": "internal", "caller_id_number": "1000",
    "destination_number": "6336", "extension": "1000", "answer_stamp": None, "billsec": 0,
    "hangup_cause": "ORIGINATOR_CANCEL", "status": "CANCEL", "is_missed": 0, "is_voicemail": 0,
    "is_deleted": "N", "forward_type": None, "accountcode": "co-1",
    "xml_cdr_uuid": "leg-a", "start_stamp": "2026-10-10 10:32:27", "contact_name": None,
}


class ColleagueCallerLeg(unittest.TestCase):
    def test_an_unanswered_colleague_call_alerts_the_person_it_rang(self):
        self.assertTrue(ci.colleague_missed_leg(CALLER_LEG))
        self.assertTrue(ci.is_person_missed_call(CALLER_LEG))
        body = ci.missed_alert_decision(None, CALLER_LEG)
        self.assertEqual((body["extension"], body["from"], body["did"], body["call_uuid"]), ("6336", "1000", "", "leg-a"))
        self.assertTrue(body["_local"])

    def test_every_missed_reason_counts(self):
        for cause in ("NO_ANSWER", "USER_BUSY", "CALL_REJECTED", "USER_NOT_REGISTERED", "NORMAL_CLEARING"):
            self.assertTrue(ci.colleague_missed_leg({**CALLER_LEG, "hangup_cause": cause}), cause)

    def test_answered_technical_voicemail_hidden_or_self_calls_do_not(self):
        for change in ({"answer_stamp": "2026-10-10 10:32:42"}, {"billsec": 34},
                       {"hangup_cause": "INCOMPATIBLE_DESTINATION"}, {"hangup_cause": "NUMBER_CHANGED"},
                       {"hangup_cause": "LOSE_RACE"}, {"is_voicemail": 1}, {"is_deleted": "Y"},
                       {"destination_number": "1000"}, {"destination_number": "4hf5ealy0k"},
                       {"destination_number": "+14155550100"}, {"forward_type": "QUEUE"},
                       {"context": "public"}, {"direction": "Inbound"}, {"accountcode": None}):
            self.assertFalse(ci.colleague_missed_leg({**CALLER_LEG, **change}), change)

    def test_an_outside_call_the_person_placed_is_still_not_their_missed_call(self):
        outside = {**CALLER_LEG, "context": "public", "destination_number": "16592427181", "hangup_cause": "NO_ANSWER"}
        self.assertFalse(ci.is_person_missed_call(outside))


if __name__ == "__main__":
    unittest.main(verbosity=2)
