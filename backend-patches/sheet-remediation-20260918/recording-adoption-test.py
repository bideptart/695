"""Read-only branch tests against a supplied switch source; no service import or DB access."""
import ast
import json
import pathlib
import sys
import time
import unittest
from unittest.mock import Mock

source = pathlib.Path(sys.argv.pop(1))
tree = ast.parse(source.read_text())
names = {"effective_recording_policy", "_as_object"}
body = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in names]
assert {node.name for node in body} == names
code = compile(ast.Module(body=body, type_ignores=[]), str(source), "exec")


class RecordingAdoptionTest(unittest.TestCase):
    def setUp(self):
        self.preference = {"automatic": {"enabled": True, "value": "incoming"}}
        self.ns = {
            "json": json, "time": time,
            "_effective_recording_cache": {}, "_effective_recording_time": {},
            "CALLING_RULES_CACHE_SECONDS": 5,
            "user_policy_record": Mock(return_value={
                "uuid": "user", "site_uuid": "office",
                "settings": {"recording": self.preference},
            }),
            "site_policy_section": Mock(return_value={}),
            "company_recording_policy": Mock(return_value="all"),
            "effective_policy_node": Mock(return_value=(self.preference, "user", None)),
            "_recording_mode": Mock(return_value="incoming"),
            "log": Mock(),
        }
        exec(code, self.ns)

    def resolve(self):
        return self.ns["effective_recording_policy"]("tenant", "company", user_uuid="user")

    def test_no_office_policy_preserves_company_behavior(self):
        self.ns["site_policy_section"].return_value = None
        self.assertEqual(self.resolve(), "all")
        self.ns["effective_policy_node"].assert_not_called()

    def test_adopted_office_passes_personal_preference_to_resolver(self):
        self.assertEqual(self.resolve(), "incoming")
        self.ns["effective_policy_node"].assert_called_once_with(
            "tenant", "company", "office", "recording", self.preference)
        self.ns["company_recording_policy"].assert_not_called()

    def test_uses_resolved_locked_node_not_raw_personal_value(self):
        locked = {"automatic": {"enabled": False}}
        self.ns["effective_policy_node"].return_value = (locked, "company", "company")
        self.ns["_recording_mode"].return_value = "off"
        self.assertEqual(self.resolve(), "off")
        self.ns["_recording_mode"].assert_called_once_with(locked)

    def test_absent_effective_node_is_off(self):
        self.ns["effective_policy_node"].return_value = (None, "company", None)
        self.assertEqual(self.resolve(), "off")
        self.ns["_recording_mode"].assert_not_called()

    def test_lookup_failure_is_off(self):
        self.ns["site_policy_section"].side_effect = RuntimeError("unavailable")
        self.assertEqual(self.resolve(), "off")


if __name__ == "__main__":
    unittest.main()
