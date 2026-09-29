#!/usr/bin/env python3
# Real behavioural check of the department-bridge-target composition,
# against a copy of the live (unpatched) dialplan_service.py, imported as a
# module (its __main__ guard prevents the HTTP server from starting).
# Read-only: no write to any table, no HTTP call, no channel touched.
#
# Run on a host with the same MYSQL_DSN and sibling modules
# (channel_limit.py etc.) as the live fs-xml-api process, e.g.:
#   FXPID=<fs-xml-api pid>
#   export MYSQL_DSN=$(tr '\0' '\n' < /proc/$FXPID/environ | grep '^MYSQL_DSN=' | cut -d= -f2-)
#   export PYTHONPATH=/opt/fs-xml-api-1.2.5
#   python3 department-endpoint-real.test.py <copy-of-dialplan_service.py> <real group uuid> <domain>
import importlib.util
import json
import sys

PATCHED_COPY = sys.argv[1]
GROUP_UUID = sys.argv[2]
DOMAIN = sys.argv[3]

spec = importlib.util.spec_from_file_location("dialplan_service_under_test", PATCHED_COPY)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

db_name = mod.domain_to_dbname(DOMAIN)
print("db_name:", db_name)
company_uuid = mod.company_uuid_for_db(db_name)
print("company_uuid:", company_uuid)
group = mod.department_record(db_name, GROUP_UUID)
print("group record:", json.dumps(group, default=str))
target = ""
if group and group.get("extensions"):
    target = mod.department_bridge_target(
        group["extensions"], DOMAIN, group.get("strategy") or "ring_all",
        company_uuid, group_key=GROUP_UUID)
print("bridge_target:", target)

# Control: an unknown group must come back empty, not throw, not invent a target.
control_group = mod.department_record(db_name, "00000000-0000-0000-0000-000000000000")
print("control (unknown group):", control_group)
assert control_group is None, "control should be None for a non-existent group"
print("CONTROL OK: unknown group -> None, not a fabricated target")

assert target, "expected a non-empty bridge target for a real group with members"
assert "user/1000_web@" in target or "user/9787_web@" in target, "expected at least one real member's web leg in the bridge string"
print("REAL CHECK OK: bridge target contains a real member leg")
