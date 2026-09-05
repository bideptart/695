"""Offline check of the DEPARTMENT branch, against the real ring_groups row."""
import importlib.util, json, sys, types

# The switch has pymysql; this sandbox does not. The DB is stubbed in every test
# below anyway, so a placeholder module is enough to import the file under test.
fake = types.ModuleType("pymysql")
fake.cursors = types.SimpleNamespace(DictCursor=object)
fake.connect = lambda *a, **k: None
fake.err = types.SimpleNamespace(OperationalError=Exception)
cursors = types.ModuleType("pymysql.cursors")
cursors.DictCursor = object
fake.cursors = cursors
sys.modules["pymysql"] = fake
sys.modules["pymysql.cursors"] = cursors

spec = importlib.util.spec_from_file_location("dp", f"{sys.argv[1]}")
dp = importlib.util.module_from_spec(spec)
sys.modules["dp"] = dp
spec.loader.exec_module(dp)

fails = 0
def eq(label, got, want):
    global fails
    ok = got == want
    if not ok: fails += 1
    print(f"{'PASS' if ok else 'FAIL'}  {label}\n      got={got!r}\n      want={want!r}" if not ok else f"PASS  {label}")

# ---- the real row from mcm_1787400463485 (Test Group, ext 8392) ----
REAL_ROW = {
    "name": "Test Group",
    "extension": "8392",
    "members": json.dumps([
        {"role":"Custom Subadmin","email":"a@x","label":"Umar Ansari2","value":"5806","user_uuid":"u1"},
        {"role":"SUB-ADMIN","email":"b@x","label":"Test User2","value":"6031","user_uuid":"u2"},
        {"role":"SUB-ADMIN","email":"c@x","label":"Yash","value":"7242","user_uuid":"u3"},
    ]),
    "forward_call_actions": json.dumps({
        "media": {"hold": {"enabled": False}, "welcome": {"enabled": False}},
        "recording": {},
        "call_handling": {"timeout": 15, "failover": {"type": "VOICEMAIL", "label": "Select", "value": "1000"}},
        "ring_strategy": "ring_all",
        "transcription": True,
    }),
}

class FakeCur:
    def __init__(self, row): self.row = row
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def execute(self, *a, **k): pass
    def fetchone(self): return self.row
class FakeConn:
    def __init__(self, row): self.row = row
    def cursor(self): return FakeCur(self.row)

def with_row(row):
    dp._department_cache.clear(); dp._department_cache_time.clear()
    dp.get_db = lambda: FakeConn(row)

print("--- reading a real Group record ---")
with_row(REAL_ROW)
rec = dp.department_record("mcm_1787400463485", "a46dfce2-48fc-48bc-bee8-98691539dbc5")
eq("members are EXTENSIONS, in order", rec["extensions"], ["5806", "6031", "7242"])
eq("timeout from call_handling", rec["timeout"], 15)
eq("failover parsed", rec["failover"], {"type": "VOICEMAIL", "value": "1000"})
eq("strategy", rec["strategy"], "ring_all")
eq("name", rec["name"], "Test Group")

print("\n--- the bridge string ---")
eq("ring_all rings every member at once, each on both devices",
   dp.department_bridge_target(["5806","6031"], "acme.mycountrymobile.com", "ring_all"),
   "user/5806_web@acme.mycountrymobile.com,user/5806@acme.mycountrymobile.com,"
   "user/6031_web@acme.mycountrymobile.com,user/6031@acme.mycountrymobile.com")
eq("longest_idle falls back to ringing one after another",
   dp.department_bridge_target(["5806","6031"], "d", "longest_idle"),
   "user/5806_web@d,user/5806@d|user/6031_web@d,user/6031@d")
eq("no members -> no target", dp.department_bridge_target([], "d", "ring_all"), "")

print("\n--- members that must not be rung ---")
with_row({**REAL_ROW, "members": json.dumps([
    {"value": "5806"}, {"value": "6031", "is_deleted": True}, {"value": ""}, {"value": "5806"}, "junk",
])})
eq("removed, blank, duplicate and malformed entries are dropped",
   dp.department_record("db", "g")["extensions"], ["5806"])

print("\n--- a group nobody is in ---")
with_row({**REAL_ROW, "members": json.dumps([])})
eq("empty group yields no extensions", dp.department_record("db", "g")["extensions"], [])
with_row(None)
eq("missing group row -> None", dp.department_record("db", "g"), None)

print("\n--- unusable failover is dropped rather than emitted dead ---")
with_row({**REAL_ROW, "forward_call_actions": json.dumps(
    {"call_handling": {"timeout": 0, "failover": {"type": "IVR", "value": "x"}}})})
eq("IVR failover is not something person_after_ring_actions can build",
   dp.department_record("db", "g")["failover"], None)
with_row({**REAL_ROW, "forward_call_actions": json.dumps(
    {"call_handling": {"failover": {"type": "HANGUP", "value": ""}}})})
eq("HANGUP needs no value", dp.department_record("db", "g")["failover"],
   {"type": "HANGUP", "value": ""})

print("\n--- a broken database must not take the call down ---")
def boom(): raise RuntimeError("db down")
dp._department_cache.clear(); dp._department_cache_time.clear()
dp.get_db = boom
eq("lookup failure returns None instead of raising", dp.department_record("db", "g"), None)

print(f"\n{'ALL PASSED' if fails == 0 else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)
