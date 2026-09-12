"""Company greetings, the voicemail length and the recording notice, on a
PATCHED copy of dialplan_service.py with every database read stubbed.

    python3 test_dialplan_company_greetings.py /path/to/patched/dialplan_service.py
"""
import importlib.util
import sys
import types
import unittest

for name in ("pymysql", "channel_limit", "queue_media", "person_endpoints", "toll_fraud", "mwi", "nats_client"):
    if name not in sys.modules:
        sys.modules[name] = types.ModuleType(name)
sys.modules["pymysql"].cursors = types.ModuleType("pymysql.cursors")
sys.modules["pymysql"].cursors.DictCursor = object
sys.modules["pymysql.cursors"] = sys.modules["pymysql"].cursors
sys.modules["channel_limit"].limit_actions = lambda *a, **k: []
qm = sys.modules["queue_media"]
qm.queue_audio_actions = lambda *a, **k: ([], [])
qm.queue_closed_route = lambda *a, **k: None
qm.fetch_greeting = lambda c, n, log=None: None
import re as _re
_ALLOWED = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.")
def _safe_name(value):
    text = str(value or "").strip()
    if not text or len(text) > 128 or any(ch not in _ALLOWED for ch in text) or text.startswith(".") or ".." in text or "." not in text:
        return None
    return text
qm.safe_name = _safe_name
pe = sys.modules["person_endpoints"]
pe.person_endpoints = lambda *a, **k: None
pe.render_bridge = lambda *a, **k: None
pe.describe = lambda *a, **k: ""
tf = sys.modules["toll_fraud"]
tf.high_risk_refusal = lambda *a, **k: None
tf.international_limit_actions = lambda *a, **k: []
class _AnyModule(types.ModuleType):
    """A stub module that answers every `from x import name` with a no-op."""
    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        return lambda *a, **k: None
sys.modules["mwi"] = _AnyModule("mwi")

PATH = sys.argv.pop(1) if len(sys.argv) > 1 else "dialplan_service.py"
src = open(PATH, encoding="utf-8").read()
# The module starts an HTTP server and threads at import; keep only the definitions.
cut = src.find("\nif __name__")
code = src[:cut] if cut > 0 else src
dps = types.ModuleType("dps")
dps.__file__ = PATH
import os
os.environ.setdefault("DB_HOST", "x")
try:
    exec(compile(code, PATH, "exec"), dps.__dict__)
except Exception as e:  # imports of names the stubs lack are tolerated one by one
    missing = _re.search(r"cannot import name '(\w+)' from '(\w+)'", str(e))
    if not missing:
        raise
    setattr(sys.modules[missing.group(2)], missing.group(1), lambda *a, **k: None)
    exec(compile(code, PATH, "exec"), dps.__dict__)

dps.log = lambda *a, **k: None
FETCHED = {}
dps.fetch_greeting = lambda company, name, log=None: FETCHED.get(name)

COMPANY = "co-1"
DB = "mcm_1"
SECTIONS = {}
PEOPLE = {}
dps.company_db_name = lambda uuid: DB if uuid == COMPANY else None
dps.company_section = lambda db, section: SECTIONS.get((db, section))
dps.person_record = lambda company, ext: PEOPLE.get(ext)
dps._company_greetings_cache.clear()


def reset():
    SECTIONS.clear(); PEOPLE.clear(); FETCHED.clear()
    dps._company_greetings_cache.clear(); dps._company_greetings_cache_time.clear()


def apps(actions):
    return [(a["application"], a["data"]) for a in actions]


