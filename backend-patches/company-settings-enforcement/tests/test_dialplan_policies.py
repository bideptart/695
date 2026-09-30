"""Company > Policies on a PATCHED copy of dialplan_service.py (after
patch_company_greetings.py AND patch_voicemail_length_and_notice.py), every
database read stubbed: the voicemail length reaches all three ways into
voicemail, the recording notice honours the switch, and the company's own
wording plays when it has one.

    python3 test_dialplan_policies.py /path/to/patched/dialplan_service.py
"""
import importlib.util
import os
import re as _re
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
FETCHED = {}
qm.fetch_greeting = lambda c, n, log=None: FETCHED.get((c, n))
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
    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        return lambda *a, **k: None
sys.modules["mwi"] = _AnyModule("mwi")

PATH = sys.argv.pop(1) if len(sys.argv) > 1 else "dialplan_service.py"
src = open(PATH, encoding="utf-8").read()
cut = src.find("\nif __name__")
code = src[:cut] if cut > 0 else src
dps = types.ModuleType("dps")
dps.__file__ = PATH
os.environ.setdefault("DB_HOST", "x")
for _ in range(20):
    try:
        exec(compile(code, PATH, "exec"), dps.__dict__)
        break
    except Exception as e:
        missing = _re.search(r"cannot import name '(\w+)' from '(\w+)'", str(e))
        if not missing:
            raise
        setattr(sys.modules[missing.group(2)], missing.group(1), lambda *a, **k: None)

SECTIONS = {}
dps.company_db_name = lambda uuid: "mcm_test" if uuid else None
dps.company_section = lambda db, section: SECTIONS.get(section)
dps.log = lambda *a, **k: None
dps.person_greeting_actions = lambda c, e: [{"application": "playback", "data": "greeting"}]

STOCK = "/etc/freeswitch/sounds/mcm/recording-announcement.wav"


def actions_of(kind, xml_or_list):
    return [a for a in xml_or_list if a.get("application") == kind]


class VoicemailLength(unittest.TestCase):
    def setUp(self):
        SECTIONS.clear()

    def test_unset_means_the_script_default(self):
        self.assertEqual(dps.voicemail_limit_actions("co"), [])

    def test_minutes_become_seconds_on_the_channel(self):
        SECTIONS["company_policies"] = {"voicemail": {"max_message_minutes": 7}}
        self.assertEqual(dps.voicemail_limit_actions("co"), [{"application": "set", "data": "vm_max_seconds=420"}])

    def test_clamped_to_one_to_fifteen_minutes(self):
        SECTIONS["company_policies"] = {"voicemail": {"max_message_minutes": 99}}
        self.assertEqual(dps.company_voicemail_max_seconds("co"), 900)
        SECTIONS["company_policies"] = {"voicemail": {"max_message_minutes": "0"}}
        self.assertEqual(dps.company_voicemail_max_seconds("co"), 60)

    def test_junk_keeps_the_default(self):
        SECTIONS["company_policies"] = {"voicemail": {"max_message_minutes": "seven"}}
        self.assertIsNone(dps.company_voicemail_max_seconds("co"))

    def test_after_ring_voicemail_carries_the_limit(self):
        SECTIONS["company_policies"] = {"voicemail": {"max_message_minutes": 5}}
        acts = dps.person_after_ring_actions({"type": "VOICEMAIL", "value": "1000"}, "1000", "d.example", "co")
        sets = [a["data"] for a in actions_of("set", acts)]
        self.assertIn("vm_max_seconds=300", sets)
        self.assertLess(sets.index("vm_max_seconds=300"), len(sets))
        self.assertEqual(acts[-1]["data"].split("/")[-1], "save-voicemail.lua")
        self.assertLess([a["data"] for a in acts].index("vm_max_seconds=300"), len(acts) - 1)

    def test_queue_route_source_carries_the_limit_before_the_queue_script(self):
        # The queue exit to voicemail runs inside callcenter-queue.lua on the same
        # channel, so the set has to come before that script in the inbound queue route.
        idx = src.find('voicemail_limit_actions(company_uuid) + [\n            {"application": "lua", "data": FS_SCRIPTS + "callcenter-queue.lua"}')
        self.assertGreater(idx, 0)


class RecordingNotice(unittest.TestCase):
    def setUp(self):
        SECTIONS.clear()
        FETCHED.clear()

    def test_default_is_the_stock_notice_inbound_and_outbound(self):
        inbound = dps.recording_actions("co", "inbound")
        self.assertEqual([a["data"] for a in actions_of("playback", inbound)], [STOCK])
        outbound = dps.recording_actions("co", "outbound")
        self.assertEqual([a["data"] for a in actions_of("export", outbound)], ["execute_on_answer=playback " + STOCK])

    def test_switched_off_plays_nothing_but_still_records(self):
        SECTIONS["company_policies"] = {"call_recording": {"announcement_to_caller": False}}
        acts = dps.recording_actions("co", "inbound")
        self.assertEqual(actions_of("playback", acts), [])
        self.assertEqual(actions_of("pre_answer", acts), [])
        self.assertTrue(any(a["data"].endswith("start_record.lua") for a in actions_of("lua", acts)))

    def test_company_wording_plays_when_fetched(self):
        SECTIONS["company_policies"] = {"call_recording": {"announcement_to_caller": True, "announcement_file": "notice-abc.mp3"}}
        FETCHED[("co", "notice-abc.mp3")] = "/var/cache/notice-abc.mp3"
        inbound = dps.recording_actions("co", "inbound")
        self.assertEqual([a["data"] for a in actions_of("playback", inbound)], ["/var/cache/notice-abc.mp3"])
        outbound = dps.recording_actions("co", "outbound")
        self.assertEqual([a["data"] for a in actions_of("export", outbound)], ["execute_on_answer=playback /var/cache/notice-abc.mp3"])

    def test_unfetchable_company_wording_falls_back_to_stock(self):
        SECTIONS["company_policies"] = {"call_recording": {"announcement_file": "notice-abc.mp3"}}
        acts = dps.recording_actions("co", "inbound")
        self.assertEqual([a["data"] for a in actions_of("playback", acts)], [STOCK])

    def test_unsafe_file_name_is_ignored(self):
        SECTIONS["company_policies"] = {"call_recording": {"announcement_file": "../../etc/passwd"}}
        FETCHED[("co", "../../etc/passwd")] = "/should/never/play"
        acts = dps.recording_actions("co", "inbound")
        self.assertEqual([a["data"] for a in actions_of("playback", acts)], [STOCK])

    def test_lookup_failure_keeps_the_notice(self):
        def boom(db, section):
            raise RuntimeError("db down")
        dps.company_section = boom
        try:
            acts = dps.recording_actions("co", "inbound")
        finally:
            dps.company_section = lambda db, section: SECTIONS.get(section)
        self.assertEqual([a["data"] for a in actions_of("playback", acts)], [STOCK])


if __name__ == "__main__":
    unittest.main(verbosity=1)
