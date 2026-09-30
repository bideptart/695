import unittest
from mwi import (mailbox_account, mailbox_accounts, voice_message_value, event_body,
                 handset_logins, sweep_counts, unread_count, push)

D = "1785851118409.mycountrymobile.com"


class FakeCursor:
    def __init__(self, outcome):
        self.outcome, self.sql, self.args = outcome, None, None

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def execute(self, sql, args=None):
        self.sql, self.args = sql, args
        if isinstance(self.outcome, Exception):
            raise self.outcome

    def fetchone(self):
        return self.outcome

    def fetchall(self):
        return self.outcome


class FakeConn:
    def __init__(self, outcome):
        self.cur = FakeCursor(outcome)

    def cursor(self):
        return self.cur


class Account(unittest.TestCase):
    def test_the_address_is_the_one_the_phone_subscribed_with(self):
        self.assertEqual(mailbox_account("1000", D), "sip:1000@" + D)
        self.assertEqual(mailbox_account(" 1000 ", " %s " % D), "sip:1000@" + D)

    def test_a_missing_half_means_nothing_to_tell(self):
        for ext, dom in (("", D), ("1000", ""), (None, D), ("1000", None), (None, None)):
            self.assertEqual(mailbox_account(ext, dom), "")


class EventShape(unittest.TestCase):
    def test_messages_waiting_is_what_drives_the_lamp(self):
        self.assertIn("MWI-Messages-Waiting: yes", event_body("sip:1000@d", 1))
        self.assertIn("MWI-Messages-Waiting: yes", event_body("sip:1000@d", 9))
        self.assertIn("MWI-Messages-Waiting: no", event_body("sip:1000@d", 0))

    def test_counts_are_rendered_the_way_a_phone_reads_them(self):
        self.assertEqual(voice_message_value(2), "2/0 (0/0)")
        self.assertEqual(voice_message_value(2, 5), "2/5 (0/0)")
        self.assertEqual(voice_message_value(0), "0/0 (0/0)")

    def test_a_negative_or_unreadable_count_never_becomes_a_lit_lamp(self):
        self.assertEqual(voice_message_value(-3), "0/0 (0/0)")
        self.assertIn("MWI-Messages-Waiting: no", event_body("sip:1000@d", -3))
        self.assertIn("MWI-Messages-Waiting: no", event_body("sip:1000@d", None))

    def test_the_event_ends_with_a_blank_line_or_the_switch_never_sends_it(self):
        self.assertTrue(event_body("sip:1000@d", 1).endswith("\n\n"))
        self.assertTrue(event_body("sip:1000@d", 1).startswith("sendevent MESSAGE_WAITING\n"))


class Counting(unittest.TestCase):
    def test_it_counts_unread_messages_for_that_extension_only(self):
        conn = FakeConn({"n": 3})
        self.assertEqual(unread_count(conn, "mcm_123", "1000"), 3)
        self.assertIn("is_voicemail = 1", conn.cur.sql)
        self.assertIn("seen_at IS NULL", conn.cur.sql)
        self.assertIn("vm_target_extension", conn.cur.sql)
        self.assertEqual(conn.cur.args, ("1000",))

    def test_it_never_compares_the_flag_to_a_letter(self):
        # 'Y' would match every ordinary call, because MySQL reads it as 0
        conn = FakeConn({"n": 0})
        unread_count(conn, "mcm_123", "1000")
        self.assertNotIn("'Y'", conn.cur.sql)

    def test_a_database_that_will_not_answer_leaves_the_lamp_alone(self):
        self.assertIsNone(unread_count(FakeConn(RuntimeError("gone")), "mcm_123", "1000"))

    def test_nothing_to_count_is_not_an_error(self):
        self.assertEqual(unread_count(FakeConn(None), "mcm_123", "1000"), 0)

    def test_a_database_name_that_is_not_a_name_is_refused(self):
        for bad in ("", None, "mcm_1; DROP TABLE x", "mcm 1", "`x`"):
            self.assertIsNone(unread_count(FakeConn({"n": 1}), bad, "1000"))

    def test_no_extension_means_no_count(self):
        for bad in ("", "   ", None):
            self.assertIsNone(unread_count(FakeConn({"n": 1}), "mcm_123", bad))


