"""The third transfer rule: a call WE dialled, handed to an outside number.

Two kinds of check, and it matters which is which.

  THE DECISION is tested by behaviour: every shape the stored setting can take,
  and every way reading it can fail, against the answer the switch must give.
  Only an explicit false may restrict - anything else taking transfers away from
  a company that never opened the page would be a silent, company-wide outage.

  THE WIRING is tested by structure: that the gate sits on the transfer path,
  after the external-transfer gate and before a provider is chosen, and that the
  dispatch passes on what it already worked out. `build_user_dialplan` reads a
  dozen tables before it reaches this branch, and a behavioural test of it here
  would be a test of the stubs. The behavioural proof of the wiring is a phone
  call on the switch - see the README - and this file does not pretend otherwise.
"""

import inspect
import sys
import unittest

from _target_loader import load_target

dps = load_target(sys.argv[1] if len(sys.argv) > 1 else "dialplan_service.py")


def stored(transfers):
    dps.company_section = lambda db, name: {"transfers": transfers} if name == "company_calling_permissions" else {}
    return dps.dialled_call_external_transfer_allowed("mcm_1")


class TheDecision(unittest.TestCase):
    def test_explicit_false_refuses(self):
        self.assertFalse(stored({"allow_outbound_call_external": False}))

    def test_explicit_true_allows(self):
        self.assertTrue(stored({"allow_outbound_call_external": True}))

    def test_key_absent_allows(self):
        self.assertTrue(stored({"allow_external": False}))

    def test_transfers_block_absent_allows(self):
        dps.company_section = lambda db, name: {}
        self.assertTrue(dps.dialled_call_external_transfer_allowed("mcm_1"))

    def test_no_company_record_allows(self):
        dps.company_section = lambda db, name: None
        self.assertTrue(dps.dialled_call_external_transfer_allowed("mcm_1"))

    def test_unreadable_record_allows(self):
        def boom(db, name):
            raise RuntimeError("database away")
        dps.company_section = boom
        self.assertTrue(dps.dialled_call_external_transfer_allowed("mcm_1"))

    def test_malformed_transfers_allows(self):
        self.assertTrue(stored("not-an-object"))

    def test_it_does_not_read_its_siblings_key(self):
        # allow_external off must not switch THIS rule off: they are separate
        # instructions, and an inbound call handed outside is allow_external's
        # business alone.
        self.assertTrue(stored({"allow_external": False, "allow_international": False}))


class TheWiring(unittest.TestCase):
    def setUp(self):
        self.body = inspect.getsource(dps.build_user_dialplan)

    def test_every_existing_caller_is_unaffected(self):
        params = inspect.signature(dps.build_user_dialplan).parameters
        self.assertIn("transfer_dialled", params)
        self.assertIs(params["transfer_dialled"].default, False)
        self.assertIs(params["transfer"].default, False)

    def test_gate_is_on_the_transfer_path_only(self):
        self.assertIn(
            "if transfer and transfer_dialled and not dialled_call_external_transfer_allowed(",
            self.body,
        )

    def test_gate_sits_after_the_external_gate_and_before_a_provider_is_chosen(self):
        external = self.body.index("not external_transfer_allowed(")
        ours = self.body.index("not dialled_call_external_transfer_allowed(")
        provider = self.body.index("provider = get_outbound_provider()")
        self.assertLess(external, ours)
        self.assertLess(ours, provider)

    def test_refusal_rejects_and_says_why(self):
        start = self.body.index("not dialled_call_external_transfer_allowed(")
        block = self.body[start:start + 700]
        self.assertIn("call_blocked=dialled-call-external-transfer-not-allowed", block)
        self.assertIn('"hangup", "data": "CALL_REJECTED"', block)
        self.assertIn("refused by company policy", block)

    def test_dispatch_passes_on_what_it_worked_out(self):
        source = inspect.getsource(dps)
        self.assertIn("xfer_leg_is_ours = bool(user)", source)
        self.assertIn("transfer_dialled=xfer_leg_is_ours", source)
        # worked out BEFORE the Referred-By fallback replaces `user`
        self.assertLess(source.index("xfer_leg_is_ours = bool(user)"),
                        source.index("if not user and ref_user and ref_domain:"))


if __name__ == "__main__":
    unittest.main(argv=sys.argv[:1], verbosity=1)
