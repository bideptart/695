#!/usr/bin/env python3
"""MCM_PREVIEW_RING_CAP_V1 - the dialplan half, tested on a patched copy.

Usage: ring_cap_test.py <patched dialplan_service.py>

The helper is cut out of the patched file with `ast` and run on its own, so
nothing imports dialplan_service (whose import opens database pools). The
placement of the call is checked on the source: it sits in
build_user_dialplan's action list, directly before the carrier bridge.
"""
import ast
import os
import sys
import unittest

PATH = sys.argv.pop(1) if len(sys.argv) > 1 else os.environ.get("MCM_PATCHED_DIALPLAN", "")
NAMES = ("_mcm_ring_cap_seconds", "CAMPAIGN_RING_CAP_SECONDS", "campaign_ring_cap_actions")


def load(env_value=None):
    with open(PATH, encoding="utf-8") as f:
        source = f.read()
    tree = ast.parse(source)
    keep = []
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name in NAMES:
            keep.append(node)
        elif isinstance(node, ast.Assign) and any(
                isinstance(t, ast.Name) and t.id in NAMES for t in node.targets):
            keep.append(node)
    module = ast.Module(body=keep, type_ignores=[])
    old = os.environ.get("MCM_CAMPAIGN_RING_CAP_SECONDS")
    try:
        if env_value is None:
            os.environ.pop("MCM_CAMPAIGN_RING_CAP_SECONDS", None)
        else:
            os.environ["MCM_CAMPAIGN_RING_CAP_SECONDS"] = env_value
        scope = {"os": os}
        exec(compile(module, PATH, "exec"), scope)  # noqa: S102 - our own patched file
    finally:
        if old is None:
            os.environ.pop("MCM_CAMPAIGN_RING_CAP_SECONDS", None)
        else:
            os.environ["MCM_CAMPAIGN_RING_CAP_SECONDS"] = old
    return scope, source


CAMPAIGN = {"variable_sip_h_X-CampaignUuid": "6ae9b71b32a123622bf9d310"}


class RingCap(unittest.TestCase):
    def test_campaign_call_gets_the_answer_timer(self):
        scope, _ = load()
        self.assertEqual(scope["campaign_ring_cap_actions"](CAMPAIGN, None, False),
                         [{"application": "set", "data": "bridge_answer_timeout=45"}])

    def test_env_sets_the_seconds_and_zero_turns_it_off(self):
        scope, _ = load("60")
        self.assertEqual(scope["campaign_ring_cap_actions"](CAMPAIGN)[0]["data"], "bridge_answer_timeout=60")
        scope, _ = load("0")
        self.assertEqual(scope["campaign_ring_cap_actions"](CAMPAIGN), [])
        scope, _ = load("rubbish")
        self.assertEqual(scope["campaign_ring_cap_actions"](CAMPAIGN)[0]["data"], "bridge_answer_timeout=45")

    def test_ordinary_calls_transfers_and_onnet_are_untouched(self):
        scope, _ = load()
        f = scope["campaign_ring_cap_actions"]
        self.assertEqual(f({}, None, False), [])
        self.assertEqual(f(None), [])
        self.assertEqual(f({"variable_sip_h_X-CampaignUuid": "  "}), [])
        self.assertEqual(f(CAMPAIGN, "loopback/+15551234567/public", False), [])
        self.assertEqual(f(CAMPAIGN, None, True), [])

    def test_the_timer_is_set_right_before_the_carrier_bridge(self):
        _, source = load()
        start = source.index("def build_user_dialplan(params, user, domain, transfer=False):")
        end = source.find("\ndef ", start + 10)
        body = source[start:end]
        cap = body.index("campaign_ring_cap_actions(params, onnet, transfer)")
        bridge = body.index('{"application": "bridge", "data": onnet or outbound_dialstring(provider, dest, caller_id)}')
        self.assertLess(cap, bridge)
        self.assertNotIn('"application"', body[cap:bridge].split("\n", 1)[1].split("{\"application\": \"bridge\"")[0])


if __name__ == "__main__":
    unittest.main(verbosity=1)
