#!/usr/bin/env python3
"""Caller-ID policy - the two readers and the gate, run as the switch runs
them (lifted with `ast` out of the router this package's own patcher
produces - see tools/lift.py). Node-free; no database, no HTTP server.

EVERY CASE HAS A CONTROL:

  helpers   true / false / absent (fail-open) / unreadable (fail-open,
            exception) for BOTH allow_hidden and allow_office_or_group_number
  gate      own DID (no-op), office DID allowed (no-op), office DID refused
            in enforce (swapped to own DID), office DID in report (unchanged,
            logged), hidden allowed (no-op), hidden refused in enforce
            (rule dropped), hidden in report (unchanged, logged), emergency
            destination (both refusals present but untouched), no own DID
            (office check skipped, nothing to substitute)

NOTHING HERE TOUCHES 181. Run:
  python3 backend-patches/switch/caller-id-policy/tests/test_caller_id_policy.py
"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PACKAGE = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(PACKAGE, "tools"))
import lift  # noqa: E402

passed, failures = 0, []


def ok(name, condition, detail=""):
    global passed
    if condition:
        passed += 1
    else:
        failures.append("%s%s" % (name, (" - " + detail) if detail else ""))


def eq(name, actual, expected):
    ok(name, actual == expected, "expected %r, got %r" % (expected, actual))


SOURCE = lift.patched_source()

COMPANY = "co-uuid-1"
DB = "mcm_test"

# --------------------------------------------------------------------------
# 1. hidden_caller_id_allowed / office_or_group_caller_id_allowed
# --------------------------------------------------------------------------

def settings(allow_hidden=None, allow_office=None):
    caller_id = {}
    if allow_hidden is not None:
        caller_id["allow_hidden"] = allow_hidden
    if allow_office is not None:
        caller_id["allow_office_or_group_number"] = allow_office
    return {DB: {"caller_id": caller_id}}


ns = lift.policy_namespace(SOURCE, company_settings=settings(allow_hidden=True, allow_office=True))
eq("1 · hidden: explicit true", ns["hidden_caller_id_allowed"](DB), True)
eq("1 · office: explicit true", ns["office_or_group_caller_id_allowed"](DB), True)

ns = lift.policy_namespace(SOURCE, company_settings=settings(allow_hidden=False, allow_office=False))
eq("1 · hidden: explicit false", ns["hidden_caller_id_allowed"](DB), False)
eq("1 · office: explicit false", ns["office_or_group_caller_id_allowed"](DB), False)

ns = lift.policy_namespace(SOURCE, company_settings={DB: {"caller_id": {}}})
eq("1 · hidden: key absent -> fail-open True", ns["hidden_caller_id_allowed"](DB), True)
eq("1 · office: key absent -> fail-open True", ns["office_or_group_caller_id_allowed"](DB), True)

ns = lift.policy_namespace(SOURCE, company_settings={})  # no row at all
eq("1 · hidden: no company_calling_permissions row -> fail-open True",
   ns["hidden_caller_id_allowed"](DB), True)
eq("1 · office: no company_calling_permissions row -> fail-open True",
   ns["office_or_group_caller_id_allowed"](DB), True)


def _raise(*a, **k):
    raise RuntimeError("mongo hiccup")


ns = lift.policy_namespace(SOURCE)
ns["company_section"] = _raise
eq("1 · hidden: unreadable -> fail-open True (control: real exception, not a stub returning None)",
   ns["hidden_caller_id_allowed"](DB), True)
eq("1 · office: unreadable -> fail-open True", ns["office_or_group_caller_id_allowed"](DB), True)

# --------------------------------------------------------------------------
# 2. caller_id_policy_gate
# --------------------------------------------------------------------------

def gate(site_rule, caller_id, own_did, owned_dids=None, allow_hidden=True,
        allow_office=True, enforce=False, dest="14085551234"):
    logged = []
    ns = lift.policy_namespace(
        SOURCE,
        env={"CALLER_ID_POLICY_ENFORCE": "enforce"} if enforce else {},
        company_settings=settings(allow_hidden=allow_hidden, allow_office=allow_office),
        owned_dids=owned_dids or set(),
        logged=logged,
    )
    result = ns["caller_id_policy_gate"](
        site_rule, caller_id, own_did, COMPANY, DB, "1000", dest, "acme.mycountrymobile.com")
    return result, logged


BLANK = {"type": "BLANK", "name": ""}
MAIN = {"type": "MAIN", "name": ""}

# CONTROL: own DID presented, no rule at all -> untouched no matter the flags.
(rule, cid), logged = gate(None, "+15551230000", "+15551230000")
eq("2 · own DID, no site rule: untouched", (rule, cid), (None, "+15551230000"))
eq("2 · own DID, no site rule: nothing logged", logged, [])

# Office DID allowed -> no-op even though it is not the caller's own.
(rule, cid), logged = gate(None, "+15559990000", "+15551230000",
                           owned_dids={"+15559990000"}, allow_office=True)
eq("2 · office DID, allowed: number unchanged", cid, "+15559990000")
eq("2 · office DID, allowed: nothing logged", logged, [])

# Office DID refused, REPORT mode -> unchanged, but logs would-have-replaced.
(rule, cid), logged = gate(None, "+15559990000", "+15551230000",
                           owned_dids={"+15559990000"}, allow_office=False, enforce=False)
eq("2 · office DID, refused, report: number UNCHANGED", cid, "+15559990000")
ok("2 · office DID, refused, report: logs would-have-replaced",
   any("would have replaced" in m and "office/group" in m for _, m, _ in logged), logged)

# Office DID refused, ENFORCE -> swapped to own DID.
(rule, cid), logged = gate(None, "+15559990000", "+15551230000",
                           owned_dids={"+15559990000"}, allow_office=False, enforce=True)
eq("2 · office DID, refused, enforce: swapped to own DID", cid, "+15551230000")
ok("2 · office DID, refused, enforce: logs the refusal",
   any(lvl == "warn" and "office/group" in m for lvl, m, _ in logged), logged)

# CONTROL: a number NOT owned by the company at all is never "office" - left
# alone even with the flag off and enforcing, because it fails company_owns_did.
(rule, cid), logged = gate(None, "+19995550000", "+15551230000",
                           owned_dids={"+15559990000"}, allow_office=False, enforce=True)
eq("2 · control · a number the company does not own: untouched", cid, "+19995550000")
eq("2 · control · a number the company does not own: nothing logged", logged, [])

# No own DID at all -> the office check has nothing to substitute, skipped.
(rule, cid), logged = gate(None, "+15559990000", None,
                           owned_dids={"+15559990000"}, allow_office=False, enforce=True)
eq("2 · no own DID: office check skipped, number unchanged", cid, "+15559990000")
eq("2 · no own DID: nothing logged", logged, [])

# Hidden allowed -> BLANK rule survives untouched.
(rule, cid), logged = gate(BLANK, "+15551230000", "+15551230000", allow_hidden=True)
eq("2 · hidden, allowed: BLANK rule survives", rule, BLANK)
eq("2 · hidden, allowed: nothing logged", logged, [])

# Hidden refused, REPORT -> BLANK rule survives, but logs would-have-replaced.
(rule, cid), logged = gate(BLANK, "+15551230000", "+15551230000",
                           allow_hidden=False, enforce=False)
eq("2 · hidden, refused, report: BLANK rule UNCHANGED", rule, BLANK)
ok("2 · hidden, refused, report: logs would-have-replaced",
   any("would have replaced" in m and "hidden" in m for _, m, _ in logged), logged)

# Hidden refused, ENFORCE -> rule dropped (None), number itself untouched by
# this function (site_caller_id_actions([], ...) is what then leaves it as
# already resolved - proved separately in test_no_hangup_and_number_flow.py).
(rule, cid), logged = gate(BLANK, "+15551230000", "+15551230000",
                           allow_hidden=False, enforce=True)
eq("2 · hidden, refused, enforce: rule dropped", rule, None)
eq("2 · hidden, refused, enforce: caller_id untouched by this function", cid, "+15551230000")
ok("2 · hidden, refused, enforce: logs the refusal",
   any(lvl == "warn" and "hidden" in m for lvl, m, _ in logged), logged)

# CONTROL: MAIN and CUSTOM rules are never treated as "hidden".
(rule, cid), logged = gate(MAIN, "+15551230000", "+15551230000", allow_hidden=False, enforce=True)
eq("2 · control · MAIN rule is not hidden, survives even with allow_hidden=False", rule, MAIN)
eq("2 · control · MAIN rule: nothing logged", logged, [])

# Emergency destination: BOTH refusals would otherwise fire, and do not.
(rule, cid), logged = gate(BLANK, "+15559990000", "+15551230000",
                           owned_dids={"+15559990000"}, allow_hidden=False, allow_office=False,
                           enforce=True, dest="911")
eq("2 · emergency destination: BLANK rule untouched", rule, BLANK)
eq("2 · emergency destination: caller_id untouched", cid, "+15559990000")
eq("2 · emergency destination: nothing logged", logged, [])
# CONTROL: the same call, ONE digit different, is not exempt.
(rule, cid), logged = gate(BLANK, "+15559990000", "+15551230000",
                           owned_dids={"+15559990000"}, allow_hidden=False, allow_office=False,
                           enforce=True, dest="9111")
ok("2 · control · \"9111\" (not 911) is NOT exempt: BLANK rule dropped", rule is None)

print("\ncaller-id-policy tests: %d passed, %d failed" % (passed, len(failures)))
for line in failures:
    print("  FAIL  %s" % line)
sys.exit(1 if failures else 0)
