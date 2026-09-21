#!/usr/bin/env python3
# The switch's own copy of the caller-ID-name resolver, proved on its own.
#
# The spec's control is "a number with its own name overrides the company's".
# It is proved TWICE on purpose: once in the frontend module
# (tests/caller-id-name-test.cjs) and once here, because a TypeScript module
# agreeing with itself proves nothing about what a Python service does. The two
# have to give the same answer to the same inputs, and the shared cases below
# are byte-identical to the ones in the frontend suite.
#
# No database. run: python3 tests/test_resolver.py

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from c12_caller_id_name import (  # noqa: E402
    CALLER_ID_NAME_MAX,
    caller_id_name_actions,
    is_usable_caller_id_name,
    normalise_caller_id_name,
    resolve_caller_id_name,
)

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


# ---- THE CONTROL: a number's own name beats the company's -------------------

is_("a number override wins",
    resolve_caller_id_name("Sales Line", "Acme Ltd"), ("Sales Line", "number"))

is_("CONTROL: with no override the company default is used",
    resolve_caller_id_name(None, "Acme Ltd"), ("Acme Ltd", "company"))

is_("CONTROL: neither set leaves the call exactly as today",
    resolve_caller_id_name(None, None), (None, "none"))

is_("an empty override falls through to the company",
    resolve_caller_id_name("   ", "Acme Ltd"), ("Acme Ltd", "company"))

is_("a name that fails validation is treated as not set, not sent raw",
    resolve_caller_id_name('a<b>c&"', "Acme Ltd"), ("Acme Ltd", "company"))

is_("a company name too long falls back to nothing rather than being truncated",
    resolve_caller_id_name(None, "This name is far too long"), (None, "none"))

# ---- Validation, the same rules as the frontend module ----------------------

ok("a plain business name is fine", is_usable_caller_id_name("Acme Ltd"))
ok("punctuation a business really uses is fine", is_usable_caller_id_name("O'Neil (UK)"))
ok("CONTROL: an empty name is not usable", not is_usable_caller_id_name(""))
ok("more than the limit is refused", not is_usable_caller_id_name("Acme Corporation Limited"))
ok("exactly the limit is accepted", is_usable_caller_id_name("A" + "2345678901234"[:CALLER_ID_NAME_MAX - 1]))
ok("angle brackets are refused", not is_usable_caller_id_name("Acme <Ltd>"))
ok("an ampersand is refused, because the switch would strip it",
   not is_usable_caller_id_name("Acme & Sons"))
ok("a double quote is refused", not is_usable_caller_id_name('Acme "Ltd"'))
ok("digits only is refused", not is_usable_caller_id_name("442071234"))
ok("CONTROL: digits with a letter are fine", is_usable_caller_id_name("Acme 24"))

is_("leading and trailing space is trimmed", normalise_caller_id_name("  Acme  "), "Acme")
is_("runs of space collapse", normalise_caller_id_name("Acme   Ltd"), "Acme Ltd")
is_("None is not a name", normalise_caller_id_name(None), "")

# ---- What it adds to the dialplan, against the location rule beside it ------

is_("with no location rule, the company name is set",
    caller_id_name_actions(None, None, "Acme Ltd"),
    [{"application": "set", "data": "mcm_caller_id_name_source=company"},
     {"application": "set", "data": "effective_caller_id_name=Acme Ltd"}])

is_("the number's own name is what gets set",
    caller_id_name_actions(None, "Sales Line", "Acme Ltd"),
    [{"application": "set", "data": "mcm_caller_id_name_source=number"},
     {"application": "set", "data": "effective_caller_id_name=Sales Line"}])

is_("CONTROL: a location that already set a name keeps it",
    caller_id_name_actions({"type": "CUSTOM", "name": "Mumbai Desk"}, "Sales Line", "Acme Ltd"), [])

is_("CONTROL: a location withholding caller ID is never overridden",
    caller_id_name_actions({"type": "BLANK"}, "Sales Line", "Acme Ltd"), [])

is_("a location rule about the NUMBER still lets a name through",
    caller_id_name_actions({"type": "MAIN"}, None, "Acme Ltd"),
    [{"application": "set", "data": "mcm_caller_id_name_source=company"},
     {"application": "set", "data": "effective_caller_id_name=Acme Ltd"}])

is_("CONTROL: neither name set adds nothing at all",
    caller_id_name_actions(None, None, None), [])

is_("an unusable name adds nothing rather than sending rubbish",
    caller_id_name_actions(None, "<<<", None), [])

# ---- The lookups never raise, whatever the database does --------------------


def exploding_db():
    raise RuntimeError("the database is gone")


def quiet_log(*args, **kwargs):
    return None


from c12_caller_id_name import company_caller_id_name, number_caller_id_name  # noqa: E402

is_("a dead database leaves the company name unset, it does not raise",
    company_caller_id_name(exploding_db, quiet_log, "company-1"), None)
is_("a dead database leaves the number name unset, it does not raise",
    number_caller_id_name(exploding_db, quiet_log, "company-1", "+442071234567"), None)
is_("no company means no lookup at all",
    company_caller_id_name(exploding_db, quiet_log, None), None)
is_("a caller ID with no digits means no lookup at all",
    number_caller_id_name(exploding_db, quiet_log, "company-1", "anonymous"), None)


class _Cursor(object):
    def __init__(self, row, seen):
        self.row = row
        self.seen = seen

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def execute(self, sql, params):
        self.seen.append((sql, params))

    def fetchone(self):
        return self.row


class _Conn(object):
    def __init__(self, row, seen):
        self.row = row
        self.seen = seen

    def cursor(self):
        return _Cursor(self.row, self.seen)


seen = []
is_("a real row comes back as the name",
    company_caller_id_name(lambda: _Conn({"caller_id_name": "Acme Ltd"}, seen), quiet_log, "c-real-1"),
    "Acme Ltd")

seen2 = []
is_("CONTROL: a company row with no name reads as not set",
    company_caller_id_name(lambda: _Conn({"caller_id_name": None}, seen2), quiet_log, "c-real-2"),
    None)

seen3 = []
number_caller_id_name(lambda: _Conn({"caller_id_name": "Sales"}, seen3), quiet_log, "c-real-3", "442071234567")
ok("the number lookup is scoped to the company",
   seen3 and "company_uuid = %s" in seen3[0][0] and seen3[0][1][0] == "c-real-3")
ok("the number lookup tries the number with and without a plus",
   seen3 and seen3[0][1][1] == "+442071234567" and seen3[0][1][2] == "442071234567")

print("c12-caller-id-name resolver: %d passed, %d failed" % (passed, failed))
sys.exit(1 if failed else 0)
