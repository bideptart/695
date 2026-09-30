#!/usr/bin/env python3
"""A menu key value "<queue>~<skill>" sets cc_selected_skill on the call.
Run next to dialplan_service.py:  python3 menu_skill_test.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("DB_HOST", "127.0.0.1")
import dialplan_service as dp  # noqa: E402

Q = "6aa0ed852a09c9ea8585d400"
S = "6aa0ed852a09c9ea8585d467"


class Split(unittest.TestCase):
    def test_plain_value(self):
        self.assertEqual(dp.split_menu_skill(Q), (Q, ""))
        self.assertEqual(dp.split_menu_skill(""), ("", ""))
        self.assertEqual(dp.split_menu_skill(None), ("", ""))

    def test_with_skill(self):
        self.assertEqual(dp.split_menu_skill("%s~%s" % (Q, S)), (Q, S))
        self.assertEqual(dp.split_menu_skill(" %s ~ %s " % (Q, S)), (Q, S))


class Transfer(unittest.TestCase):
    """build_transfer_dialplan hands a synthetic route to the inbound builder;
    the builder is stubbed so no database is touched. What matters is the
    route it receives."""

    def setUp(self):
        self.seen = {}
        self._orig = dp.build_inbound_dialplan
        self._orig_company = dp.company_uuid_for_db

        def fake_builder(params, row, domain, transfer=False):
            self.seen["row"] = row
            self.seen["transfer"] = transfer
            return '<context name="public"><extension name="x"/></context>'

        dp.build_inbound_dialplan = fake_builder
        dp.company_uuid_for_db = lambda db_name: "co-1"

    def tearDown(self):
        dp.build_inbound_dialplan = self._orig
        dp.company_uuid_for_db = self._orig_company

    def route(self, context, dest):
        params = {"variable_company_uuid": "co-1", "variable_forward_name": "Sales"}
        xml = dp.build_transfer_dialplan(params, context, dest, "acme.example.com")
        return self.seen["row"]["forward_call_actions"]["call_handling"]["business_hours"], xml

    def test_queue_without_skill_is_unchanged(self):
        route, xml = self.route("queue", Q)
        self.assertEqual(route["value"], Q)
        self.assertNotIn("selected_skill", route)
        self.assertIn('<context name="queue">', xml)

    def test_queue_with_skill(self):
        route, _ = self.route("queue", "%s~%s" % (Q, S))
        self.assertEqual(route["value"], Q)
        self.assertEqual(route["selected_skill"], S)

    def test_skill_ignored_for_other_targets(self):
        route, _ = self.route("extension", "1001~%s" % S)
        self.assertEqual(route["value"], "1001")
        self.assertNotIn("selected_skill", route)


class QueueActions(unittest.TestCase):
    """The QUEUE branch emits cc_selected_skill only when the route carries one.
    Proven on the source text: the branch reads biz_hours.get("selected_skill")
    and emits exactly one set action for it."""

    def test_source_wiring(self):
        src = open(dp.__file__).read()
        self.assertEqual(src.count('cc_selected_skill=%s'), 1)
        self.assertIn('biz_hours.get("selected_skill")', src)


if __name__ == "__main__":
    unittest.main(verbosity=1)
