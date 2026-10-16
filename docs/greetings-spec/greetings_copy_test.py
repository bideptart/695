"""Greeting paths of a COPY of 695's dialplan service, run against synthetic data.

No database, no Wasabi, no FreeSWITCH, no ESL: every outside call is replaced
before use. Nothing under /etc/freeswitch is written (the cache dir is moved to
scratch). Run:  python3 -I greetings_copy_test.py <copy-dir> <scratch-cache-dir>
"""
import datetime
import io
import os
import sys
import xml.etree.ElementTree as ET

COPY, CACHE = sys.argv[1], sys.argv[2]

# No network at all: any socket connect (DB, ESL, Mongo, Wasabi, HTTP) fails here.
import socket  # noqa: E402


def _refuse(self, *a, **k):
    raise OSError("network disabled in this test")


socket.socket.connect = _refuse
socket.socket.connect_ex = _refuse
socket.create_connection = lambda *a, **k: _refuse(None)
sys.path.insert(0, COPY)
os.environ["MYSQL_DSN"] = ""
os.environ["MONGODB_URI"] = ""
os.environ["LOG_LEVEL"] = "error"

import queue_media as qm  # noqa: E402
import dialplan_service as ds  # noqa: E402

assert os.path.abspath(ds.__file__).startswith(os.path.abspath(COPY)), "not the copy"

COMPANY = "11111111-2222-3333-4444-555555555555"   # synthetic
CO_FILE = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.mp3"  # synthetic company upload
PERSON_FILE = "ffffffff-0000-1111-2222-333333333333.mp3"
IVR_UUID = "99999999-8888-7777-6666-555555555555"
FAKE_ROOT = "/etc/freeswitch/sounds/mcm/greetings"
AVAILABLE = {CO_FILE, PERSON_FILE, "mcm-default-vm-default.mp3"}

results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + (("  -> " + detail) if detail and not cond else ""))


def no_db(*a, **k):
    raise RuntimeError("no database in this test")


def fake_fetch(company_uuid, file_name, log=None):
    return "%s/%s/%s" % (FAKE_ROOT, company_uuid, file_name) if file_name in AVAILABLE else None


# Cut every outside dependency.
ds.get_db = no_db
ds.fetch_greeting = fake_fetch
ds.person_on_call = lambda *a, **k: False
ds.esl_api = lambda *a, **k: None
ds._mcm_ic_lead_route = lambda *a, **k: None
qm._queues_collection = lambda *a, **k: None
ds.log = lambda *a, **k: None

GREETINGS = {}
PERSON = {}
ds.company_db_name = lambda c: "tenant_db_synthetic"
ds.company_section = lambda db, section: GREETINGS if section == "greetings" else {}
ds.person_record = lambda c, ext: PERSON
for cache in ("_company_greetings_cache", "_company_greetings_cache_time"):
    getattr(ds, cache).clear()


def apps(actions):
    return [(a["application"], a["data"]) for a in actions]


# 1. Company greetings on a call that rings a person.
GREETINGS.update({
    "welcome_greeting": {"enabled": True, "value": {"label": "Welcome", "value": CO_FILE}},
    "on_hold_music": {"enabled": True, "value": CO_FILE},
    "ring_tone": {"enabled": False, "value": CO_FILE},
})
out = apps(ds.call_audio_actions("tenant_db_synthetic", COMPANY, "<ext>"))
path = "%s/%s/%s" % (FAKE_ROOT, COMPANY, CO_FILE)
check("company welcome -> answer + playback", ("answer", "") in out and ("playback", path) in out, str(out))
check("company hold music -> set hold_music", ("set", "hold_music=" + path) in out, str(out))
check("ring tone switched off -> no ringback set", not any(d.startswith("ringback=") for _, d in out), str(out))
check("welcome comes after the sets", out[-1] == ("playback", path), str(out))

# 2. Number switches welcome off -> no answer before ringing.
out = apps(ds.call_audio_actions("tenant_db_synthetic", COMPANY, "<ext>",
                                 did_media={"welcome": {"enabled": False}}))
check("number welcome off -> no answer/playback", ("answer", "") not in out, str(out))

# 3. Missing file -> slot skipped, never a playback of nothing.
GREETINGS["welcome_greeting"] = {"enabled": True, "value": "missing-file.mp3"}
out = apps(ds.call_audio_actions("tenant_db_synthetic", COMPANY, "<ext>"))
check("missing welcome file -> skipped", not any(a == "playback" for a, _ in out), str(out))

# 4. Voicemail: person beats company unless locked; else stock prompt.
GREETINGS.clear()
PERSON.clear()
PERSON["greetings"] = {"voicemail": {"enabled": True, "value": PERSON_FILE}}
GREETINGS["voicemail"] = {"enabled": True, "value": CO_FILE}
out = apps(ds.person_greeting_actions(COMPANY, "<ext>"))
check("person voicemail greeting wins", out == [("playback", "%s/%s/%s" % (FAKE_ROOT, COMPANY, PERSON_FILE))], str(out))
GREETINGS["voicemail"]["locked"] = True
out = apps(ds.person_greeting_actions(COMPANY, "<ext>"))
check("company lock beats the person", out == [("playback", path)], str(out))
GREETINGS.clear()
PERSON["greetings"] = {}
out = apps(ds.person_greeting_actions(COMPANY, "<ext>"))
check("no greeting -> stock mcm-default-vm-default.mp3",
      out == [("playback", "%s/%s/mcm-default-vm-default.mp3" % (FAKE_ROOT, COMPANY))], str(out))

