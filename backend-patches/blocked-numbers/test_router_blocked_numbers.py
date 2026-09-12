"""The block list on the switch, proved without a database.

Usage: python3 test_router_blocked_numbers.py <patched dialplan_service.py>
(sibling modules must be importable from the same directory).
"""
import importlib.util
import os
import sys
import types
import unittest

if "pymysql" not in sys.modules:
    stub = types.ModuleType("pymysql")
    stub.cursors = types.ModuleType("pymysql.cursors")
    stub.cursors.DictCursor = object
    sys.modules["pymysql"] = stub
    sys.modules["pymysql.cursors"] = stub.cursors

TARGET = sys.argv[1] if len(sys.argv) > 1 else "dialplan_service.py"
sys.path.insert(0, os.path.dirname(os.path.abspath(TARGET)))
spec = importlib.util.spec_from_file_location("dps", TARGET)
dps = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dps)
sys.argv = sys.argv[:1]

DB, CO = "mcm_test", "co-1"


class FakeCursor:
    def __init__(self, docs):
        self.docs = docs
    def limit(self, n):
        return iter(self.docs[:n])


class FakeCollection:
    def __init__(self, docs=None, contact=None, boom=False):
        self.docs = docs or []
        self.contact = contact
        self.boom = boom
        self.finds = 0
        self.updates = []
    def find(self, query, projection=None):
        if self.boom:
            raise RuntimeError("mongo down")
        self.finds += 1
        return FakeCursor(self.docs)
    def find_one(self, query, projection=None):
        if self.boom:
            raise RuntimeError("mongo down")
        return self.contact
    def update_one(self, q, u):
        self.updates.append((q, u))


class FakeClient:
    def __init__(self, blocked, contacts):
        self.cols = {"blocked_numbers": blocked, "contacts": contacts}
    def __getitem__(self, db):
        return self.cols


def entry(number, **over):
    digits = "".join(c for c in number if c.isdigit())
    doc = {"_id": "id-" + digits, "kind": "number", "digits": digits, "tail": digits[-9:] if len(digits) > 9 else digits,
           "scope": "both", "treatment": "reject", "line": "company", "user_uuid": "", "number": number}
    doc.update(over)
    return doc


class Base(unittest.TestCase):
    def setUp(self):
        dps._blocked_cache.clear()
        dps._blocked_time.clear()
        dps._user_ext_cache.clear()
        dps._user_ext_time.clear()
        self.hits = []
        dps._count_block_hit = lambda db, i: self.hits.append(i)

    def use(self, blocked=None, contact=None, boom=False):
        self.blocked = FakeCollection(blocked, boom=boom)
        self.contacts = FakeCollection(contact=contact, boom=boom)
        dps._mongo = lambda: FakeClient(self.blocked, self.contacts)


