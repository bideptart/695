#!/usr/bin/env python3
"""What changes, and what must not, when the person's recording node survives.

HOW THIS TEST AVOIDS LYING TO ITSELF
  It does not reimplement the resolver. It extracts the REAL function bodies -
  _as_object, _rule_flags, _recording_mode, resolve_policy_node,
  effective_policy_node, company_recording_policy, effective_recording_policy -
  straight out of dialplan_service.py with ast, and runs them. Only the four
  things that touch MySQL or the journal are stubbed: company_section(),
  site_policy_section(), user_policy_record() and log().

  It runs every case TWICE: once against the original file and once against the
  patched one. A test that only shows the new answer cannot tell you whether it
  broke the old one, and most of the estate is the old one.

  Every company and person node below is a real shape copied out of
  104.194.8.181, not an invention.

USAGE
  policy-person-fallback-test.py ORIGINAL.py PATCHED.py
"""
import ast
import sys
import time

WANT = ["_as_object", "_rule_flags", "_recording_mode", "resolve_policy_node",
        "effective_policy_node", "company_recording_policy",
        "effective_recording_policy"]


def load(path, company_node, office_node, person_settings):
    """Run the real functions out of `path` against one stubbed world."""
    tree = ast.parse(open(path, encoding="utf-8").read())
    src = open(path, encoding="utf-8").read().splitlines(keepends=True)
    ns = {
        "time": time, "json": __import__("json"), "re": __import__("re"),
        "DEFAULT_RECORDING_MODE": "off",
        "CALLING_RULES_CACHE_SECONDS": 0,       # never serve a cached answer
        "OFFICE_POLICY_SECTIONS": ("voicemail_pin", "recording", "transcription",
                                   "ai_call_monitoring", "display_number",
                                   "operational_hours"),
        "_recording_cache": {}, "_recording_cache_time": {},
        "_effective_recording_cache": {}, "_effective_recording_time": {},
        "log": lambda *a, **k: None,
        "company_section": lambda db, section: company_node if section == "recording" else None,
        "site_policy_section": lambda c, s, section: office_node,
        "user_policy_record": lambda c, user_uuid=None, extension=None: (
            {"uuid": "u1", "site_uuid": "s1", "settings": person_settings}
            if person_settings is not None else None),
    }
    found = set()
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name in WANT:
            exec("".join(src[node.lineno - 1:node.end_lineno]), ns)
            found.add(node.name)
    missing = set(WANT) - found
    if missing:
        raise SystemExit("ABORT: could not extract %s from %s" % (sorted(missing), path))
    return ns["effective_recording_policy"]


# ---- real shapes, read off 181 on 20 Sep 2026 -------------------------------

COMPANY_ON_NOT_LOCKED = {          # mcm_1787814329776 - 12 people opted out here
    "override": False,
    "automatic": {"label": "All", "value": "all", "enabled": True},
}
COMPANY_ON_APPLIED_LOCKED = {      # mcm_1787817157170 - the override is legitimate
    "apply": True, "locked": True, "override": True,
    "automatic": {"label": "All", "value": "all", "enabled": True},
}
COMPANY_OFF = {                    # mcm_1787400463485
    "automatic": {"label": "Incoming", "value": "incoming", "enabled": False},
}
COMPANY_UNSET = None

PERSON_OFF = {"recording": {"automatic": {"label": "All", "value": "all", "enabled": False}}}
PERSON_ON = {"recording": {"automatic": {"label": "All", "value": "all", "enabled": True}}}
PERSON_NO_NODE = {"role": {"label": "ADMIN"}}      # 18 of 149 live people
NO_PERSON_ROW = None                                # extension not in the central table

CASES = [
    # (name, company node, person settings, expected BEFORE, expected AFTER)
    ("CONSENT - person OFF, company ON and not locked",
     COMPANY_ON_NOT_LOCKED, PERSON_OFF, "all", "off"),
    ("OWNER'S CASE - person ON, company OFF",
     COMPANY_OFF, PERSON_ON, "off", "all"),
    ("OWNER'S CASE - person ON, company never set",
     COMPANY_UNSET, PERSON_ON, "off", "all"),
    ("COMPANY LOCK - person OFF, company ON, applied AND locked",
     COMPANY_ON_APPLIED_LOCKED, PERSON_OFF, "all", "all"),
    ("COMPANY LOCK - person ON, company OFF but applied and locked",
     {"apply": True, "locked": True, "automatic": {"value": "all", "enabled": False}},
     PERSON_ON, "off", "off"),
    ("CONTROL - person has no recording node, company ON not locked",
     COMPANY_ON_NOT_LOCKED, PERSON_NO_NODE, "all", "all"),
    ("CONTROL - person has no recording node, company ON applied+locked",
     COMPANY_ON_APPLIED_LOCKED, PERSON_NO_NODE, "all", "all"),
    ("CONTROL - person has no recording node, company OFF",
     COMPANY_OFF, PERSON_NO_NODE, "off", "off"),
    ("CONTROL - no person row at all, company ON not locked",
     COMPANY_ON_NOT_LOCKED, NO_PERSON_ROW, "all", "all"),
    ("CONTROL - no person row at all, company OFF",
     COMPANY_OFF, NO_PERSON_ROW, "off", "off"),
    ("CONTROL - person OFF, company OFF",
     COMPANY_OFF, PERSON_OFF, "off", "off"),
    ("CONTROL - person OFF, company never set",
     COMPANY_UNSET, PERSON_OFF, "off", "off"),
    ("DIRECTION - person wants incoming only, company ON not locked",
     COMPANY_ON_NOT_LOCKED,
     {"recording": {"automatic": {"value": "incoming", "enabled": True}}},
     "all", "incoming"),
]


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    original, patched = sys.argv[1], sys.argv[2]

    print("original  %s" % original)
    print("patched   %s" % patched)
    print()
    print("%-58s %-8s %-8s %s" % ("case", "before", "after", "verdict"))
    print("-" * 96)

    failures = changed = 0
    for name, company, person, want_before, want_after in CASES:
        before = load(original, company, None, person)("db", "c1", "s1", user_uuid="u1")
        after = load(patched, company, None, person)("db", "c1", "s1", user_uuid="u1")
        ok = (before == want_before) and (after == want_after)
        if not ok:
            failures += 1
            verdict = "FAIL expected %s -> %s" % (want_before, want_after)
        elif before != after:
            changed += 1
            verdict = "CHANGED, intentionally"
        else:
            verdict = "unchanged"
        print("%-58s %-8s %-8s %s" % (name[:58], before, after, verdict))

    print("-" * 96)
    print("%d cases: %d changed on purpose, %d byte-identical, %d FAILED"
          % (len(CASES), changed, len(CASES) - changed - failures, failures))
    if failures:
        print("\nFAILED")
        return 1
    print("\nEvery case that must not move, did not move.")
    print("A unit test is still the weakest evidence there is for a switch change.")
    print("This does not replace a real call: see docs/AUDIT-POLICY-GATE-2026-09-20.md §6.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
