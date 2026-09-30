"""What the watcher decides to tell the switch, and what it refuses to.

These are the rules that decide whether a lamp is right, and none of them
involve a database or a switch, so both are stubbed out. The one that matters
most is the third: an unreadable company must never darken a phone.
"""
import os, sys, unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "_stub"))
os.environ.setdefault("MYSQL_DSN", "u:p@tcp(127.0.0.1:3306)/db")
os.environ.setdefault("MWI_ENABLED", "0")
import dialplan_service as ds

DB = "mcm_1785851118409"
DOM = "1785851118409.mycountrymobile.com"


class Sweep(unittest.TestCase):
    def setUp(self):
        ds._mwi_pushed.clear()
        self.sent = []
        self.counts = {}
        ds.mwi_tenants = lambda conn: [(DB, DOM)]
        ds.sweep_counts = lambda conn, db, log=None: self.counts
        ds.handset_logins = lambda conn, db, ext, log=None: [ext + "_p1"]
        ds.mwi_push = lambda account, count, log=None: (self.sent.append((account, count)) or True)

    def test_a_new_message_lights_every_handset_of_that_person(self):
        self.counts = {"1000": 1}
        ds.mwi_sweep(None)
        self.assertEqual(self.sent, [("sip:1000_p1@" + DOM, 1), ("sip:1000@" + DOM, 1)])

    def test_the_switch_is_not_told_the_same_thing_twice(self):
        self.counts = {"1000": 1}
        ds.mwi_sweep(None)
        self.sent = []
        ds.mwi_sweep(None)
        self.assertEqual(self.sent, [])

    def test_a_second_message_updates_the_count(self):
        self.counts = {"1000": 1}
        ds.mwi_sweep(None)
        self.sent = []
        self.counts = {"1000": 2}
        ds.mwi_sweep(None)
        self.assertEqual([c for _, c in self.sent], [2, 2])

    def test_reading_the_last_message_puts_the_lamp_out(self):
        self.counts = {"1000": 1}
        ds.mwi_sweep(None)
        self.sent = []
        self.counts = {}                      # nobody has mail any more
        ds.mwi_sweep(None)
        self.assertEqual([c for _, c in self.sent], [0, 0])
        # and once it is out it is forgotten, so it is never told again
        self.sent = []
        ds.mwi_sweep(None)
        self.assertEqual(self.sent, [])

    def test_an_unreadable_company_leaves_every_lamp_alone(self):
        self.counts = {"1000": 1}
        ds.mwi_sweep(None)
        self.sent = []
        ds.sweep_counts = lambda conn, db, log=None: None
        ds.mwi_sweep(None)
        self.assertEqual(self.sent, [])       # not darkened, not repeated
        self.assertEqual(ds._mwi_pushed[(DB, "1000")], 1)

    def test_a_switch_that_only_half_accepts_is_tried_again(self):
        self.counts = {"1000": 1}
        ds.mwi_push = lambda account, count, log=None: (
            self.sent.append((account, count)) or account.endswith("_p1@" + DOM))
        ds.mwi_sweep(None)
        self.assertNotIn((DB, "1000"), ds._mwi_pushed)
        self.sent = []
        ds.mwi_sweep(None)
        self.assertEqual(len(self.sent), 2)

    def test_a_person_with_no_handset_is_skipped_quietly(self):
        self.counts = {"1000": 1}
        ds.handset_logins = lambda conn, db, ext, log=None: []
        ds.mailbox_accounts_backup = ds.mailbox_accounts
        ds.mailbox_accounts = lambda ext, dom, logins=(): []
        try:
            ds.mwi_sweep(None)
        finally:
            ds.mailbox_accounts = ds.mailbox_accounts_backup
        self.assertEqual(self.sent, [])