class GreetingResolution(unittest.TestCase):
    def setUp(self):
        reset()

    def test_person_choice_wins_over_company(self):
        SECTIONS[(DB, "greetings")] = {"welcome_greeting": {"enabled": True, "value": "company.mp3"}}
        PEOPLE["1000"] = {"greetings": {"welcome_greeting": {"enabled": True, "value": {"label": "Mine", "value": "mine.mp3"}}}}
        self.assertEqual(dps.greeting_file_for(DB, COMPANY, "1000", "welcome_greeting"), ("mine.mp3", "person"))

    def test_company_applies_where_person_has_none(self):
        SECTIONS[(DB, "greetings")] = {"ring_tone": {"enabled": True, "value": "ring.mp3", "apply": True}}
        PEOPLE["1000"] = {"greetings": {"ring_tone": {"enabled": False, "value": "off.mp3"}}}
        self.assertEqual(dps.greeting_file_for(DB, COMPANY, "1000", "ring_tone"), ("ring.mp3", "company"))

    def test_locked_company_row_beats_the_person(self):
        SECTIONS[(DB, "greetings")] = {"on_hold_music": {"enabled": True, "value": "bach.mp3", "locked": True}}
        PEOPLE["1000"] = {"greetings": {"on_hold_music": {"enabled": True, "value": "mine.mp3"}}}
        self.assertEqual(dps.greeting_file_for(DB, COMPANY, "1000", "on_hold_music"), ("bach.mp3", "company"))

    def test_nothing_set_is_none(self):
        self.assertEqual(dps.greeting_file_for(DB, COMPANY, "1000", "welcome_greeting"), (None, None))
        SECTIONS[(DB, "greetings")] = {"welcome_greeting": {"enabled": True, "value": ""}}
        self.assertEqual(dps.greeting_file_for(DB, COMPANY, "1000", "welcome_greeting"), (None, None))

    def test_unsafe_file_names_are_refused(self):
        SECTIONS[(DB, "greetings")] = {"welcome_greeting": {"enabled": True, "value": "../../etc/passwd"}}
        self.assertEqual(dps.greeting_file_for(DB, COMPANY, None, "welcome_greeting"), (None, None))

    def test_legacy_voicemail_keys_still_read(self):
        PEOPLE["1000"] = {"greetings": {"vm": {"enabled": True, "value": "old.mp3"}}}
        self.assertEqual(dps.greeting_file_for(DB, COMPANY, "1000", "voicemail"), ("old.mp3", "person"))

    def test_group_call_reads_company_only(self):
        SECTIONS[(DB, "greetings")] = {"welcome_greeting": {"enabled": True, "value": "company.mp3"}}
        self.assertEqual(dps.greeting_file_for(DB, COMPANY, None, "welcome_greeting"), ("company.mp3", "company"))


class CallAudio(unittest.TestCase):
    def setUp(self):
        reset()

    def test_all_three_slots_become_sets_then_the_welcome(self):
        SECTIONS[(DB, "greetings")] = {
            "welcome_greeting": {"enabled": True, "value": "w.mp3"},
            "ring_tone": {"enabled": True, "value": "r.mp3"},
            "on_hold_music": {"enabled": True, "value": "h.mp3"},
        }
        FETCHED.update({"w.mp3": "/g/w.mp3", "r.mp3": "/g/r.mp3", "h.mp3": "/g/h.mp3"})
        self.assertEqual(apps(dps.call_audio_actions(DB, COMPANY, "1000")), [
            ("set", "ringback=/g/r.mp3"), ("set", "transfer_ringback=/g/r.mp3"), ("set", "instant_ringback=true"),
            ("set", "hold_music=/g/h.mp3"),
            ("answer", ""), ("playback", "/g/w.mp3"),
        ])

    def test_a_recording_that_cannot_be_fetched_is_skipped_alone(self):
        SECTIONS[(DB, "greetings")] = {"welcome_greeting": {"enabled": True, "value": "w.mp3"}, "ring_tone": {"enabled": True, "value": "r.mp3"}}
        FETCHED["r.mp3"] = "/g/r.mp3"
        self.assertEqual(apps(dps.call_audio_actions(DB, COMPANY, "1000")),
                         [("set", "ringback=/g/r.mp3"), ("set", "transfer_ringback=/g/r.mp3"), ("set", "instant_ringback=true")])

    def test_nothing_set_adds_nothing(self):
        self.assertEqual(dps.call_audio_actions(DB, COMPANY, "1000"), [])
        self.assertEqual(dps.call_audio_actions(None, COMPANY, "1000"), [])


