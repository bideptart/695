#!/usr/bin/env python3
"""The ingester's missed-call decision, tested from the patch's own source.

Run:  python3 -m unittest backend-patches/tests/missed_call_decision_test.py
      (or: python3 backend-patches/tests/missed_call_decision_test.py)

`DECISION_SRC` in backend-patches/cdr-ingest/patch_missed_call_alert.py is the
exact text the patch inserts into /opt/cdr-ingest.py; it is exec'd here so the
test and the live rule cannot drift.
"""
import importlib.util
import json
import os
import re
import unittest
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
PATCH = os.path.join(HERE, "..", "cdr-ingest", "patch_missed_call_alert.py")

spec = importlib.util.spec_from_file_location("patch_missed_call_alert", PATCH)
patch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(patch)

ns = {"re": re, "json": json, "urllib": urllib}
exec(patch.DECISION_SRC, ns)
is_person_missed_call = ns["is_person_missed_call"]
missed_alert_decision = ns["missed_alert_decision"]
missed_call_alert = ns["missed_call_alert"]


def person_miss(**over):
    row = {
        "xml_cdr_uuid": "a-leg", "accountcode": "company-1", "direction": "Inbound",
        "is_missed": 1, "is_voicemail": 0, "is_deleted": "N",
        "forward_type": "EXTENSION", "forward_value": "1000", "forward_name": "Umar",
        "status": "NO_ANSWER", "hangup_cause": "NO_ANSWER",
        "caller_id_number": "+14422129488", "display_caller_number": "+14422129488",
        "contact_name": "", "destination_number": "+12568081010", "caller_destination": "+12568081010",
        "start_stamp": "2026-09-15 07:20:21",
    }
    row.update(over)
    return row


class Decision(unittest.TestCase):
    def test_inbound_unanswered_to_a_person_is_alerted(self):
        body = missed_alert_decision(None, person_miss())
        self.assertIsNotNone(body)
        self.assertEqual(body["extension"], "1000")
        self.assertEqual(body["from"], "+14422129488")
        self.assertEqual(body["did"], "+12568081010")
        self.assertEqual(body["call_uuid"], "a-leg")
        self.assertEqual(body["company_uuid"], "company-1")

    def test_answered_is_not_missed(self):
        self.assertIsNone(missed_alert_decision(None, person_miss(is_missed=0)))

    def test_outbound_is_never_missed(self):
        self.assertIsNone(missed_alert_decision(None, person_miss(direction="Outbound")))
        self.assertIsNone(missed_alert_decision(None, person_miss(direction="Local")))

    def test_hidden_child_leg_is_skipped_so_a_call_answered_elsewhere_never_alerts(self):
        self.assertIsNone(missed_alert_decision(None, person_miss(is_deleted="Y")))

    def test_queue_department_menu_campaign_voicemail_legs_are_not_a_persons_miss(self):
        for kind in ("QUEUE", "DEPARTMENT", "IVR", "CAMPAIGN", "VOICEMAIL", "PHONE", "GROUP", None, ""):
            self.assertIsNone(missed_alert_decision(None, person_miss(forward_type=kind)), kind)

    def test_a_voicemail_leg_belongs_to_the_voicemail_alert(self):
        self.assertIsNone(missed_alert_decision(None, person_miss(is_voicemail=1)))

    def test_blocked_and_spam_are_not_missed(self):
        self.assertIsNone(missed_alert_decision(None, person_miss(status="BLOCKED")))
        self.assertIsNone(missed_alert_decision(None, person_miss(status="SPAM")))

    def test_forward_value_must_look_like_an_extension(self):
        self.assertIsNone(missed_alert_decision(None, person_miss(forward_value="48d5041e-6f99-4c6e-8821-c159bd88e33f")))
        self.assertIsNone(missed_alert_decision(None, person_miss(forward_value="")))
        self.assertIsNotNone(missed_alert_decision(None, person_miss(forward_value=" 2544 ")))

    def test_one_alert_per_call_across_solo_insert_and_merge(self):
        # Solo insert of the A-leg already says it: alert once.
        self.assertIsNotNone(missed_alert_decision(None, person_miss()))
        # The device leg merges in later: the stored row already said it -> no second alert.
        self.assertIsNone(missed_alert_decision(person_miss(), person_miss(extension="1000")))

    def test_merge_that_first_establishes_the_miss_is_alerted(self):
        before = person_miss(forward_type=None, forward_value=None)   # A-leg stored without the header
        after = person_miss()                                          # merged row now carries it
        self.assertIsNotNone(missed_alert_decision(before, after))

    def test_values_from_the_database_arrive_as_strings_or_decimals(self):
        self.assertTrue(is_person_missed_call(person_miss(is_missed="1", is_voicemail="0")))
        self.assertFalse(is_person_missed_call(person_miss(is_missed="0")))
        self.assertFalse(is_person_missed_call(person_miss(is_missed="x")))

    def test_from_falls_back_to_caller_id_and_did_to_destination(self):
        body = missed_alert_decision(None, person_miss(display_caller_number=None, caller_destination=None))
        self.assertEqual(body["from"], "+14422129488")
        self.assertEqual(body["did"], "+12568081010")


class Poster(unittest.TestCase):
    def test_never_raises_and_says_why(self):
        import io, contextlib
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            missed_call_alert({}, None, person_miss())                       # no secret
            missed_call_alert({"PRIVATE_CALL_SECRET": "x"}, None, person_miss(accountcode=""))  # no company
        text = out.getvalue()
        self.assertIn("PRIVATE_CALL_SECRET is not in the env file", text)
        self.assertIn("no company or call uuid", text)

    def test_a_dead_endpoint_is_one_printed_line(self):
        import io, contextlib
        ns["MISSED_ALERT_URL"] = "http://127.0.0.1:9/never"
        ns["MISSED_ALERT_TIMEOUT"] = 0.5
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            ns["missed_call_alert"]({"PRIVATE_CALL_SECRET": "x"}, None, person_miss())
        self.assertIn("not delivered", out.getvalue())


if __name__ == "__main__":
    unittest.main()
