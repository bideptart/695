#!/usr/bin/env python3
import ast
import pathlib
import unittest

SOURCE = pathlib.Path(__file__).parents[1] / "fs-xml-api" / "dialplan_service.py"
TREE = ast.parse(SOURCE.read_text(encoding="utf-8"), filename=str(SOURCE))
WANTED = {"_as_object", "_rule_flags", "resolve_policy_node", "_recording_mode"}
BODY = [node for node in TREE.body if isinstance(node, ast.FunctionDef) and node.name in WANTED]
MODULE = ast.Module(body=BODY, type_ignores=[])
NAMESPACE = {"json": __import__("json"), "DEFAULT_RECORDING_MODE": "all"}
exec(compile(MODULE, str(SOURCE), "exec"), NAMESPACE)

flags = NAMESPACE["_rule_flags"]
resolve = NAMESPACE["resolve_policy_node"]
recording_mode = NAMESPACE["_recording_mode"]


def rule(value, apply=False, locked=False):
    return {"automatic": {"enabled": True, "value": value}, "apply": apply, "locked": locked}


class CentralOfficePolicyTest(unittest.TestCase):
    def test_legacy_flags_match_api(self):
        self.assertEqual(flags({"override": True}), (True, False))
        self.assertEqual(flags({"override": False}), (False, True))
        self.assertEqual(flags({}), (False, False))

    def test_user_overrides_open_office_and_company(self):
        company = rule("company", apply=True)
        office = rule("office", apply=True)
        user = rule("user")
        value, source, locked_by = resolve(company, office, user)
        self.assertEqual(value, user)
        self.assertEqual((source, locked_by), ("user", None))

    def test_office_lock_stops_user(self):
        company = rule("company", apply=True)
        office = rule("office", apply=True, locked=True)
        value, source, locked_by = resolve(company, office, rule("user"))
        self.assertEqual(value, office)
        self.assertEqual((source, locked_by), ("office", "office"))

    def test_company_lock_stops_office_and_user(self):
        company = rule("company", apply=True, locked=True)
        value, source, locked_by = resolve(company, rule("office", apply=True, locked=True), rule("user"))
        self.assertEqual(value, company)
        self.assertEqual((source, locked_by), ("company", "company"))

    def test_lock_without_apply_preserves_user(self):
        company = rule("company", locked=True)
        user = rule("user")
        value, source, locked_by = resolve(company, None, user)
        self.assertEqual(value, user)
        self.assertEqual((source, locked_by), ("user", "company"))

    def test_recording_value_is_read_from_resolved_node(self):
        self.assertEqual(recording_mode(rule("incoming")), "incoming")
        self.assertEqual(recording_mode({"automatic": {"enabled": False}}), "off")

    def test_source_contains_tenant_safe_central_query_and_call_path_adoption(self):
        source = SOURCE.read_text(encoding="utf-8")
        self.assertIn("FROM site_policy_sections p", source)
        self.assertIn("s.company_uuid = p.company_uuid", source)
        self.assertIn("p.company_uuid = %s AND p.site_uuid = %s AND p.section = %s", source)
        self.assertIn("effective_operational_hours(", source)
        self.assertGreaterEqual(source.count("effective_recording_policy("), 7)
        self.assertIn("display_number_caller_id(\n        domain_to_dbname(domain), company_uuid, user_uuid, user.get(\"site_uuid\"), caller_id)", source)
        self.assertIn('if site_policy_section(company_uuid, resolved_site, "recording") is None:', source)
        self.assertIn('if site_policy_section(company_uuid, policy_site, "operational_hours") is None:', source)
        self.assertIn("Exact pre-central behaviour", source)


if __name__ == "__main__":
    unittest.main()
