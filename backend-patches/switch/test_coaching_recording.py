"""python3 backend-patches/switch/test_coaching_recording.py <patched dialplan_service.py>
coaching_recording_mode on the real function text with the database stubbed."""
import json, sys, time
src = open(sys.argv[1], encoding="utf-8").read()
start = src.index("_coaching_cache = {}")
end = src.index("def should_record(mode, direction):")
region = src[start:end]
rows_holder = {"rows": [], "raise": None}
class Cur:
    def __enter__(self): return self
    def __exit__(self, *a): pass
    def execute(self, q, *a):
        if rows_holder["raise"]: raise rows_holder["raise"]
        assert "coaching_teams" in q and "record_calls <> 'off'" in q
    def fetchall(self): return rows_holder["rows"]
class Conn:
    def cursor(self): return Cur()
logs = []
ns = dict(json=json, time=time, CALLING_RULES_CACHE_SECONDS=60, get_db=lambda: Conn(),
          log=lambda lvl, msg, **kw: logs.append((lvl, msg)))
exec(region, ns)
f = ns["coaching_recording_mode"]
fails = 0
def check(name, got, want):
    global fails
    ok = got == want; print(("PASS" if ok else "FAIL"), name, "->", got); fails += (not ok)
def reset(rows, raise_=None):
    rows_holder["rows"] = rows; rows_holder["raise"] = raise_; ns["_coaching_cache"].clear(); ns["_coaching_cache_time"].clear()
T = lambda rule, exts: {"record_calls": rule, "trainees": json.dumps([{"user_uuid": "u" + e, "extension": e, "name": "P" + e} for e in exts])}
reset([]);                                   check("no teams -> off", f("mcm_x", "1000"), "off")
reset([T("all", ["1000"])]);                 check("trainee, all", f("mcm_x", "1000"), "all")
reset([T("inbound", ["1000"])]);             check("trainee, inbound", f("mcm_x", "1000"), "inbound")
reset([T("outbound", ["1000"])]);            check("trainee, outbound", f("mcm_x", "1000"), "outbound")
reset([T("inbound", ["1000"]), T("outbound", ["1000"])]); check("two teams both directions -> all", f("mcm_x", "1000"), "all")
reset([T("all", ["1001"])]);                 check("not a trainee -> off", f("mcm_x", "1000"), "off")
reset([{"record_calls": "all", "trainees": [{"extension": "1000"}]}]); check("trainees already a list", f("mcm_x", "1000"), "all")
reset([{"record_calls": "all", "trainees": "not json"}]); check("garbage trainees -> off", f("mcm_x", "1000"), "off")
reset([], RuntimeError("Table 'mcm_x.coaching_teams' doesn't exist")); check("missing table -> off", f("mcm_x", "1000"), "off")
check("missing table logged at debug", logs and logs[-1][0] == "debug", True)
reset([T("all", ["1000"])]); f("mcm_x", "1000"); rows_holder["rows"] = []; check("cached for 60 s", f("mcm_x", "1000"), "all")
check("empty extension -> off", f("mcm_x", ""), "off")
check("empty db -> off", f("", "1000"), "off")
print("ALL PASSED" if not fails else "%d FAILED" % fails); sys.exit(1 if fails else 0)
