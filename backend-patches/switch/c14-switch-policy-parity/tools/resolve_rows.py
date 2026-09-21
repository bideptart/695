#!/usr/bin/env python3
"""Print the PATCHED switch resolver's answer for every row of the fixture.

Spawned by tests/switch-resolver-parity-test.cjs, which runs the same rows
through the TypeScript resolver and compares. Writes nothing; prints one JSON
object on stdout.

Run: python3 tools/resolve_rows.py [path/to/resolver-cases.json]
"""

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lift  # noqa: E402

RULE_FLAGS = ("apply", "locked", "override")


def strip_flags(value):
    """The flags describe the RULE, never a person. The TS resolver strips them
    from the value it returns; this strips them for the comparison only."""
    if isinstance(value, list):
        return [strip_flags(item) for item in value]
    if isinstance(value, dict):
        return {k: strip_flags(v) for k, v in value.items() if k not in RULE_FLAGS}
    return value


def main():
    fixture = (sys.argv[1] if len(sys.argv) > 1
               else os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                 "..", "fixtures", "resolver-cases.json"))
    with open(os.path.abspath(fixture), "r", encoding="utf-8") as handle:
        cases = json.load(handle)

    space = lift.resolver_namespace(lift.edit1_only(lift.live_source()))
    resolve = space["resolve_policy_node"]

    rows = []
    for group in ("namedCases", "gridCases"):
        for case in cases.get(group, []):
            value, source, locked_by = resolve(
                case.get("company"), case.get("office"), case.get("user"))
            rows.append({
                "group": group,
                "name": case["name"],
                "value": strip_flags(value),
                "source": source,
                "lockedBy": locked_by,
            })

    json.dump({"rows": rows}, sys.stdout)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
