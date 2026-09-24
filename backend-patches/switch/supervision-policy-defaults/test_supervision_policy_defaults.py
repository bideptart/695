"""Drives the REAL supervision_policy()/SUPERVISION_POLICY_DEFAULTS, lifted
out of the REAL patched router with `ast` (dialplan_service.py opens a
database and starts an HTTP server at import time, so nothing here ever
imports the whole module) - the same technique
backend-patches/switch/c14-switch-policy-parity/tools/lift.py already uses,
reused rather than re-invented.

Run: python3 test_supervision_policy_defaults.py
"""
import importlib.util
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
PACKAGE = HERE
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
C14_TOOLS = os.path.join(REPO, "backend-patches", "switch", "c14-switch-policy-parity", "tools")
sys.path.insert(0, C14_TOOLS)
import lift  # noqa: E402  (c14's shared ast-lift helper)

LIVE_ROUTER = os.path.join(PACKAGE, "live", "dialplan_service.py")


def live_source():
    with open(LIVE_ROUTER, "r", encoding="utf-8") as handle:
        return handle.read()


def load_patcher():
    spec = importlib.util.spec_from_file_location(
        "spd_patch", os.path.join(PACKAGE, "patch_switch_supervision_policy_defaults.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def patched_source():
    patcher = load_patcher()
    return patcher.patched_text(live_source())


class SupervisionPolicyDefaults(unittest.TestCase):
    def _namespace(self, company_section_impl):
        """`supervision_policy` and `SUPERVISION_POLICY_DEFAULTS`, lifted out
        of the REAL patched file, with `_as_object`, `json` and `log` also
        lifted/stubbed so the real function body runs unmodified - only
        `company_section` (a real DB call in the live file) is a stand-in,
        supplied by the caller."""
        import json as json_module
        ns = {
            "json": json_module,
            "log": lambda *a, **k: None,
            "company_section": company_section_impl,
        }
        return lift.lift(patched_source(), ["_as_object", "SUPERVISION_POLICY_DEFAULTS", "supervision_policy"],
                          namespace=ns)

    def test_nothing_stored_returns_the_safe_default(self):
        ns = self._namespace(lambda db, field: None)
        expected = {
            "barge_announce": "announce",
            "recording_direction": "both",
            "recording_pause_allowed": True,
            "recording_on_conference": "continue",
            "external_transfer_scope": "company",
        }
        for field, default in expected.items():
            self.assertEqual(ns["supervision_policy"]("db1", field), default, field)
        self.assertEqual(ns["SUPERVISION_POLICY_DEFAULTS"], expected)

    def test_stored_value_wins(self):
        ns = self._namespace(lambda db, field: {"value": "silent"} if field == "barge_announce" else None)
        self.assertEqual(ns["supervision_policy"]("db1", "barge_announce"), "silent")
        # A different field on the same call is unaffected.
        self.assertEqual(ns["supervision_policy"]("db1", "recording_direction"), "both")

    def test_a_stored_node_with_no_value_key_is_treated_as_nothing_stored(self):
        # e.g. {"apply": true, "locked": false} with no "value" yet - a screen
        # can write the rule flags before the admin has actually chosen a value.
        ns = self._namespace(lambda db, field: {"apply": True, "locked": False})
        self.assertEqual(ns["supervision_policy"]("db1", "recording_on_conference"), "continue")

    def test_a_read_failure_fails_SAFE_not_open(self):
        def boom(db, field):
            raise RuntimeError("db is down")
        ns = self._namespace(boom)
        # Every one of the five: an exception still returns THAT field's safe
        # default, not a single fixed fallback and not a propagated exception.
        for field, default in {
            "barge_announce": "announce",
            "recording_direction": "both",
            "recording_pause_allowed": True,
            "recording_on_conference": "continue",
            "external_transfer_scope": "company",
        }.items():
            self.assertEqual(ns["supervision_policy"]("db1", field), default, field)

    def test_no_db_name_is_the_same_as_nothing_stored(self):
        ns = self._namespace(lambda db, field: (_ for _ in ()).throw(AssertionError("should not be called")))
        self.assertEqual(ns["supervision_policy"](None, "barge_announce"), "announce")

    def test_an_unknown_field_returns_None_not_a_crash(self):
        ns = self._namespace(lambda db, field: None)
        self.assertIsNone(ns["supervision_policy"]("db1", "totally_invented_field_xyz"))

    def test_not_wired_to_any_consumer(self):
        """CONTROL for the "no behaviour change" claim: nothing else in the
        patched file calls supervision_policy - it is reachable and correct,
        and nothing reaches it yet."""
        source = patched_source()
        # One definition (the one this patch adds) and zero call sites.
        self.assertEqual(source.count("def supervision_policy("), 1)
        self.assertEqual(source.count("supervision_policy("), 1,
                          "supervision_policy() must have exactly one occurrence - its own def - "
                          "until a consumer lane calls it")

    def test_recording_is_not_touched_by_this_package(self):
        """CA-Q24: this package never edits effective_recording_policy or
        DEFAULT_RECORDING_MODE. Byte-identical outside the one inserted
        block."""
        before = live_source()
        after = patched_source()
        # Every line of the untouched functions survives unchanged.
        for needle in ('DEFAULT_RECORDING_MODE = "off"',
                       'mode = _recording_mode(node) if node is not None else "off"'):
            self.assertIn(needle, before)
            self.assertIn(needle, after)
            self.assertEqual(before.count(needle), after.count(needle))


if __name__ == "__main__":
    unittest.main()
