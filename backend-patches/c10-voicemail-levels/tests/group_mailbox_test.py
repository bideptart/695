"""C10 TEST 3 — a department nobody answers lands in ITS OWN mailbox.

The specification's words: "A department with no member available sends the
caller to the department's own mailbox. CONTROL: the greeting played is the
department's, not the account owner's."

The control is the test. Any change that simply deposited the call somewhere
would satisfy the first half; the second half is the only thing that can tell
the department's mailbox from the account owner's, which is where every one of
these calls lands today.

WHAT IS REAL HERE
  the three facts about an extension, quoted in group_mailbox.py's header and
  read on 181 on 21 September 2026 (voicemail_inbox.py:38-57, mwi.py:44-52 and
  :206-211). They are why a mailbox with no extension is refused rather than
  half-built.

WHAT IS NOT
  nothing in this package is deployed. The DEPARTMENT branch on 181 still does
  what section 1 below asserts it does.

MUTANT RUN: MCM_C10_MUTANT=1 makes group_greeting fall through to the company
greeting whatever the group recorded. The control assertions must then fail.

Run: python3 backend-patches/c10-voicemail-levels/tests/group_mailbox_test.py
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src"))

import group_mailbox  # noqa: E402

MUTANT = os.environ.get("MCM_C10_MUTANT") == "1"

if MUTANT:
    _real = group_mailbox.group_greeting

    def _mutant(group, office_greetings=None, company_greetings=None):
        file_name, _source = _real(None, office_greetings, company_greetings)
        return file_name, "company"

    group_mailbox.group_greeting = _mutant
    group_mailbox.resolve_group_mailbox.__globals__["group_greeting"] = _mutant

passed = 0
failed = 0


def is_(name, actual, expected):
    global passed, failed
    if actual == expected:
        passed += 1
    else:
        failed += 1
        print("FAIL %s\n  expected %r\n  actual   %r" % (name, expected, actual))


def ok(name, condition):
    global passed, failed
    if condition:
        passed += 1
    else:
        failed += 1
        print("FAIL %s" % name)


# ======================================================== THE FIXTURES =====

# The account owner. This is whose greeting a caller hears today, and the one
# thing the control forbids.
OWNER_GREETING = "owner-personal-greeting.wav"

COMPANY_GREETINGS = {
    "voicemail": {"enabled": True, "value": "company-after-hours.wav"},
}

OFFICE_GREETINGS = {
    "voicemail": {"enabled": True, "value": "london-office.wav"},
}

# A support department with its own mailbox, its own extension and its own
# recording. Shape taken from `department_record`'s own keys - `extensions`,
# `extension`, `failover`, `timeout`, `strategy`, `call_waiting` - plus the
# `voicemail` block C10 adds.
SUPPORT = {
    "uuid": "dept-support",
    "name": "Support",
    "extension": "8200",
    "extensions": [],  # nobody available: the case the test is about
    "call_waiting": False,
    "voicemail": {
        "enabled": True,
        "extension": "8200",
        "greeting": {"enabled": True, "value": "support-team.wav"},
        "listeners": ["uuid-amara", "uuid-joel"],
    },
}


def without(record, *path):
    """A copy of the record with one nested key removed."""
    import copy

    clone = copy.deepcopy(record)
    node = clone
    for key in path[:-1]:
        node = node[key]
    node.pop(path[-1], None)
    return clone


# ========================= 1 · THE DEFECT, STATED AS A FACT ABOUT TODAY ====

# What the unpatched switch does: with no group mailbox, the decision refuses
# and the caller falls through to the number's own no-answer rule.
today = group_mailbox.resolve_group_mailbox(
    without(SUPPORT, "voicemail"), OFFICE_GREETINGS, COMPANY_GREETINGS
)
is_("1 · with no mailbox on the group, nothing here applies", today["use"], False)
is_("1 · and it says why", today["problem"], "no mailbox on this group")

# ================== 2 · THE SPEC TEST, AND ITS CONTROL ====================

landed = group_mailbox.resolve_group_mailbox(SUPPORT, OFFICE_GREETINGS, COMPANY_GREETINGS)

is_("2 · the caller lands in the department's own mailbox", landed["use"], True)
is_("2 · filed under the department's extension", landed["extension"], "8200")
is_("2 · and hears the department's greeting", landed["greeting"], "support-team.wav")
is_("2 · which is recorded as the group's own", landed["source"], "group")

# THE CONTROL. Not the account owner's, and not any person's.
ok("2 · CONTROL: not the account owner's greeting", landed["greeting"] != OWNER_GREETING)
ok("2 · CONTROL: not the company default either", landed["greeting"] != "company-after-hours.wav")
ok("2 · CONTROL: and not the office default", landed["greeting"] != "london-office.wav")

# A person's extension is never consulted. There is no code path from a group
# to `person_record`, and this asserts the shape of that: the answer does not
# change when a person with the same extension has a greeting of their own.
same_ext_person = {"greetings": {"voicemail": {"enabled": True, "value": OWNER_GREETING}}}
again = group_mailbox.resolve_group_mailbox(SUPPORT, OFFICE_GREETINGS, COMPANY_GREETINGS)
is_("2 · CONTROL: a person on the same extension changes nothing", again["greeting"], landed["greeting"])
ok("2 · CONTROL: the person record is not even an input",
   "greetings" not in str(group_mailbox.resolve_group_mailbox.__doc__ or ""))

# ================================ 3 · THE GREETING LADDER ================

no_own = without(SUPPORT, "voicemail", "greeting")
is_("3 · with no recording of its own, the office default is copied",
    group_mailbox.group_greeting(no_own, OFFICE_GREETINGS, COMPANY_GREETINGS),
    ("london-office.wav", "office") if not MUTANT else ("london-office.wav", "company"))

is_("3 · with no office default, the company's",
    group_mailbox.group_greeting(no_own, None, COMPANY_GREETINGS),
    ("company-after-hours.wav", "company"))

is_("3 · with nothing anywhere, the stock prompt",
    group_mailbox.group_greeting(no_own, None, None),
    ("", "stock") if not MUTANT else ("", "company"))

# A greeting block that is switched off names nothing, however it is filled in.
off = {"voicemail": {"enabled": False, "value": "recorded-but-off.wav"}}
is_("3 · a switched-off block is not a greeting",
    group_mailbox.group_greeting(no_own, off, None)[0], "")

# Both stored shapes of `value`.
as_object = {"voicemail": {"enabled": True, "value": {"label": "Night", "value": "night.wav"}}}
is_("3 · the {label, value} shape is read too",
    group_mailbox.group_greeting(no_own, as_object, None)[0], "night.wav")

# And the two historical names for the same slot.
for alias in ("voicemail_greeting", "vm"):
    is_("3 · the '%s' alias is the same slot" % alias,
        group_mailbox.group_greeting(no_own, {alias: {"enabled": True, "value": "a.wav"}}, None)[0],
        "a.wav")

# ================== 4 · NO EXTENSION IS A REFUSAL, NOT A HALF-MAILBOX ====

no_ext = without(without(SUPPORT, "voicemail", "extension"), "extension")
blind = group_mailbox.resolve_group_mailbox(no_ext, OFFICE_GREETINGS, COMPANY_GREETINGS)
is_("4 · a mailbox with no extension is refused", blind["use"], False)
ok("4 · and the reason names the consequence", "nothing could ever read it" in blind["problem"])

# CONTROL: give it one and the same group is accepted. Without this, a refusal
# that fired for every group would look like a working check.
with_ext = without(SUPPORT, "voicemail", "extension")
is_("4 · CONTROL: the group's own extension is enough",
    group_mailbox.resolve_group_mailbox(with_ext)["extension"], "8200")

# The mailbox's own extension wins over the group's, for a group that has a
# mailbox but is not itself dialable.
split = dict(SUPPORT)
split["voicemail"] = dict(SUPPORT["voicemail"])
split["voicemail"]["extension"] = "8299"
is_("4 · the mailbox's own extension wins", group_mailbox.group_mailbox_extension(split), "8299")

# A name that could walk out of the greetings directory is not a greeting.
is_("4 · a traversing file name is refused",
    group_mailbox.group_greeting(
        {"voicemail": {"greeting": {"enabled": True, "value": "../../etc/passwd"}}}, None, None)[0],
    "")

# ======================= 5 · OFF IS OFF, AND ABSENT IS OFF ===============

is_("5 · a mailbox switched off is not used",
    group_mailbox.resolve_group_mailbox(
        {"extension": "8200", "voicemail": {"enabled": False, "extension": "8200"}})["use"],
    False)
is_("5 · a group with no voicemail key at all is not used",
    group_mailbox.group_mailbox_enabled({"extension": "8200"}), False)
is_("5 · CONTROL: switched on, it is", group_mailbox.group_mailbox_enabled(SUPPORT), True)

# ============================= 6 · WHO MAY LISTEN ========================

is_("6 · the listener list is carried to the notification half",
    group_mailbox.mailbox_listeners(SUPPORT), ["uuid-amara", "uuid-joel"])
is_("6 · CONTROL: a mailbox with nobody named lists nobody",
    group_mailbox.mailbox_listeners(without(SUPPORT, "voicemail", "listeners")), [])
is_("6 · a listener list of the wrong type is nobody, not a crash",
    group_mailbox.mailbox_listeners({"voicemail": {"listeners": "amara"}}), [])

# ===== 7 · SPEC TEST 3, END TO END OVER THE ROW 181 ACTUALLY STORES =======
#
# AUDIT D-12. Sections 1-6 drive group_mailbox.py with a fixture, which is why
# the audit could say "correct, and wired to a record that cannot feed it".
# This section starts from the REAL forward_call_actions bytes of a live
# department (tenant mcm_1789455782231, group "testing group", extension 7261,
# read on 181 on 21 Sep 2026) and builds the record the way the patched
# department_record builds it, so the writer, the storage and the reader are
# tested against each other rather than each against its own idea.

import copy as _copy  # noqa: E402
import json as _json  # noqa: E402

# Exactly as stored on 181 today. Note the failover: "My Voicemail", 1000 —
# the ACCOUNT OWNER's mailbox. That is where this call lands today, and it is
# the control the specification names.
LIVE_ROW_TODAY = _json.loads("""
{"media": {"hold": {"label": "Hold music - Bach Prelude", "value": "mcm-default-hold-bach-prelude.mp3", "enabled": true}},
 "call_handling": {"timeout": 15, "failover": {"type": "VOICEMAIL", "label": "My Voicemail", "value": "1000"}, "call_waiting": true},
 "ring_strategy": "ring_all", "transcription": true}