# 5. Queue media: slot -> channel variable, welcome as playback, delay interval.
queue = {"settings": {"media": {
    "welcome": {"enabled": True, "value": CO_FILE},
    "hold": {"enabled": True, "value": CO_FILE},
    "delay": {"enabled": True, "value": CO_FILE, "interval_seconds": 45},
    "waiting": {"enabled": True, "value": "../etc/passwd"},
}}}
sets = apps(qm.media_actions(queue, COMPANY, fake_fetch))
check("queue hold -> cc_hold_music", ("set", "cc_hold_music=" + path) in sets, str(sets))
check("queue delay -> cc_repeat_media", ("set", "cc_repeat_media=" + path) in sets, str(sets))
check("unsafe filename refused (no cc_waiting_media)", not any("cc_waiting_media" in d for _, d in sets), str(sets))
check("queue welcome -> playback", apps(qm.welcome_actions(queue, COMPANY, fake_fetch)) == [("playback", path)])

# 6. Whole inbound XML, through the copy's real build_inbound_dialplan.
DAYS = list(ds._HOURS_DAYS)
closed_week = {d: {"open": False} for d in DAYS}


def did_row(call_handling, condition=None):
    fca = {"call_handling": call_handling}
    if condition:
        fca["condition"] = condition
    return {"company_uuid": COMPANY, "db_name": "tenant_db_synthetic", "forward_call_actions": fca,
            "site_uuid": None, "user_uuid": None}


def render(row):
    params = {"Caller-Context": "public", "Caller-Destination-Number": "<number>",
              "Caller-Caller-ID-Number": "<caller>"}
    return ds.build_inbound_dialplan(params, row, "tenant.example.invalid")


def xml_apps(xml):
    root = ET.fromstring(xml)
    return [(a.get("application"), a.get("data")) for a in root.iter("action")]


# 6a. Number routed straight to a GREETING (announcement) during open hours.
xml = render(did_row({"business_hours": {"type": "GREETING", "value": CO_FILE}}))
acts = xml_apps(xml)
check("GREETING route -> answer, playback, hangup",
      ("playback", path) in acts and acts[-1] == ("hangup", "NORMAL_CLEARING"), str(acts))

# 6b. Number closed now (every day closed) with an after-hours MESSAGE.
hours = {"type": "weekly", "regional": {"timezone": {"value": "UTC"}}, "value": closed_week,
         "closed_hour_action": {"enabled": True, "type": "MESSAGE", "value": CO_FILE}}
xml = render(did_row({"business_hours": {"type": "EXTENSION", "value": "<ext>"}},
                     condition={"operational_hours": hours}))
acts = xml_apps(xml)
check("after hours -> closed-hours MESSAGE playback instead of ringing",
      ("playback", path) in acts and not any(a == "bridge" for a, _ in acts), str(acts))

# 6c. Holiday today beats a 24-hour week.
today = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
hol = {"type": "24_hours", "regional": {"timezone": {"value": "UTC"}},
       "holidays": [{"from": today, "to": today}],
       "closed_hour_action": {"enabled": True, "type": "MESSAGE", "value": CO_FILE}}
check("holiday today -> closed", ds.business_hours_state(hol) == ds.OPERATIONAL_HOURS_CLOSED)
xml = render(did_row({"business_hours": {"type": "EXTENSION", "value": "<ext>"}},
                     condition={"operational_hours": hol}))
acts = xml_apps(xml)
check("holiday -> closed-hours MESSAGE playback", ("playback", path) in acts, str(acts))

# 6d. IVR route: the dialplan only hands over to the ivr app (menu audio lives in ivr.conf).
ds.ivr_operational_hours = lambda db, uuid: {}
xml = render(did_row({"business_hours": {"type": "IVR", "value": IVR_UUID}}))
acts = xml_apps(xml)
check("IVR route -> answer + ivr <uuid>", ("ivr", IVR_UUID) in acts and ("answer", "") in acts, str(acts))

# 7. fetch_greeting itself, against a fake bucket, cache moved to scratch.
qm.GREETING_CACHE_DIR = CACHE


class FakeBody(io.BytesIO):
    pass


class FakeS3:
    def __init__(self, objects):
        self.objects, self.asked = objects, []

    def get_object(self, Bucket, Key):
        self.asked.append(Key)
        if Key not in self.objects:
            raise KeyError(Key)
        return {"Body": FakeBody(self.objects[Key])}


s3 = FakeS3({"default/recording/mcm-default-vm-default.mp3": b"ID3stock",
             "%s/greeting/%s" % (COMPANY, CO_FILE): b"ID3company",
             "%s/voicemail/only-in-voicemail-folder.mp3" % COMPANY: b"ID3vm"})
qm._WASABI.clear()
qm._WASABI.update({"client": s3, "bucket": "synthetic-bucket"})
p = qm.fetch_greeting(COMPANY, CO_FILE)
check("company file fetched from <company>/greeting/<file>",
      p == os.path.join(CACHE, COMPANY, CO_FILE) and open(p, "rb").read() == b"ID3company", str(p))
p = qm.fetch_greeting(COMPANY, "mcm-default-vm-default.mp3")
check("stock file falls back to default/recording/<file>",
      s3.asked[-2:] == ["%s/greeting/mcm-default-vm-default.mp3" % COMPANY,
                        "default/recording/mcm-default-vm-default.mp3"] and p is not None, str(s3.asked))
n = len(s3.asked)
qm.fetch_greeting(COMPANY, CO_FILE)
check("second fetch served from the disk cache (no bucket call)", len(s3.asked) == n)
check("file stored under <company>/voicemail/ is NOT found", qm.fetch_greeting(COMPANY, "only-in-voicemail-folder.mp3") is None)
check("no .part files left", not any(f.endswith(".part") for _, _, fs in os.walk(CACHE) for f in fs))

print("\n%d/%d passed" % (sum(ok for _, ok in results), len(results)))
sys.exit(0 if all(ok for _, ok in results) else 1)