class VoicemailGreeting(unittest.TestCase):
    def setUp(self):
        reset()
        dps.stock_voicemail_greeting_actions = lambda c, e: [{"application": "playback", "data": "STOCK"}]

    def test_company_voicemail_greeting_when_person_has_none(self):
        SECTIONS[(DB, "greetings")] = {"voicemail": {"enabled": True, "value": "co-vm.mp3"}}
        FETCHED["co-vm.mp3"] = "/g/co-vm.mp3"
        self.assertEqual(apps(dps.person_greeting_actions(COMPANY, "1000")), [("playback", "/g/co-vm.mp3")])

    def test_person_greeting_still_wins(self):
        SECTIONS[(DB, "greetings")] = {"voicemail": {"enabled": True, "value": "co-vm.mp3"}}
        PEOPLE["1000"] = {"greetings": {"voicemail": {"enabled": True, "value": "me.mp3"}}}
        FETCHED.update({"co-vm.mp3": "/g/co", "me.mp3": "/g/me"})
        self.assertEqual(apps(dps.person_greeting_actions(COMPANY, "1000")), [("playback", "/g/me")])

    def test_stock_when_neither(self):
        self.assertEqual(apps(dps.person_greeting_actions(COMPANY, "1000")), [("playback", "STOCK")])


class VoicemailLength(unittest.TestCase):
    def setUp(self):
        reset()

    def test_minutes_become_seconds(self):
        SECTIONS[(DB, "company_policies")] = {"voicemail": {"max_message_minutes": 3}}
        self.assertEqual(apps(dps.voicemail_limit_actions(COMPANY)), [("set", "vm_max_seconds=180")])

    def test_clamped_and_string_tolerant(self):
        SECTIONS[(DB, "company_policies")] = {"voicemail": {"max_message_minutes": "99"}}
        self.assertEqual(apps(dps.voicemail_limit_actions(COMPANY)), [("set", "vm_max_seconds=900")])
        SECTIONS[(DB, "company_policies")] = {"voicemail": {"max_message_minutes": 0}}
        self.assertEqual(apps(dps.voicemail_limit_actions(COMPANY)), [("set", "vm_max_seconds=60")])

    def test_unset_leaves_the_script_default(self):
        self.assertEqual(dps.voicemail_limit_actions(COMPANY), [])
        SECTIONS[(DB, "company_policies")] = {"voicemail": {}}
        self.assertEqual(dps.voicemail_limit_actions(COMPANY), [])
        self.assertEqual(dps.voicemail_limit_actions("unknown-co"), [])


class RecordingNotice(unittest.TestCase):
    def setUp(self):
        reset()

    def notice_played(self):
        return any(a["application"] == "playback" and "recording-announcement" in a["data"] for a in dps.recording_actions(COMPANY))

    def test_played_by_default_and_when_unreadable(self):
        self.assertTrue(self.notice_played())
        self.assertTrue(any("recording-announcement" in a["data"] for a in dps.recording_actions("unknown-co")))

    def test_switched_off_by_the_policy(self):
        SECTIONS[(DB, "company_policies")] = {"call_recording": {"announcement_to_caller": False}}
        self.assertFalse(self.notice_played())
        # the recorder itself still starts
        self.assertTrue(any(a["data"].endswith("start_record.lua") for a in dps.recording_actions(COMPANY)))

    def test_true_or_missing_keeps_it(self):
        SECTIONS[(DB, "company_policies")] = {"call_recording": {"announcement_to_caller": True}}
        self.assertTrue(self.notice_played())
        SECTIONS[(DB, "company_policies")] = {"call_recording": {}}
        self.assertTrue(self.notice_played())


class Wiring(unittest.TestCase):
    def test_routes_carry_the_new_actions(self):
        self.assertIn("] + call_audio_actions(db_name, company_uuid, target_ext) + (recording_actions(company_uuid)", src)
        self.assertIn("] + call_audio_actions(db_name, company_uuid, None) + (recording_actions(company_uuid)", src)
        # three since 9 Sep 18:35 (policies agent): after-ring, number-to-mailbox, and
        # the inbound queue route (a queue giving up runs save-voicemail.lua on the same channel)
        self.assertEqual(src.count("voicemail_limit_actions(company_uuid) + ["), 3)
        # since 9 Sep 18:35 (policies agent) the notice helper also plays the company's own file
        self.assertIn("company_recording_notice_actions(company_uuid, direction, notice)", src)


if __name__ == "__main__":
    unittest.main(verbosity=1)
