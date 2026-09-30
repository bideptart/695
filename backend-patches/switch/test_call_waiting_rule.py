"""python3 backend-patches/switch/test_call_waiting_rule.py <patched dialplan_service.py>
The busy rule inside person_call_plan, run on the real function text from a
patched router copy with the database and the switch stubbed out."""
import json, re, sys, time

path = sys.argv[1]
src = open(path, encoding="utf-8").read()
start = src.index("PERSON_ROUTE_TYPES = (")
end = src.index("\n\n\n# The platform's stock voicemail prompt")
region = src[start:end]
assert "def busy_action_route" in region and "def person_call_plan" in region

calls = []
def _as_object(v):
    if isinstance(v, dict):
        return v
    if isinstance(v, str):
        try:
            return json.loads(v) if v.strip() else {}
        except Exception:
            return {}
    return {}
ns = dict(json=json, re=re, time=time, sys=sys, _as_object=_as_object,
          log=lambda lvl, msg, **kw: None,
          business_hours_state=lambda hours: "open", OPERATIONAL_HOURS_CLOSED="closed",
          person_ring_seconds=lambda f, e, c: (c, None),
          person_endpoints=lambda f, e, c: {"legs": [], "ring_seconds": c, "all_off": False, "source": "default"},
          person_on_call=lambda ext, domain, log=None: calls.append((ext, domain)) or (ext in ns["_busy"]),
          _busy=set(), PRESENCE_CACHE_SECONDS=5, _person_cache={}, _person_cache_time={},
          get_db=lambda: (_ for _ in ()).throw(RuntimeError("no db in test")))
exec(region, ns)
plan = ns["person_call_plan"]
fails = 0
def check(name, got, want):
    global fails
    ok = got == want
    print(("PASS" if ok else "FAIL"), name, "->", got)
    fails += (not ok)

def rec(busy=None, **extra):
    cf = {"status": "online"}
    if busy is not None:
        cf["busy_action"] = busy
    cf.update(extra)
    return {"settings": {}, "call_forwarding": cf, "greetings": {}}

ON_VM = {"enabled": True, "type": "VOICEMAIL", "value": "1000", "personal": True}
ON_EXT = {"enabled": True, "type": "EXTENSION", "value": "1002"}
ON_SELF = {"enabled": True, "type": "EXTENSION", "value": "1000"}
ON_QUEUE = {"enabled": True, "type": "QUEUE", "value": "66f0c0ffee0000000000abcd"}
OFF = {"enabled": False, "type": "VOICEMAIL", "value": "1000"}
D = "1785851118409.mycountrymobile.com"

ns["_busy"] = {"1000"}
p = plan(rec(ON_VM), "1000", 30, domain=D)
check("busy + rule on -> own voicemail", (p["reroute"], p["rule"]), ({"type": "VOICEMAIL", "value": "1000", "label": "", "name": ""}, "on another call (call waiting off)"))
p = plan(rec(ON_EXT), "1000", 30, domain=D)
check("busy + rule to colleague", (p["reroute"] or {}).get("value"), "1002")
p = plan(rec(ON_SELF), "1000", 30, domain=D)
check("busy + rule to self -> voicemail", (p["reroute"] or {}).get("type"), "VOICEMAIL")
p = plan(rec(ON_QUEUE), "1000", 30, domain=D)
check("busy + rule to queue", ((p["reroute"] or {}).get("type"), p["rule"]), ("QUEUE", "on another call (call waiting off)"))
p = plan(rec(OFF), "1000", 30, domain=D)
check("busy + rule off (call waiting) -> rings", p["reroute"], None)
p = plan(rec(), "1000", 30, domain=D)
check("busy + no rule -> rings", p["reroute"], None)
p = plan(rec(ON_VM), "1000", 30)
check("busy + rule on but no domain -> rings", p["reroute"], None)
p = plan(rec(ON_VM), "1000", 30, internal=True, domain=D)
check("busy + rule on, colleague calling -> voicemail too", (p["reroute"] or {}).get("type"), "VOICEMAIL")
ns["_busy"] = set()
p = plan(rec(ON_VM), "1000", 30, domain=D)
check("free + rule on -> rings", p["reroute"], None)
ns["_busy"] = {"1000"}
p = plan(rec(ON_VM, forward_calls={"enabled": True, "type": "PHONE", "value": "14155550100"}), "1000", 30, domain=D)
check("forward-all wins over busy rule", ((p["reroute"] or {}).get("type"), p["rule"]), ("PHONE", "forward all calls"))
p = plan(rec(ON_VM, status="dnd"), "1000", 30, domain=D)
check("dnd wins over busy rule", p["rule"], "do not disturb")
calls.clear()
p = plan(rec(OFF), "1000", 30, domain=D)
check("switch not asked when the rule is off", calls, [])
p = plan(rec("garbage"), "1000", 30, domain=D)
check("unreadable rule -> rings", p["reroute"], None)
p = plan({"settings": {}, "call_forwarding": "not json at all", "greetings": {}}, "1000", 30, domain=D)
check("unreadable record -> rings", p["reroute"], None)
print("ALL PASSED" if not fails else "%d FAILED" % fails); sys.exit(1 if fails else 0)
