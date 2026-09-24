#!/usr/bin/env python3
"""Print SUPERVISION_POLICY_DEFAULTS, lifted out of the REAL patched router,
as JSON - so a non-Python caller (the mirror test) can compare it without
re-typing the table a third time. Never imports the whole router.
"""
import importlib.util
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PACKAGE = os.path.dirname(HERE)
REPO = os.path.dirname(os.path.dirname(os.path.dirname(PACKAGE)))
C14_TOOLS = os.path.join(REPO, "backend-patches", "switch", "c14-switch-policy-parity", "tools")
sys.path.insert(0, C14_TOOLS)
import lift  # noqa: E402

LIVE_ROUTER = os.path.join(PACKAGE, "live", "dialplan_service.py")


def main():
    with open(LIVE_ROUTER, "r", encoding="utf-8") as handle:
        source = handle.read()
    spec = importlib.util.spec_from_file_location(
        "spd_patch", os.path.join(PACKAGE, "patch_switch_supervision_policy_defaults.py"))
    patcher = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(patcher)
    patched = patcher.patched_text(source)
    ns = lift.lift(patched, ["SUPERVISION_POLICY_DEFAULTS"])
    print(json.dumps(ns["SUPERVISION_POLICY_DEFAULTS"]))


if __name__ == "__main__":
    main()