class Matching(Base):
    def test_nothing_blocked(self):
        self.use([])
        self.assertIsNone(dps.blocked_caller_rule(DB, CO, "+14155551212"))

    def test_exact_number_company_wide(self):
        self.use([entry("+14155551212")])
        rule = dps.blocked_caller_rule(DB, CO, "14155551212")
        self.assertEqual(rule["treatment"], "reject")
        self.assertEqual(rule["kind"], "number")
        self.assertEqual(self.hits, ["id-14155551212"])

    def test_texts_only_block_lets_calls_through(self):
        self.use([entry("+14155551212", scope="messages")])
        self.assertIsNone(dps.blocked_caller_rule(DB, CO, "+14155551212"))

    def test_personal_block_only_on_that_persons_number(self):
        self.use([entry("+14155551212", line="personal", user_uuid="u-9")])
        self.assertIsNone(dps.blocked_caller_rule(DB, CO, "+14155551212", "u-1"))
        self.assertIsNone(dps.blocked_caller_rule(DB, CO, "+14155551212", None))
        self.assertIsNotNone(dps.blocked_caller_rule(DB, CO, "+14155551212", "u-9"))

    def test_prefix(self):
        self.use([entry("+1415", kind="prefix", tail="")])
        self.assertIsNotNone(dps.blocked_caller_rule(DB, CO, "+14155551212"))
        self.assertIsNotNone(dps.blocked_caller_rule(DB, CO, "4155551212"))
        self.assertIsNone(dps.blocked_caller_rule(DB, CO, "+16055551212"))

    def test_anonymous(self):
        self.use([entry("", kind="anonymous", digits="", tail="", _id="anon")])
        self.assertIsNotNone(dps.blocked_caller_rule(DB, CO, "anonymous"))
        self.assertIsNotNone(dps.blocked_caller_rule(DB, CO, ""))
        self.assertIsNotNone(dps.blocked_caller_rule(DB, CO, "Restricted"))
        self.assertIsNone(dps.blocked_caller_rule(DB, CO, "+14155551212"))

    def test_anonymous_caller_without_an_entry_rings_through(self):
        self.use([entry("+14155551212")])
        self.assertIsNone(dps.blocked_caller_rule(DB, CO, "anonymous"))

    def test_tail_match_survives_a_missing_country_code(self):
        self.use([entry("+442079460000")])
        self.assertIsNotNone(dps.blocked_caller_rule(DB, CO, "02079460000"))

    def test_shared_line_block_only_on_its_lines(self):
        self.use([entry("+14155551212", line="shared", did_digits=["15155814131"])])
        self.assertIsNotNone(dps.blocked_caller_rule(DB, CO, "+14155551212", None, "15155814131"))
        self.assertIsNotNone(dps.blocked_caller_rule(DB, CO, "+14155551212", None, "+15155814131"))
        self.assertIsNone(dps.blocked_caller_rule(DB, CO, "+14155551212", None, "16055550100"))
        self.assertIsNone(dps.blocked_caller_rule(DB, CO, "+14155551212", None, None))

    def test_contact_tag_still_blocks(self):
        self.use([], contact={"_id": "c1"})
        rule = dps.blocked_caller_rule(DB, CO, "+14155551212")
        self.assertEqual(rule["kind"], "contact")
        self.assertEqual(self.hits, [])
        self.assertTrue(dps.caller_is_blocked(DB, CO, "+14155551212"))

    def test_mongo_down_fails_open(self):
        self.use([], boom=True)
        self.assertIsNone(dps.blocked_caller_rule(DB, CO, "+14155551212"))

    def test_cached_for_a_minute_but_still_counted(self):
        self.use([entry("+14155551212")])
        dps.blocked_caller_rule(DB, CO, "+14155551212")
        dps.blocked_caller_rule(DB, CO, "+14155551212")
        self.assertEqual(self.blocked.finds, 1)
        self.assertEqual(len(self.hits), 2)

    def test_hit_counter_updates_the_entry(self):
        self.use([entry("+14155551212")])
        run = {}
        dps.threading = types.SimpleNamespace(Thread=lambda target, daemon: types.SimpleNamespace(start=target))
        import importlib
        dps._count_block_hit = importlib.reload  # placeholder replaced below
        # call the real one
        src_fn = [v for k, v in vars(dps).items() if k == "_count_block_hit"]
        spec2 = importlib.util.spec_from_file_location("dps2", TARGET)
        dps2 = importlib.util.module_from_spec(spec2)
        spec2.loader.exec_module(dps2)
        dps2._mongo = dps._mongo
        dps2.threading = types.SimpleNamespace(Thread=lambda target, daemon: types.SimpleNamespace(start=target))
        dps2._count_block_hit(DB, "id-14155551212")
        self.assertEqual(len(self.blocked.updates), 1)
        self.assertEqual(self.blocked.updates[0][1]["$inc"], {"hits": 1})


class Actions(Base):
    def setUp(self):
        super().setUp()
        dps.person_after_ring_actions = lambda route, ext, domain, co: [{"application": "lua", "data": "save-voicemail.lua"}]

    def flat(self, actions):
        return " | ".join("%s=%s" % (a["application"], a["data"]) for a in actions)

    def test_reject_is_out_of_service_then_603(self):
        text = self.flat(dps.blocked_caller_actions({"treatment": "reject", "kind": "number"}))
        self.assertIn("call_blocked=reject-number", text)
        self.assertIn("913.8", text)
        self.assertIn("respond=603 Decline", text)

    def test_default_is_reject(self):
        self.assertIn("respond=603", self.flat(dps.blocked_caller_actions()))

    def test_voicemail_uses_the_numbers_extension_route(self):
        text = self.flat(dps.blocked_caller_actions({"treatment": "voicemail", "kind": "number"}, CO, "x.mycountrymobile.com", "EXTENSION", "1000", {"user_uuid": "u-1"}))
        self.assertIn("call_blocked=voicemail-number", text)
        self.assertIn("save-voicemail.lua", text)
        self.assertNotIn("603", text)

    def test_spam_falls_back_to_the_numbers_owner(self):
        dps.user_extension = lambda uuid: "1007" if uuid == "u-1" else None
        text = self.flat(dps.blocked_caller_actions({"treatment": "spam", "kind": "prefix"}, CO, "x", "QUEUE", "q1", {"user_uuid": "u-1"}))
        self.assertIn("call_blocked=spam-prefix", text)
        self.assertIn("save-voicemail.lua", text)

    def test_voicemail_without_a_mailbox_rejects(self):
        dps.user_extension = lambda uuid: None
        text = self.flat(dps.blocked_caller_actions({"treatment": "voicemail", "kind": "number"}, CO, "x", "QUEUE", "q1", {"user_uuid": ""}))
        self.assertIn("respond=603", text)


if __name__ == "__main__":
    unittest.main(verbosity=1)
