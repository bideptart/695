#!/usr/bin/env python3
"""D21: outbound handset calls are counted, under their own realm, and fail open.

Run in a directory holding PATCHED copies:  PYTHONPATH=<dir> python3 test_outbound_channel_limit.py <dir>
"""
import importlib, os, re, sys, unittest
D = sys.argv[1] if len(sys.argv) > 1 else "."
sys.path.insert(0, D)
cl = importlib.import_module("channel_limit")
SRC = open(os.path.join(D, "dialplan_service.py"), encoding="utf-8").read()


class Allowance(unittest.TestCase):
    def test_two_per_licence_plus_two(self):
        self.assertEqual([cl.outbound_allowance(n) for n in (0, 1, 5, 10)], [2, 4, 12, 22])

    def test_capped_like_its_sibling(self):
        self.assertEqual(cl.outbound_allowance(2001), cl.MAX_ALLOWANCE)

    def test_unknown_count_means_no_limit_never_zero(self):
        for bad in (None, "x", -1, True):
            self.assertIsNone(cl.outbound_allowance(bad))
            self.assertEqual(cl.outbound_limit_actions("c-1", bad), [])

    def test_action_uses_its_own_realm(self):
        a = cl.outbound_limit_actions("c-5", 5)
        self.assertEqual(a, [{"application": "limit", "data": "hash company_outbound_channels c-5 12 !USER_BUSY"}])
        # control: the inbound action is untouched and lives in a DIFFERENT realm
        self.assertEqual(cl.limit_actions("c-5", 5)[0]["data"], "hash company_channels c-5 6 !USER_BUSY")
        self.assertNotEqual(cl.OUTBOUND_REALM, cl.LIMIT_REALM)

    def test_a_uuid_that_could_split_the_command_is_refused(self):
        self.assertEqual(cl.outbound_limit_actions("c 5", 5), [])
        self.assertEqual(cl.outbound_limit_actions("", 5), [])


class Dialplan(unittest.TestCase):
    def test_guard_is_in_the_outbound_builder_and_in_front_of_the_bridge(self):
        i = SRC.index("outbound_guard = outbound_limit_actions(")
        self.assertLess(i, SRC.index("actions = outbound_guard + fraud_guard + [", i))

    def test_an_onnet_call_is_NOT_counted(self):
        """It never reaches the carrier, and its loopback already costs the
        destination company an inbound channel."""
        block = SRC[SRC.index("onnet = onnet_leg("):SRC.index("actions = outbound_guard + fraud_guard + [")]
        self.assertIn("if not onnet and not transfer:", block)
        # the guard is computed AFTER onnet is known, or it could not test it
        self.assertLess(SRC.index("onnet = onnet_leg("), SRC.index("outbound_guard = outbound_limit_actions("))

    def test_a_transfer_is_NOT_counted_matching_the_inbound_sibling(self):
        block = SRC[SRC.index("onnet = onnet_leg("):SRC.index("actions = outbound_guard + fraud_guard + [")]
        self.assertIn("not transfer", block)
        # the inbound limiter's own exemption, as the control that this matches it
        self.assertIn("[] if transfer else limit_actions(", SRC)

    def test_exactly_one_call_site_and_the_campaign_builder_is_not_touched(self):
        self.assertEqual(len(re.findall(r"outbound_limit_actions\(company_uuid", SRC)), 1)
        s = SRC.index("def build_campaign_dialplan"); e = SRC.index("\ndef ", s + 10)
        self.assertNotIn("outbound_limit_actions", SRC[s:e])

    def test_a_failure_inside_the_guard_cannot_stop_the_call(self):
        block = SRC[SRC.index("outbound_guard = outbound_limit_actions(") - 40: SRC.index("actions = outbound_guard + fraud_guard + [")]
        self.assertIn("except Exception", block)
        self.assertIn("outbound_guard = []", block)


if __name__ == "__main__":
    unittest.main(argv=[sys.argv[0]], verbosity=1)