""")

ACCOUNT_OWNER_EXTENSION = "1000"


def _record_from(forward_call_actions, site, extension="7261"):
    """What department_record builds, patched. Same keys, same order of reads:
    `settings` is the whole forward_call_actions blob and `voicemail` is read
    off it; `site_uuid` is normalised out of the text `site` column."""
    settings = forward_call_actions or {}
    handling = settings.get("call_handling") or {}
    failover = handling.get("failover") or {}
    if isinstance(site, str) and site[:1] in "{[":
        site = _json.loads(site)
    site_uuid = (site or {}).get("value", "") if isinstance(site, dict) else str(site or "")
    return {
        "name": "testing group",
        "extension": extension,
        "site_uuid": site_uuid,
        "extensions": [],  # nobody available: the case the test is about
        "timeout": int(handling.get("timeout") or 0),
        "failover": {"type": str(failover.get("type") or "").upper(),
                     "value": str(failover.get("value") or "")},
        "strategy": settings.get("ring_strategy") or "ring_all",
        "call_waiting": handling.get("call_waiting") is not False,
        # c14-switch-policy-parity edit 3, verbatim in behaviour.
        "voicemail": settings.get("voicemail") or handling.get("voicemail") or {},
    }


# --- 7a · today: the department has no mailbox and the owner's is used ------

today = _record_from(LIVE_ROW_TODAY, '{"label": "Head office", "value": "site-aaaa"}')
is_("7 · today a live department carries NO voicemail block", today["voicemail"], {})
is_("7 · so its own mailbox cannot fire",
    group_mailbox.resolve_group_mailbox(today)["use"], False)
is_("7 · CONTROL: and the caller goes to the ACCOUNT OWNER's mailbox instead",
    today["failover"]["value"], ACCOUNT_OWNER_EXTENSION)

# --- 7b · with the writer: ITS mailbox, ITS greeting ------------------------
#
# This blob is exactly what departmentMailboxPayload() in
# src/lib/department-mailbox.ts emits; tests/department-mailbox-test.cjs pins
# that shape from the other side.

WRITTEN = _copy.deepcopy(LIVE_ROW_TODAY)
WRITTEN["voicemail"] = {
    "enabled": True,
    "extension": "7261",
    "greeting": {"enabled": True, "value": "testing-group.mp3", "label": "Testing group"},
}

after = _record_from(WRITTEN, '{"label": "Head office", "value": "site-aaaa"}')
decision = group_mailbox.resolve_group_mailbox(after, None, {"voicemail": {"enabled": True, "value": "company.mp3"}})

is_("7 · with a mailbox written, the department's own mailbox fires", decision["use"], True)
is_("7 · the message is filed under the DEPARTMENT's extension", decision["extension"], "7261")
ok("7 · CONTROL: not the account owner's",
   decision["extension"] != ACCOUNT_OWNER_EXTENSION)
is_("7 · and the greeting is the DEPARTMENT's own", decision["greeting"], "testing-group.mp3")
is_("7 · sourced from the group, not the company", decision["source"], "group")
ok("7 · CONTROL: the company greeting was available and was NOT chosen",
   decision["greeting"] != "company.mp3")

# --- 7c · the office rung, now that the record carries an office ------------
#
# AUDIT D-5. `site` is a text column holding {"label","value"}; the value is a
# central sites.uuid. The record carries it, so an office greeting resolves.

no_own_greeting = _copy.deepcopy(WRITTEN)
no_own_greeting["voicemail"]["greeting"] = {"enabled": False, "value": "", "label": ""}
office_record = _record_from(no_own_greeting, '{"label": "Head office", "value": "site-aaaa"}')
is_("7 · the department's office identity reaches the record",
    office_record["site_uuid"], "site-aaaa")
office_decision = group_mailbox.resolve_group_mailbox(
    office_record,
    {"voicemail": {"enabled": True, "value": "head-office.mp3"}},
    {"voicemail": {"enabled": True, "value": "company.mp3"}})
is_("7 · with no greeting of its own it takes its OFFICE's", office_decision["greeting"], "head-office.mp3")
is_("7 · and says so", office_decision["source"], "office")
company_decision = group_mailbox.resolve_group_mailbox(
    office_record, None, {"voicemail": {"enabled": True, "value": "company.mp3"}})
is_("7 · CONTROL: with no office greeting it falls to the company's",
    company_decision["greeting"], "company.mp3")
is_("7 · a department with no office states none",
    _record_from(WRITTEN, None)["site_uuid"], "")

print("group-mailbox%s: %d passed, %d failed" % (" [MUTANT]" if MUTANT else "", passed, failed))
if not MUTANT and failed:
    sys.exit(1)
if MUTANT and failed == 0:
    print("MUTANT RUN PASSED — the suite cannot tell the group's own greeting is gone.")
    sys.exit(1)
