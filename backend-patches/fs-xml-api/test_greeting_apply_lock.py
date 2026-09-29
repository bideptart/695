"""Which recording plays for a greeting slot, proved without a database or a
phone call.

`greeting_file_for` is tested directly: `company_greetings` and
`person_record` are the only two things it reads from storage, and both are
replaced with a fake that returns exactly the block the test hands it, so the
real decision logic runs unchanged.

Usage: python3 test_greeting_apply_lock.py <path to patched dialplan_service.py>
The service's sibling modules (channel_limit, queue_media, person_endpoints,
toll_fraud, consent_notice, voicemail_inbox, call_waiting, mwi) must be
importable - run from a directory that has real copies of them, or set
PYTHONPATH. apply-greeting-apply-lock.sh fetches them from the box first.
"""

import importlib.util
import os
import sys
import types
import unittest

if "pymysql" not in sys.modules:
    stub = types.ModuleType("pymysql")
    stub.cursors = types.ModuleType("pymysql.cursors")
    stub.cursors.DictCursor = object
    sys.modules["pymysql"] = stub
    sys.modules["pymysql.cursors"] = stub.cursors

TARGET = sys.argv[1] if len(sys.argv) > 1 else "dialplan_service.patched.py"
sys.path.insert(0, os.path.dirname(os.path.abspath(TARGET)))
spec = importlib.util.spec_from_file_location("dps", TARGET)
dps = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dps)

DB = "mcm_acme"
COMPANY = "co-1111"
EXT = "1001"
COMPANY_FILE = "company-welcome.mp3"
PERSON_FILE = "anns-welcome.mp3"


def block(value=None, apply=None, locked=None, override=None, enabled=True):
    node = {"enabled": enabled}
    if value is not None:
        node["value"] = value
    if apply is not None:
        node["apply"] = apply
    if locked is not None:
        node["locked"] = locked
    if override is not None:
        node["override"] = override
    return node


def use(company_block=None, person_block=None, extension=EXT):
    """Point greeting_file_for at a fake company row and a fake person row,
    for slot "welcome" (GREETING_SLOT_KEYS falls back to the slot name
    itself, so any slot not aliased works the same way)."""
    dps.company_greetings = lambda db_name: {"welcome": company_block} if company_block else {}
    dps.person_record = lambda company_uuid, ext: (
        {"greetings": {"welcome": person_block}} if person_block else {"greetings": {}}
    )
    return dps.greeting_file_for(DB, COMPANY, extension, "welcome")


class A_NoRuleAtAll(unittest.TestCase):
    """The control: behaviour with no flags at all must be exactly what it
    is today, whatever else changes."""

    def test_person_s_own_wins_when_they_have_one(self):
        self.assertEqual(
            use(company_block=block(COMPANY_FILE), person_block=block(PERSON_FILE)),
            (PERSON_FILE, "person"),
        )

    def test_company_s_plays_when_the_person_has_none(self):
        self.assertEqual(use(company_block=block(COMPANY_FILE)), (COMPANY_FILE, "company"))

    def test_neither_set_plays_nothing(self):
        self.assertEqual(use(), (None, None))


class B_LockedAloneForcesNothing(unittest.TestCase):
    """THE FIX. `locked` without `apply` must not overrule the person - it
    only means their own control is hidden, not that their value is
    replaced. This is the case the unpatched file gets wrong."""

    def test_locked_true_apply_unset_the_person_still_wins(self):
        self.assertEqual(
            use(company_block=block(COMPANY_FILE, locked=True), person_block=block(PERSON_FILE)),
            (PERSON_FILE, "person"),
        )

    def test_locked_true_apply_false_the_person_still_wins(self):
        self.assertEqual(
            use(
                company_block=block(COMPANY_FILE, apply=False, locked=True),
                person_block=block(PERSON_FILE),
            ),
            (PERSON_FILE, "person"),
        )

    def test_legacy_override_false_the_person_still_wins(self):
        # companyRuleFlags.js: override:false -> apply:false, locked:true.
        self.assertEqual(
            use(company_block=block(COMPANY_FILE, override=False), person_block=block(PERSON_FILE)),
            (PERSON_FILE, "person"),
        )

    def test_locked_true_and_the_person_has_none_the_company_still_plays(self):
        # Nothing forced does not mean nothing plays - the ordinary fallback
        # still applies where the person never chose.
        self.assertEqual(use(company_block=block(COMPANY_FILE, locked=True)), (COMPANY_FILE, "company"))


class C_ApplyAndLockedForcesTheCompanyFile(unittest.TestCase):
    """The one combination that DOES override a person's own choice."""

    def test_apply_and_locked_overrules_the_person(self):
        self.assertEqual(
            use(
                company_block=block(COMPANY_FILE, apply=True, locked=True),
                person_block=block(PERSON_FILE),
            ),
            (COMPANY_FILE, "company"),
        )

    def test_legacy_override_true_does_not_overrule_the_person(self):
        # companyRuleFlags.js: override:true -> apply:true, locked:false -
        # "starts with the company's and may change it", not forced.
        self.assertEqual(
            use(company_block=block(COMPANY_FILE, override=True), person_block=block(PERSON_FILE)),
            (PERSON_FILE, "person"),
        )

    def test_apply_true_locked_false_does_not_overrule_the_person(self):
        self.assertEqual(
            use(
                company_block=block(COMPANY_FILE, apply=True, locked=False),
                person_block=block(PERSON_FILE),
            ),
            (PERSON_FILE, "person"),
        )

    def test_apply_and_locked_with_no_person_choice_plays_the_company_file(self):
        self.assertEqual(
            use(company_block=block(COMPANY_FILE, apply=True, locked=True)),
            (COMPANY_FILE, "company"),
        )


class D_NoExtension(unittest.TestCase):
    """on_hold_music is looked up with extension=None (dialplan_service.py:6285)
    - there is no person leg to ask, so the company's file must play without
    even trying, whatever the flags say."""

    def test_no_extension_plays_the_company_file_directly(self):
        self.assertEqual(
            use(company_block=block(COMPANY_FILE), person_block=block(PERSON_FILE), extension=None),
            (COMPANY_FILE, "company"),
        )

    def test_no_extension_with_apply_and_locked_is_unaffected(self):
        self.assertEqual(
            use(
                company_block=block(COMPANY_FILE, apply=True, locked=True),
                person_block=block(PERSON_FILE),
                extension=None,
            ),
            (COMPANY_FILE, "company"),
        )


class E_ADisabledOrEmptyChoiceIsNotAnAnswer(unittest.TestCase):
    def test_a_switched_off_person_block_is_not_used(self):
        self.assertEqual(
            use(company_block=block(COMPANY_FILE), person_block=block(PERSON_FILE, enabled=False)),
            (COMPANY_FILE, "company"),
        )

    def test_a_switched_off_company_block_with_apply_and_locked_plays_nothing(self):
        self.assertEqual(
            use(company_block=block(COMPANY_FILE, apply=True, locked=True, enabled=False)),
            (None, None),
        )


if __name__ == "__main__":
    unittest.main(argv=sys.argv[:1], verbosity=2)