class Addresses(unittest.TestCase):
    def test_the_login_is_what_a_handset_subscribes_with(self):
        # measured live: a phone on extension 2002 subscribed as 2002_p1
        self.assertEqual(mailbox_accounts("2002", D, ["2002_p1"]),
                         ["sip:2002_p1@" + D, "sip:2002@" + D])

    def test_every_handset_of_one_person_is_told(self):
        got = mailbox_accounts("1000", D, ["1000_p1", "1000_p2"])
        self.assertEqual(got, ["sip:1000_p1@" + D, "sip:1000_p2@" + D, "sip:1000@" + D])

    def test_the_same_address_is_never_sent_twice(self):
        self.assertEqual(mailbox_accounts("1000", D, ["1000", "1000"]), ["sip:1000@" + D])

    def test_no_handset_still_leaves_the_extension_itself(self):
        self.assertEqual(mailbox_accounts("1000", D), ["sip:1000@" + D])

    def test_nothing_to_address_produces_nothing(self):
        self.assertEqual(mailbox_accounts("", D, ["", None]), [])
        self.assertEqual(mailbox_accounts("1000", ""), [])


class Logins(unittest.TestCase):
    def test_it_asks_for_that_extension_and_its_suffixed_logins(self):
        conn = FakeConn([{"sip_username": "1000_p1"}, {"sip_username": "1000_p2"}])
        self.assertEqual(handset_logins(conn, "mcm_123", "1000"), ["1000_p1", "1000_p2"])
        self.assertEqual(conn.cur.args, ("mcm_123", "1000", "1000\\_p%"))

    def test_a_failed_lookup_costs_a_lamp_not_a_wrong_one(self):
        self.assertEqual(handset_logins(FakeConn(RuntimeError("gone")), "mcm_123", "1000"), [])

    def test_a_database_name_that_is_not_a_name_is_refused(self):
        self.assertEqual(handset_logins(FakeConn([]), "mcm_1; DROP TABLE x", "1000"), [])


class Sweeping(unittest.TestCase):
    def test_it_returns_a_count_per_mailbox(self):
        conn = FakeConn([{"ext": "1000", "n": 2}, {"ext": "2002", "n": 1}])
        self.assertEqual(sweep_counts(conn, "mcm_123"), {"1000": 2, "2002": 1})
        self.assertIn("is_voicemail = 1", conn.cur.sql)
        self.assertIn("seen_at IS NULL", conn.cur.sql)
        self.assertNotIn("'Y'", conn.cur.sql)

    def test_a_failed_sweep_is_none_so_no_lamp_is_put_out(self):
        # {} would mean "nobody has mail" and darken every phone in the company
        self.assertIsNone(sweep_counts(FakeConn(RuntimeError("gone")), "mcm_123"))

    def test_nobody_with_mail_is_an_empty_answer_not_a_failure(self):
        self.assertEqual(sweep_counts(FakeConn([]), "mcm_123"), {})

    def test_a_database_name_that_is_not_a_name_is_refused(self):
        self.assertIsNone(sweep_counts(FakeConn([]), "mcm_1; DROP TABLE x"))


class Pushing(unittest.TestCase):
    def test_an_empty_account_is_never_sent(self):
        self.assertFalse(push("", 1))

    def test_a_switch_that_cannot_be_reached_fails_quietly(self):
        # nothing listens on this port; push must return False, not raise
        self.assertFalse(push("sip:1000@d", 1, port=1, timeout=1))


class Queries(unittest.TestCase):
    def test_the_asking_address_is_url_encoded(self):
        from mwi import query_account
        event = ("Event-Name: MESSAGE_QUERY\n"
                 "Message-Account: sip%3A1000_p1%40" + D + "\n")
        self.assertEqual(query_account(event), "sip:1000_p1@" + D)

    def test_an_event_about_something_else_asks_nothing(self):
        from mwi import query_account
        self.assertEqual(query_account("Event-Name: HEARTBEAT\n"), "")
        self.assertEqual(query_account(""), "")

    def test_the_mailbox_belongs_to_the_person_not_the_handset(self):
        from mwi import account_parts
        self.assertEqual(account_parts("sip:1000_p1@" + D), ("1000", D))
        self.assertEqual(account_parts("sip:1000_p12@" + D), ("1000", D))
        self.assertEqual(account_parts("sip:1000_web@" + D), ("1000", D))
        self.assertEqual(account_parts("sip:1000@" + D), ("1000", D))
        self.assertEqual(account_parts("sips:1000_p1@" + D + ";transport=tls"), ("1000", D))

    def test_an_address_that_is_not_one_is_refused(self):
        from mwi import account_parts
        for bad in ("", None, "1000", "sip:@d", "sip:1000@"):
            ext, dom = account_parts(bad)
            self.assertFalse(ext and dom, bad)


if __name__ == "__main__":
    unittest.main(verbosity=1)
