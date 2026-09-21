#!/usr/bin/env python3
"""C14 — the four switch changes, run as the switch runs them.

Every function under test is LIFTED OUT OF THE REAL ROUTER FILE with `ast` and
executed. Nothing here is a transcription of the dialplan; a transcription is a
second opinion, not a proof.

The file it is lifted from is THIS package's own copy of the live bytes, read
off 181 at 14:14 UTC on 21 September 2026, with C4, then C13, then this package
applied to it in a temporary directory — the deploy order README.md documents,
so what is tested is the stack as it would be installed.

EVERY TEST HAS A CONTROL. The controls are the point:

  1  resolver      the corrected truth table, and the BEFORE/AFTER diff counted:
                   5 of 113 fixture rows change and 108 do not. A change that
                   moved every row would be a rewrite, not a correction.
  2  PIN rule      an office exception wins; a company with no office row and no
                   stored rule reads exactly the minimum it reads today; a
                   lookup that throws falls back to today's answer.
  3  group mailbox the record now carries a `voicemail` key; with nothing stored
                   it is empty and every other key is byte-identical to today's.
  4  AI branch     it now sits BELOW C13's decision, and the control is that in
                   the unpatched stack it sat above it.
  5  identity      the `resolve_policy_node` in the full stack is byte-identical
                   to the one the cross-language parity driver runs.

NOTHING HERE TOUCHES 181. Run:
  python3 backend-patches/switch/c14-switch-policy-parity/test_switch_policy_parity.py
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "tools"))
import lift  # noqa: E402

REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
C10 = os.path.join(REPO, "backend-patches", "c10-voicemail-levels")
C4 = os.path.join(REPO, "backend-patches", "switch", "c4-office-hours-resolved")
C13 = os.path.join(REPO, "backend-patches", "switch", "c13-open-closed-routing")

passed, failures = 0, []


def ok(name, condition, detail=""):
    global passed
    if condition:
        passed += 1
    else:
        failures.append("%s%s" % (name, (" — " + detail) if detail else ""))


def eq(name, actual, expected):
    ok(name, actual == expected, "expected %r, got %r" % (expected, actual))


# --------------------------------------------------------------------------
# The stack, built once in a temporary directory
# --------------------------------------------------------------------------

def build_stack(root):
    """C4 -> C13 -> C14 against THIS package's copy of the live bytes, in the
    order README.md documents, and the md5 each step produces.

    C10's group-mailbox patcher is deliberately NOT in this chain: it pins the
    20 September md5 and has no --accept-md5, so on today's live bytes it exits
    3. That refusal is asserted below rather than worked around."""
    shutil.copy2(lift.LIVE_ROUTER, os.path.join(root, "dialplan_service.py"))
    target = os.path.join(root, "dialplan_service.py")
    steps = []

    def md5():
        import hashlib
        with open(target, "rb") as handle:
            return hashlib.md5(handle.read()).hexdigest()

    steps.append(("live", md5()))
    runs = [
        ("C4", [os.path.join(C4, "patch_office_hours_resolved.py"), target,
                "--apply", "--accept-md5", None]),
        ("C13", [os.path.join(C13, "patch_routing_options.py"), target,
                 "--apply", "--accept-md5", None]),
        ("C14", [os.path.join(HERE, "patch_switch_policy_parity.py"),
                 "--root", root, "--apply"]),
    ]
    for label, argv in runs:
        argv = [a if a is not None else md5() for a in argv]
        result = subprocess.run([sys.executable] + argv, capture_output=True, text=True)
        if result.returncode != 0:
            raise AssertionError("%s patcher failed (%d):\n%s\n%s"
                                 % (label, result.returncode, result.stdout, result.stderr))
        steps.append((label, md5()))
    return steps


SCRATCH = tempfile.mkdtemp(prefix="c14-stack-")
try:
    STEPS = build_stack(SCRATCH)
    with open(os.path.join(SCRATCH, "dialplan_service.py"), "r", encoding="utf-8") as handle:
        STACKED = handle.read()
finally:
    pass

LIVE = lift.live_source()
EDIT1 = lift.edit1_only(LIVE)

ok("0 · the stack builds and every patcher exits 0", len(STEPS) == 4,
   "steps: %s" % (STEPS,))
eq("0 · the live copy is the md5 read off 181 at 14:14 UTC on 21 Sep", STEPS[0][1],
   "22be917025c0fb7b5d84f815a3f76630")

# THE FINDING, asserted rather than described: C10's switch patcher cannot be
# applied to today's live bytes at all, and the reason is its md5 pin and
# nothing else. If this ever passes the other way, C10 has been re-pinned and
# this package's own pin must be re-cut with it.
C10_PATCHER = os.path.join(C10, "patchers", "patch_fs_xml_api_group_mailbox.py")
_c10_probe = tempfile.mkdtemp(prefix="c14-c10-probe-")
try:
    shutil.copy2(lift.LIVE_ROUTER, os.path.join(_c10_probe, "dialplan_service.py"))
    _c10 = subprocess.run([sys.executable, C10_PATCHER, "--root", _c10_probe],
                          capture_output=True, text=True)
    eq("0 · C10's group-mailbox patcher REFUSES today's live bytes (exit 3)",
       _c10.returncode, 3)
finally:
    shutil.rmtree(_c10_probe, ignore_errors=True)

# THE CONTROL for that refusal: every one of C10's anchors still occurs exactly
# once in today's bytes. So it is the pin that blocks it, not a collision with
# the three foreign edits — which is the difference between "re-pin one line"
# and "re-cut the whole patch".
import importlib.util as _ilu  # noqa: E402

_c10_spec = _ilu.spec_from_file_location("c10_patcher", C10_PATCHER)
_c10_mod = _ilu.module_from_spec(_c10_spec)
_c10_spec.loader.exec_module(_c10_mod)
eq("0 · control · and every C10 anchor still occurs exactly once in those bytes",
   [LIVE.count(old) for _name, old, _new in _c10_mod.EDITS],
   [1 for _ in _c10_mod.EDITS])


# --------------------------------------------------------------------------
# 1 · the resolver
# --------------------------------------------------------------------------

BEFORE = lift.resolver_namespace(LIVE)["resolve_policy_node"]
AFTER = lift.resolver_namespace(STACKED)["resolve_policy_node"]

with open(os.path.join(HERE, "fixtures", "resolver-cases.json"), encoding="utf-8") as handle:
    CASES = json.load(handle)

for case in CASES["namedCases"]:
    value, source, locked_by = AFTER(case.get("company"), case.get("office"), case.get("user"))
    expect = case["expect"]
    eq("1 · %s · source" % case["name"], source, expect["source"])
    eq("1 · %s · locked by" % case["name"], locked_by, expect["lockedBy"])

ALL_ROWS = CASES["namedCases"] + CASES["gridCases"]
changed = [c for c in ALL_ROWS
           if BEFORE(c.get("company"), c.get("office"), c.get("user"))
           != AFTER(c.get("company"), c.get("office"), c.get("user"))]

# THE REGRESSION CONTROL. 108 of 113 rows answer exactly as the running switch
# answers them today; the 5 that move are all the same shape — a lock that
# applied no value of its own, sitting over a value applied above it.
eq("1 · control · rows the correction leaves alone", len(ALL_ROWS) - len(changed), 108)
eq("1 · control · rows the correction moves", len(changed), 5)
ok("1 · control · every moved row is a lock that applied nothing",
   all(BEFORE(c.get("company"), c.get("office"), c.get("user"))[2] is not None
       and AFTER(c.get("company"), c.get("office"), c.get("user"))[1] == "user"
       for c in changed),
   "moved rows: %s" % [c["name"] for c in changed])

# The named case that is the whole reason this edit exists.
correction = next(c for c in CASES["namedCases"]
                  if c["expect"]["lockedBy"] == "office"
                  and c["expect"]["source"] == "user"
                  and c["company"] is not None)
eq("1 · control · the unpatched resolver gets the correction case WRONG",
   BEFORE(correction["company"], correction["office"], correction["user"])[1], "company")
eq("1 · the patched one gets it right",
   AFTER(correction["company"], correction["office"], correction["user"])[1], "user")

# 5 · the shortcut the parity driver takes is not a shortcut past anything.
eq("5 · the stacked resolver is byte-identical to the parity driver's",
   lift.function_source(STACKED, "resolve_policy_node"),
   lift.function_source(EDIT1, "resolve_policy_node"))


# --------------------------------------------------------------------------
# 2 · the PIN rule, resolved office -> company
# --------------------------------------------------------------------------

def pin_space(office_section=None, company_voicemail_pin=None, company_minimum=6,
              raise_on_office=False):
    logged = []

    def stub_log(level, message, **fields):
        logged.append((level, message, fields))

    def stub_site_policy_section(company_uuid, site_uuid, section):
        if raise_on_office:
            raise RuntimeError("the database is down")
        return office_section if section == "voicemail_pin" else None

    def stub_company_section(db_name, section):
        return company_voicemail_pin if section == "voicemail_pin" else None

    space = {
        "math": __import__("math"),
        "log": stub_log,
        "site_policy_section": stub_site_policy_section,
        "company_section": stub_company_section,
        "company_voicemail_pin_min_length": lambda uuid: company_minimum,
    }
    lift.lift(STACKED, [
        "_as_object", "PIN_LENGTH_FLOOR", "PIN_LENGTH_CEILING", "PIN_POLICY_KEYS",
        "DEFAULT_PIN_RULE", "_c14_clamped_int", "_c14_pin_rule_from",
        "effective_voicemail_pin_rule", "_c14_pin_repeated", "_c14_pin_sequence",
        "voicemail_pin_weak",
    ], space)
    space["_logged"] = logged
    return space


# C10 acceptance test 1: company 6, office 4, a person in that office held to 4.
space = pin_space(office_section={"pin_policy": {"min_length": 4}}, company_minimum=6)
rule, source = space["effective_voicemail_pin_rule"]("co", "tenant_db", "site-1")
eq("2 · an office may except itself DOWNWARDS · minimum", rule["min_length"], 4)
eq("2 · an office may except itself downwards · source", source, "office")

# THE CONTROL: the same company, a person whose office has no row.
space = pin_space(office_section=None, company_minimum=6)
rule, source = space["effective_voicemail_pin_rule"]("co", "tenant_db", "site-2")
eq("2 · control · no office row reads the company minimum", rule["min_length"], 6)
eq("2 · control · and says so", source, "company")

# THE BYTE-IDENTICAL CONTROL: no office row and no stored company rule is
# exactly today's answer, whatever today's answer happens to be.
for minimum in (4, 5, 6, 8, 10):
    space = pin_space(office_section=None, company_voicemail_pin=None, company_minimum=minimum)
    rule, source = space["effective_voicemail_pin_rule"]("co", "tenant_db", None)
    eq("2 · control · unchanged for a company minimum of %d" % minimum,
       rule["min_length"], minimum)

# An office node that is not a rule at all is not a rule.
space = pin_space(office_section={"voicemail_to_text": True}, company_minimum=6)
rule, source = space["effective_voicemail_pin_rule"]("co", "tenant_db", "site-1")
eq("2 · an office section with no pin_policy is not an exception", source, "company")

# An office rule that names no minimum falls to the floor, exactly as
# readPinPolicy does on the server. Mirrored deliberately, not improved on.
space = pin_space(office_section={"pin_policy": {"no_repeats": True}}, company_minimum=8)
rule, source = space["effective_voicemail_pin_rule"]("co", "tenant_db", "site-1")
eq("2 · an office rule with no min_length falls to the floor", rule["min_length"], 4)
eq("2 · and carries its own no_repeats", rule["no_repeats"], True)

# Out of range is clamped, not refused.
space = pin_space(office_section={"pin_policy": {"min_length": 99}})
eq("2 · a minimum above the ceiling is clamped",
   space["effective_voicemail_pin_rule"]("co", "db", "s")[0]["min_length"], 10)
space = pin_space(office_section={"pin_policy": {"min_length": 1}})
eq("2 · a minimum below the floor is clamped",
   space["effective_voicemail_pin_rule"]("co", "db", "s")[0]["min_length"], 4)

# FAIL OPEN. A lookup that throws reads as today's answer and logs once.
space = pin_space(raise_on_office=True, company_minimum=7)
rule, source = space["effective_voicemail_pin_rule"]("co", "tenant_db", "site-1")
eq("2 · a failed lookup falls back to today's minimum", rule["min_length"], 7)
eq("2 · and to today's source", source, "company")
eq("2 · and says so exactly once", len(space["_logged"]), 1)
ok("2 · and never raises into the call path", True)

# The company's own stored C10 rule, where no office has one.
space = pin_space(office_section=None,
                  company_voicemail_pin={"pin_policy": {"min_length": 6, "no_sequences": True}},
                  company_minimum=4)
rule, source = space["effective_voicemail_pin_rule"]("co", "tenant_db", "site-1")
eq("2 · a stored company rule beats the legacy minimum", rule["min_length"], 6)
eq("2 · and carries no_sequences", rule["no_sequences"], True)

# The strength judgement itself.
weak = pin_space()["voicemail_pin_weak"]
eq("2 · 1234 is short of 6", weak("1234", {"min_length": 6}), True)
eq("2 · control · 123456 is not", weak("123456", {"min_length": 6}), False)
eq("2 · 1111 repeats when the rule forbids it",
   weak("1111", {"min_length": 4, "no_repeats": True}), True)
eq("2 · control · and does not when it does not",
   weak("1111", {"min_length": 4, "no_repeats": False}), False)
eq("2 · 1234 is a sequence when the rule forbids it",
   weak("1234", {"min_length": 4, "no_sequences": True}), True)
eq("2 · 4321 is a sequence too",
   weak("4321", {"min_length": 4, "no_sequences": True}), True)
eq("2 · control · 1357 is not a sequence",
   weak("1357", {"min_length": 4, "no_sequences": True}), False)
eq("2 · control · today's rule judges length and nothing else",
   weak("1111", {}, 4), False)


# --------------------------------------------------------------------------
# 3 · a department's own mailbox block reaches group_mailbox
# --------------------------------------------------------------------------

class _Cursor:
    def __init__(self, row):
        self._row = row

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def execute(self, *_args, **_kwargs):
        return None

    def fetchone(self):
        return self._row


class _Conn:
    def __init__(self, row):
        self._row = row

    def cursor(self):
        return _Cursor(self._row)


def department_space(source, row):
    space = {
        "json": json, "time": __import__("time"),
        "log": lambda *a, **k: None,
        "get_db": lambda: _Conn(row),
        "CALLING_RULES_CACHE_SECONDS": 0,
        "_department_cache": {}, "_department_cache_time": {},
    }
    lift.lift(source, ["_as_object", "department_record"], space)
    return space["department_record"]


PLAIN_ROW = {
    "name": "Support",
    "extension": "8200",
    "members": [{"value": "101"}, {"value": "102"}],
    "forward_call_actions": {
        "ring_strategy": "ring_all",
        "call_handling": {"timeout": 25, "failover": {"type": "VOICEMAIL", "value": "101"}},
    },
}

before_record = department_space(LIVE, json.loads(json.dumps(PLAIN_ROW)))("db", "g1")
after_record = department_space(STACKED, json.loads(json.dumps(PLAIN_ROW)))("db", "g1")

# THE BYTE-IDENTICAL CONTROL. Nothing stored means the record is today's record
# plus one empty key, and every other key is unchanged.
eq("3 · control · no mailbox stored means an empty block", after_record.get("voicemail"), {})
eq("3 · control · every other key is byte-identical to today's",
   {k: v for k, v in after_record.items() if k != "voicemail"}, before_record)
ok("3 · control · today's record had no voicemail key at all",
   "voicemail" not in before_record)

WITH_MAILBOX = json.loads(json.dumps(PLAIN_ROW))
WITH_MAILBOX["forward_call_actions"]["voicemail"] = {
    "enabled": True, "extension": "8299",
    "greeting": {"enabled": True, "value": "support-team.wav"},
}
with_record = department_space(STACKED, WITH_MAILBOX)("db", "g2")
eq("3 · a stored mailbox reaches the record", with_record["voicemail"]["extension"], "8299")

UNDER_HANDLING = json.loads(json.dumps(PLAIN_ROW))
UNDER_HANDLING["forward_call_actions"]["call_handling"]["voicemail"] = {
    "enabled": True, "extension": "8298"}
handling_record = department_space(STACKED, UNDER_HANDLING)("db", "g3")
eq("3 · the second candidate home is read too",
   handling_record["voicemail"]["extension"], "8298")

# And the decision C10 makes with it, run for real.
sys.path.insert(0, os.path.join(C10, "src"))
import group_mailbox  # noqa: E402

eq("3 · C10 refuses today's record, which is why the mailbox never fired",
   group_mailbox.resolve_group_mailbox(before_record)["use"], False)
eq("3 · and accepts one that carries a mailbox",
   group_mailbox.resolve_group_mailbox(with_record)["use"], True)
eq("3 · the greeting is the GROUP's own",
   group_mailbox.resolve_group_mailbox(with_record)["greeting"], "support-team.wav")
eq("3 · filed under the GROUP's own extension",
   group_mailbox.resolve_group_mailbox(with_record)["extension"], "8299")


# --------------------------------------------------------------------------
# 4 · the AI branch is below the hours decision
# --------------------------------------------------------------------------

def index_of(text, needle):
    return text.find(needle)


AI_BRANCH_LINE = '    if route_type == "AI":\n        livekit_sip_host'
C13_DECISION = "MCM_C13_ROUTING_OPTIONS: open and closed are two configurations"

with open(os.path.join(SCRATCH, "dialplan_service.py"), encoding="utf-8") as handle:
    stacked_text = handle.read()

# Rebuild the same stack WITHOUT C14, for the control.
CONTROL = tempfile.mkdtemp(prefix="c14-control-")
try:
    shutil.copy2(lift.LIVE_ROUTER, os.path.join(CONTROL, "dialplan_service.py"))
    import hashlib

    def _md5(path):
        with open(path, "rb") as handle:
            return hashlib.md5(handle.read()).hexdigest()

    ctl = os.path.join(CONTROL, "dialplan_service.py")
    subprocess.run([sys.executable, os.path.join(C4, "patch_office_hours_resolved.py"),
                    ctl, "--apply", "--accept-md5", _md5(ctl)],
                   capture_output=True, text=True, check=True)
    subprocess.run([sys.executable, os.path.join(C13, "patch_routing_options.py"),
                    ctl, "--apply", "--accept-md5", _md5(ctl)],
                   capture_output=True, text=True, check=True)
    with open(ctl, encoding="utf-8") as handle:
        control_text = handle.read()
finally:
    shutil.rmtree(CONTROL, ignore_errors=True)

ok("4 · CONTROL · without C14 the AI branch sits ABOVE the hours decision",
   index_of(control_text, AI_BRANCH_LINE) < index_of(control_text, C13_DECISION),
   "AI at %d, decision at %d" % (index_of(control_text, AI_BRANCH_LINE),
                                 index_of(control_text, C13_DECISION)))
ok("4 · with C14 it sits BELOW it",
   index_of(stacked_text, AI_BRANCH_LINE) > index_of(stacked_text, C13_DECISION),
   "AI at %d, decision at %d" % (index_of(stacked_text, AI_BRANCH_LINE),
                                 index_of(stacked_text, C13_DECISION)))
eq("4 · and there is still exactly one inbound AI branch",
   stacked_text.count(AI_BRANCH_LINE), 1)
AI_BRANCH_END = 'return build_internal_xml("public", "captain-ai-%s" % did_user, actions)'


def ai_branch_text(text):
    """The branch itself, from its `if` to its `return`. What follows it is
    exactly what this edit changes, so the comparison stops at the return."""
    start = text.index(AI_BRANCH_LINE)
    return text[start:text.index(AI_BRANCH_END, start) + len(AI_BRANCH_END)]


eq("4 · control · the AI branch itself is byte-identical either side of the move",
   ai_branch_text(stacked_text), ai_branch_text(control_text))
# The transfer path refuses AI and must keep refusing it: this patch has no
# business anywhere near build_transfer_dialplan.
eq("4 · control · the transfer path's AI refusal is untouched",
   stacked_text.count('"ai"'), control_text.count('"ai"'))

shutil.rmtree(SCRATCH, ignore_errors=True)


# --------------------------------------------------------------------------

print("\nC14 switch policy parity: %d passed, %d failed" % (passed, len(failures)))
for line in failures:
    print("  FAIL  %s" % line)
sys.exit(1 if failures else 0)