class Tenants(unittest.TestCase):
    def test_the_domain_is_derived_the_way_a_handset_registers(self):
        class C:
            def cursor(self):
                class Cur:
                    def __enter__(s): return s
                    def __exit__(s, *a): return False
                    def execute(s, q, a=None): pass
                    def fetchall(s): return [{"db_name": DB}, {"db_name": "other_9"}]
                return Cur()
        self.assertEqual(ds.mwi_tenants(C()), [(DB, DOM)])
        self.assertEqual(ds.domain_to_dbname(DOM), DB)


class AnsweringAQuery(unittest.TestCase):
    """A handset that has just been switched on asks; we answer it directly
    rather than waiting for the count to change, which for a message already
    sitting there would be never."""

    def setUp(self):
        ds._mwi_pushed.clear()
        ds._mwi_answered.clear()
        self.sent = []
        ds.mwi_push = lambda account, count, log=None: (self.sent.append((account, count)) or True)

    def test_it_answers_the_address_that_asked(self):
        ds.unread_count = lambda conn, db, ext, log=None: 2
        self.assertTrue(ds.mwi_answer_query(None, "sip:1000_p1@" + DOM))
        self.assertEqual(self.sent, [("sip:1000_p1@" + DOM, 2)])
        # and records it, so the next sweep does not read it as a change
        self.assertEqual(ds._mwi_pushed[(DB, "1000")], 2)

    def test_an_empty_mailbox_is_still_an_answer(self):
        ds.unread_count = lambda conn, db, ext, log=None: 0
        self.assertTrue(ds.mwi_answer_query(None, "sip:1000_p1@" + DOM))
        self.assertEqual(self.sent, [("sip:1000_p1@" + DOM, 0)])
        self.assertEqual(ds._mwi_pushed, {})

    def test_a_count_that_cannot_be_read_answers_nothing(self):
        ds.unread_count = lambda conn, db, ext, log=None: None
        self.assertFalse(ds.mwi_answer_query(None, "sip:1000_p1@" + DOM))
        self.assertEqual(self.sent, [])

    def test_an_address_that_is_not_one_is_ignored(self):
        ds.unread_count = lambda conn, db, ext, log=None: 1
        self.assertFalse(ds.mwi_answer_query(None, "not-an-address"))
        self.assertEqual(self.sent, [])


class AskedTwice(unittest.TestCase):
    """One subscribe raises the query twice, and a phone re-subscribes on a
    timer. Answering every repeat sends another identical NOTIFY for nothing."""

    def setUp(self):
        ds._mwi_pushed.clear()
        ds._mwi_answered.clear()
        self.sent = []
        ds.mwi_push = lambda account, count, log=None: (self.sent.append((account, count)) or True)
        ds.unread_count = lambda conn, db, ext, log=None: 2

    def test_the_same_question_moments_later_is_not_answered_again(self):
        ds.mwi_answer_query(None, "sip:1000_p1@" + DOM)
        ds.mwi_answer_query(None, "sip:1000_p1@" + DOM)
        self.assertEqual(len(self.sent), 1)

    def test_a_changed_count_always_gets_through(self):
        ds.mwi_answer_query(None, "sip:1000_p1@" + DOM)
        ds.unread_count = lambda conn, db, ext, log=None: 3
        ds.mwi_answer_query(None, "sip:1000_p1@" + DOM)
        self.assertEqual([c for _, c in self.sent], [2, 3])

    def test_a_different_handset_is_always_answered(self):
        ds.mwi_answer_query(None, "sip:1000_p1@" + DOM)
        ds.mwi_answer_query(None, "sip:1000_p2@" + DOM)
        self.assertEqual(len(self.sent), 2)

    def test_asking_again_later_is_answered(self):
        ds.mwi_answer_query(None, "sip:1000_p1@" + DOM)
        account = "sip:1000_p1@" + DOM
        count, when = ds._mwi_answered[account]
        ds._mwi_answered[account] = (count, when - ds.MWI_QUERY_REPEAT_SECONDS - 1)
        ds.mwi_answer_query(None, account)
        self.assertEqual(len(self.sent), 2)


if __name__ == "__main__":
    unittest.main(verbosity=1)
