#!/usr/bin/env python3
"""Static safety checks for the deployed switch integration."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIALPLAN = (ROOT / "live/fs-xml-api/dialplan_service.py").read_text()
LUA = (ROOT / "live/freeswitch/verify-voicemail-pin.lua").read_text()

assert "FROM voicemail_pin_rollout_policies" in DIALPLAN
assert '"required": False, "active": False' in DIALPLAN
assert 'mandatory_missing = rollout["active"] and not compliant' in DIALPLAN
assert '"data": "vm_pin_missing=%s"' in DIALPLAN
assert '"data": "vm_pin_policy_version=%d"' in DIALPLAN
assert 'session:getVariable("vm_pin_missing")' in LUA
assert 'session:hangup("CALL_REJECTED")' in LUA
assert "voicemail_pin.value" not in DIALPLAN

compile(DIALPLAN, str(ROOT / "live/fs-xml-api/dialplan_service.py"), "exec")
print("switch rollout safety checks passed")
