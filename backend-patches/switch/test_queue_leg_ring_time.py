#!/usr/bin/env python3
"""Both halves of the queue leg ring time change (audit 2.13), on copies.

  1. The router helper (patch_queue_member_ring.py FUNC) is exec'd with the
     real person_ring_seconds / _person_dict / _as_object / campaign_queue_timing
     lifted out of a dialplan_service.py copy, over a stubbed Mongo + MySQL.
  2. The script helper (patch_lua_agent_leg_timeout.py NEW) is run under
     lua with a stubbed session, and every combination of the three figures is
     checked, including the "nothing set -> 45" control.

Run:
    python3 test_queue_leg_ring_time.py [/path/to/dialplan_service.py copy]
"""
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROUTER = sys.argv[1] if len(sys.argv) > 1 else "/opt/fs-xml-api-1.2.5/dialplan_service.py"
fails = 0


def check(name, got, expect):
    global fails
    ok = got == expect
    print(("PASS" if ok else "FAIL"), name, "->", got if ok else "%r, expected %r" % (got, expect))
    if not ok:
        fails += 1


def load(path):
    spec = importlib.util.spec_from_file_location(os.path.basename(path)[:-3], path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def lift(src, name):
    """The text of one top-level def from the router copy."""
    m = re.search(r"^def %s\(.*?(?=^def |^[A-Z_]+ = |\Z)" % re.escape(name), src, re.S | re.M)
    if not m:
        raise SystemExit("could not lift %s from %s" % (name, ROUTER))
    return m.group(0)


# --- 1. router half ---------------------------------------------------------
router_src = open(ROUTER).read()
p = load(os.path.join(HERE, "patch_queue_member_ring.py"))
ns = {"re": re, "time": time, "json": json}
logs = []
state = {"doc": None, "rows": []}


class Cur:
    def __enter__(self):
        return self

    def __exit__(self, *a):
        pass

    def execute(self, q, args):
        state["query"] = (q, list(args))

    def fetchall(self):
        return state["rows"]


class Conn:
    def cursor(self):
        return Cur()


for name in ("_as_object", "_person_dict", "person_ring_seconds", "campaign_queue_timing"):
    exec(lift(router_src, name), ns)
for const in ("RING_SECONDS_DEFAULT", "RING_SECONDS_MIN", "RING_SECONDS_MAX"):
    ns[const] = int(re.search(r"^%s = (\d+)" % const, router_src, re.M).group(1))
ns["_PERSON_VALUE_RE"] = re.compile(r"^[A-Za-z0-9_@.+:-]{1,80}$")
ns.update(get_db=lambda: Conn(), log=lambda lvl, msg, **kw: logs.append((lvl, msg, kw)))
exec(p.FUNC, ns)
ns["queue_member_document"] = lambda queue_id: state["doc"]
f = ns["queue_member_ring_actions"]


def forwarding(own_ext, *timeouts, active=True):
    return json.dumps({"incoming_calls": {"device_options": [
        {"value": own_ext, "status": active, "timeout": str(t)} for t in timeouts]}})


def run(doc, rows, queue="q1", company="co"):
    ns["_member_ring_cache"].clear()
    state.update(doc=doc, rows=rows)
    return [a["data"] for a in f(queue, "mcm_x", company)]


check("no queue record -> nothing set", run(None, []), [])
check("members, no ring times, no limit -> nothing set",
      run({"members": [{"extension": "1001"}, {"extension": "1002"}]}, [
          {"extension": "1001", "call_forwarding": "{}"}, {"extension": "1002", "call_forwarding": None}]), [])
check("one member with a 20 s device timeout",
      run({"members": [{"extension": "1001"}, {"extension": "1002"}]}, [
          {"extension": "1001", "call_forwarding": forwarding("1001", 20)},
          {"extension": "1002", "call_forwarding": "{}"}]), ["cc_member_ring=1001:20"])
check("longest of the person's own devices, company figure NOT applied",
      run({"members": [{"extension": "1001"}]}, [
          {"extension": "1001", "call_forwarding": forwarding("1001", 20, 90)}]), ["cc_member_ring=1001:90"])
check("an inactive device row is ignored",
      run({"members": [{"extension": "1001"}]}, [
          {"extension": "1001", "call_forwarding": forwarding("1001", 20, active=False)}]), [])
check("a colleague's device row (value != own ext) is ignored",
      run({"members": [{"extension": "1001"}]}, [
          {"extension": "1001", "call_forwarding": forwarding("1002", 20)}]), [])
check("out-of-range timeouts are ignored (3 s, 500 s)",
      run({"members": [{"extension": "1001"}]}, [
          {"extension": "1001", "call_forwarding": forwarding("1001", 3, 500)}]), [])
check("queue per-attempt limit exported when saved, on top of member times",
      run({"members": [{"extension": "1001"}, {"extension": "1002"}], "settings": {"member_ring_timeout": "30"}}, [
          {"extension": "1002", "call_forwarding": forwarding("1002", 15)},
          {"extension": "1001", "call_forwarding": forwarding("1001", 25)}]),
      ["cc_call_timeout=30", "cc_member_ring=1001:25,1002:15"])
check("member_ring_timeout 0 / junk -> no limit",
      run({"members": [{"extension": "1001"}], "settings": {"member_ring_timeout": "zero"}}, [
          {"extension": "1001", "call_forwarding": "{}"}]), [])
check("one query, parameterised, all member extensions", state["query"][1], ["co", "1001"])
run({"members": [{"extension": "1001"}, {"extension": "1002"}, {"extension": "1001"}, {"extension": "a:b"}]}, [])
check("distinct, sorted, list-safe extensions only", state["query"][1], ["co", "1001", "1002"])

# failure paths never raise, never set anything


def boom(queue_id):
    raise RuntimeError("mongo down")


ns["queue_member_document"] = boom
ns["_member_ring_cache"].clear()
check("mongo failure -> nothing set, warning logged", f("q1", "db", "co"), [])
check("...and it was logged", logs[-1][0], "warn")
ns["queue_member_document"] = lambda queue_id: state["doc"]

# the 30 s cache: a second call inside the window does not hit the stores
state.update(doc={"members": [{"extension": "1001"}]},
             rows=[{"extension": "1001", "call_forwarding": forwarding("1001", 20)}])
ns["_member_ring_cache"].clear()
first = f("q1", "db", "co")
state["rows"] = []
check("cached answer reused inside the window", f("q1", "db", "co"), first)

# --- 2. script half ---------------------------------------------------------
lp = load(os.path.join(HERE, "patch_lua_agent_leg_timeout.py"))
lua = shutil.which("lua5.3") or shutil.which("lua5.4") or shutil.which("lua5.2") or shutil.which("lua")
if not lua:
    raise SystemExit("no lua interpreter on this host to run the script half")

HARNESS = r'''
local cases = {}
local fails = 0
local function scenario(vars, campaign, call_timeout_value)
  session = { getVariable = function(self, k) return vars[k] end }
  campaign_caller = campaign or false
  call_timeout = call_timeout_value or 45
  resolve_agent_extension = function(a) return (a and a.extension) or "" end
  local chunk, err = load(BLOCK .. "\nreturn resolve_agent_timeout")
  if not chunk then error(err) end
  return chunk()
end
local function check(name, got, expect)
  if got == expect then print("PASS " .. name .. " -> " .. tostring(got))
  else print("FAIL " .. name .. " -> " .. tostring(got) .. ", expected " .. tostring(expect)); fails = fails + 1 end
end
local agent = function(ext, timeout) return { extension = ext, user_detail = { timeout = timeout } } end

local r = scenario({})
check("nothing set anywhere -> 45 (control)", r(agent("1001", nil)), 45)
check("no user_detail at all -> 45", r({ extension = "1001" }), 45)
check("nil agent -> 45", r(nil), 45)
check("member timeout only -> member timeout (as before)", r(agent("1001", "30")), 30)
check("member timeout 60 only -> 60, not capped by the 45 default", r(agent("1001", "60")), 60)

r = scenario({ cc_member_ring = "1001:20,1002:90" })
check("person 20 vs member 30 -> 20", r(agent("1001", "30")), 20)
check("person 90 vs member 30 -> 30", r(agent("1002", "30")), 30)
check("person 20, no member timeout -> 20", r(agent("1001", nil)), 20)
check("person 90, no member timeout -> 90", r(agent("1002", nil)), 90)
check("member not in the list, nothing else -> 45", r(agent("1003", nil)), 45)

r = scenario({ cc_member_ring = "1001:20", cc_call_timeout = "15" }, false, 15)
check("queue limit 15 beats person 20", r(agent("1001", "30")), 15)
check("queue limit 15, nothing else -> 15", r(agent("1003", nil)), 15)

r = scenario({ cc_call_timeout = "40" }, false, 40)
check("queue limit 40 vs member 30 -> 30", r(agent("1001", "30")), 30)

r = scenario({ cc_member_ring = "1001:2" })
check("never under 5 s", r(agent("1001", nil)), 5)

r = scenario({ cc_member_ring = "garbage,,1001:x,1002:25" })
check("junk entries ignored, good ones kept", r(agent("1002", "30")), 25)
check("junk entries ignored -> as before for the rest", r(agent("1001", "30")), 30)

r = scenario({ cc_member_ring = "1001:20", cc_call_timeout = "15" }, true, 15)
check("campaign caller -> the campaign's own call_timeout, untouched", r(agent("1001", "30")), 15)

if fails > 0 then os.exit(1) end
'''

with tempfile.NamedTemporaryFile("w", suffix=".lua", delete=False) as fh:
    fh.write("BLOCK = %s\n" % json.dumps(lp.NEW))
    fh.write(HARNESS)
    lua_test = fh.name
result = subprocess.run([lua, lua_test], capture_output=True, text=True)
print(result.stdout.strip())
if result.returncode != 0:
    print(result.stderr.strip())
    fails += 1
os.unlink(lua_test)

print("\n%s: %d failure(s)" % ("FAILED" if fails else "ALL PASS", fails))
sys.exit(1 if fails else 0)
