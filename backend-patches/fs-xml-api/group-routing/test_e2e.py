"""End-to-end: a DID routed to a Group, through build_inbound_dialplan."""
import importlib.util, json, sys, types
fake = types.ModuleType("pymysql"); fake.connect = lambda *a, **k: None
cur = types.ModuleType("pymysql.cursors"); cur.DictCursor = object
fake.cursors = cur; fake.err = types.SimpleNamespace(OperationalError=Exception)
sys.modules["pymysql"] = fake; sys.modules["pymysql.cursors"] = cur

spec = importlib.util.spec_from_file_location("dp", sys.argv[1])
dp = importlib.util.module_from_spec(spec); sys.modules["dp"] = dp
spec.loader.exec_module(dp)

GROUP = {
    "name": "Test Group", "extension": "8392",
    "members": json.dumps([{"value": "5806"}, {"value": "6031"}, {"value": "7242"}]),
    "forward_call_actions": json.dumps({
        "call_handling": {"timeout": 15, "failover": {"type": "VOICEMAIL", "value": "1000"}},
        "ring_strategy": "ring_all"}),
}
class C:
    def __enter__(self): return self
    def __exit__(self,*a): return False
    def execute(self,*a,**k): pass
    def fetchone(self): return GROUP
    def fetchall(self): return []
class Conn:
    def cursor(self): return C()
dp.get_db = lambda: Conn()
# keep the test to the branch under test: neutralise the unrelated lookups
dp.limit_actions = lambda *a, **k: []
dp.company_recording_policy = lambda *a, **k: "off"
dp.should_record = lambda *a, **k: False
dp.company_on_demand_enabled = lambda *a, **k: False
dp.person_greeting_actions = lambda *a, **k: []
dp.company_licence_count = lambda *a, **k: None
dp.company_ring_seconds = lambda *a, **k: 30

did_row = {
    "company_uuid": "co-1", "db_name": "mcm_1787400463485",
    "forward_call_actions": json.dumps({"call_handling": {"business_hours": {
        "type": "DEPARTMENT", "value": "a46dfce2-48fc-48bc-bee8-98691539dbc5", "name": "Test Group"}}}),
}
params = {"Caller-Destination-Number": "+16059713935"}
xml = dp.build_inbound_dialplan(params, did_row, "acme.mycountrymobile.com")

fails = 0
def check(label, cond):
    global fails
    if not cond: fails += 1
    print(f"{'PASS' if cond else 'FAIL'}  {label}")

print("--- the generated dialplan ---")
check("it is NOT the not-found template (which is what caused the busy tone)",
      xml.strip() != dp.NOT_FOUND_TPL.strip())
check("every member is rung, each on browser AND desk phone",
      all(f"user/{e}_web@acme.mycountrymobile.com,user/{e}@acme.mycountrymobile.com" in xml
          for e in ("5806", "6031", "7242")))
check("ring_all -> members separated by ',' not '|'", "|" not in xml)
check("the group's own 15s timeout is used, not the 30s company default",
      "call_timeout=15" in xml and "call_timeout=30" not in xml)
check("no answer falls through to the group's voicemail (ext 1000)",
      "vm_target_extension=1000" in xml and "save-voicemail.lua" in xml)
check("tagged for reporting", "X-ForwardType=DEPARTMENT" in xml and "X-ForwardName=Test Group" in xml)
check("members recorded on the channel", "group_members=5806,6031,7242" in xml)

print("\n--- a group with nobody in it still lands the caller somewhere ---")
GROUP["members"] = json.dumps([])
dp._department_cache.clear(); dp._department_cache_time.clear()
xml2 = dp.build_inbound_dialplan(params, did_row, "acme.mycountrymobile.com")
check("not the not-found template", xml2.strip() != dp.NOT_FOUND_TPL.strip())
check("goes to voicemail rather than a busy tone", "save-voicemail.lua" in xml2)
check("reason is on the channel for whoever debugs it", "call_blocked=group-empty" in xml2)

print("\n--- every other route type is untouched ---")
for t, val, marker in (("EXTENSION", "1000", "user/1000_web@"), ("HANGUP", "", "call_blocked=owner-set-hangup")):
    row = {"company_uuid": "co-1", "db_name": "d",
           "forward_call_actions": json.dumps({"call_handling": {"business_hours": {"type": t, "value": val}}})}
    out = dp.build_inbound_dialplan(params, row, "acme.mycountrymobile.com")
    check(f"{t} still builds as before", marker in out)

print(f"\n{'ALL PASSED' if fails == 0 else str(fails) + ' FAILED'}")
sys.exit(1 if fails else 0)
