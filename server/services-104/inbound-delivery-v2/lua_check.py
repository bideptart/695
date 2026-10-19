#!/usr/bin/env python3
"""MCM_INBOUND_DELIVERY_V2 - Lua checks for callcenter-queue.lua, without a switch.

There is no lua / luac binary on this host or in the mcm-freeswitch container,
but the container's mod_lua is linked against liblua5.3.so.0. The apply
script copies that library out (read only: docker exec ... cat) and this file
drives it through ctypes:

    python3 lua_check.py <liblua5.3.so> compile  <script.lua>
        compile only (luaL_loadfilex) - the same parser mod_lua uses; catches
        syntax errors, bad goto/labels and the 200-locals limit
    python3 lua_check.py <liblua5.3.so> causes   <patched script.lua>
        the retry decision (mcm_idv2.cause) on its own, from the marked block
    python3 lua_check.py <liblua5.3.so> simulate <script.lua> <scripts dir> [--patched]
        the WHOLE queue script run against a fake session, a fake clock and
        a fake queue service, in the 19 Oct scenario and its controls.
        Nothing real is called: curl, the bridge, the API are stubs.
"""
import ctypes
import sys

LUA_OK = 0


class Lua:
    def __init__(self, lib):
        self.L = ctypes.CDLL(lib)
        self.L.luaL_newstate.restype = ctypes.c_void_p
        self.L.luaL_openlibs.argtypes = [ctypes.c_void_p]
        self.L.luaL_loadstring.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
        self.L.luaL_loadfilex.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_char_p]
        self.L.lua_pcallk.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                      ctypes.c_void_p, ctypes.c_void_p]
        self.L.lua_tolstring.restype = ctypes.c_char_p
        self.L.lua_tolstring.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p]
        self.L.lua_settop.argtypes = [ctypes.c_void_p, ctypes.c_int]
        self.L.lua_close.argtypes = [ctypes.c_void_p]

    def compile_file(self, path):
        s = self.L.luaL_newstate()
        try:
            rc = self.L.luaL_loadfilex(s, path.encode(), None)
            return rc == LUA_OK, (self.L.lua_tolstring(s, -1, None) or b"").decode(errors="replace") if rc else ""
        finally:
            self.L.lua_close(s)

    def run(self, code):
        """Run a chunk; (ok, the string it returns or the error)."""
        s = self.L.luaL_newstate()
        try:
            self.L.luaL_openlibs(s)
            rc = self.L.luaL_loadstring(s, code.encode())
            if rc == LUA_OK:
                rc = self.L.lua_pcallk(s, 0, 1, 0, None, None)
            text = (self.L.lua_tolstring(s, -1, None) or b"").decode(errors="replace")
            return rc == LUA_OK, text
        finally:
            self.L.lua_close(s)


BEGIN = "-- MCM_INBOUND_DELIVERY_V2 BEGIN agent-unreachable"
END = "-- MCM_INBOUND_DELIVERY_V2 END agent-unreachable"

CAUSE_TESTS = r'''
local fails = {}
local function expect(what, got, want)
  if got ~= want then fails[#fails + 1] = what .. ": got " .. tostring(got) .. ", want " .. tostring(want) end
end
-- 19 Oct: the bridge cause is UNKNOWN, the disposition says why
expect("USER_NOT_REGISTERED via disposition", mcm_idv2.cause("UNKNOWN", "USER_NOT_REGISTERED", true), "USER_NOT_REGISTERED")
expect("via bridge cause", mcm_idv2.cause("USER_BUSY", nil, true), "USER_BUSY")
for _, c in ipairs({ "USER_NOT_REGISTERED", "SUBSCRIBER_ABSENT", "USER_BUSY", "NO_USER_RESPONSE",
    "NORMAL_TEMPORARY_FAILURE", "DESTINATION_OUT_OF_ORDER", "RECOVERY_ON_TIMER_EXPIRE",
    "NO_ROUTE_DESTINATION", "INCOMPATIBLE_DESTINATION", "MEDIA_TIMEOUT" }) do
  expect(c, mcm_idv2.cause("UNKNOWN", c, true), c)
end
expect("lower case is read too", mcm_idv2.cause(nil, "user_not_registered", true), "USER_NOT_REGISTERED")
-- never
expect("CONTROL caller gone (session not ready)", mcm_idv2.cause("UNKNOWN", "USER_NOT_REGISTERED", false), nil)
expect("CONTROL ORIGINATOR_CANCEL", mcm_idv2.cause("UNKNOWN", "ORIGINATOR_CANCEL", true), nil)
expect("CONTROL ORIGINATOR_CANCEL wins over an unreachable cause", mcm_idv2.cause("ORIGINATOR_CANCEL", "USER_NOT_REGISTERED", true), nil)
expect("CONTROL LOSE_RACE", mcm_idv2.cause("LOSE_RACE", "USER_BUSY", true), nil)
-- not this patch's business: today's rules stay
for _, c in ipairs({ "NO_ANSWER", "ALLOTTED_TIMEOUT", "BUSY", "CALL_REJECTED", "SUCCESS", "NORMAL_CLEARING", "UNKNOWN", "NONE", "" }) do
  expect("CONTROL " .. c, mcm_idv2.cause("UNKNOWN", c, true), nil)
end
expect("CONTROL nil, nil", mcm_idv2.cause(nil, nil, true), nil)
expect("limits", mcm_idv2.max_rounds .. "/" .. mcm_idv2.pause_ms .. "/" .. mcm_idv2.rounds, "6/1000/0")
if #fails > 0 then return "FAIL\n" .. table.concat(fails, "\n") end
return "ok 30 checks"
'''


def causes(lua, script):
    text = open(script, encoding="utf-8").read()
    if text.count(BEGIN) != 1 or text.count(END) != 1:
        return False, "the marked block is not in the script exactly once"
    block = text[text.index(BEGIN):text.index(END)]
    ok, out = lua.run(block + "\n" + CAUSE_TESTS)
    return ok and out.startswith("ok"), out


# ---------------------------------------------------------------- simulation
DRIVER = r'''
local SCRIPT, SCRIPTS_DIR = %(script)q, %(dir)q
local SC = %(scenario)s
package.path = SCRIPTS_DIR .. "/?.lua;" .. SCRIPTS_DIR .. "/?/init.lua;" .. package.path
local clock = 1800000000
os.time = function() return clock end
local logs, bridges, polls = {}, {}, 0
local ready = true
local vars = {
  ["Unique-ID"] = "6075c7ae-3ac5-4bc2-b785-8848218c81ea", caller_id_number = "+12135103420",
  ["sip_h_X-Queue"] = "6ad5ad43aef992403f3fe569", ["sip_h_X-Domain"] = "1788355756574.mycountrymobile.com",
  ["sip_h_X-ForwardType"] = SC.forward_type or "QUEUE",
  cc_ring_strategy = SC.strategy or "ring-all", cc_queue_timeout = "60", cc_call_timeout = "45",
  cc_agent_lookup_jitter_ms = "0",
}
local function generic(name)
  return setmetatable({}, { __index = function(t, k) return function() return nil end end })
end
freeswitch = {
  consoleLog = function(level, msg) logs[#logs + 1] = tostring(msg) end,
  API = function()
    return { executeString = function(self, cmd)
      if cmd:find("^limit_usage") then return "0" end
      if cmd:find("^show registrations") then return "" end
      return "+OK"
    end, execute = function() return "+OK" end }
  end,
  Event = function() return generic("event") end,
}
local function agents_json(list)
  local parts = {}
  for _, ext in ipairs(list) do
    parts[#parts + 1] = string.format('{"name":"%%s@d.example","contact":"user/%%s@d.example","user_detail":{"name":"Agent %%s"}}', ext, ext, ext)
  end
  return '{"agents":[' .. table.concat(parts, ",") .. '],"queue_timeout":60}'
end
package.preload["config"] = function() return true end
package.preload["cc_agent_leg"] = function() error("not in the simulation") end
package.preload["functions"] = function()
  function urlencode(s) return (tostring(s):gsub("[^%%w%%-_%%.~]", function(c) return string.format("%%%%%%02X", string.byte(c)) end)) end
  function curl(url, method, payload)
    if url:find("/queues/[^/]+/agents") and (method == nil or method == "GET") then
      polls = polls + 1
      local seq = SC.offers
      local list = seq[math.min(polls, #seq)]
      return agents_json(list)
    end
    return "{}"
  end
  function dial_string(dialstring, timeout)
    session:setVariable("call_timeout", timeout)
    session:execute("bridge", dialstring)
    return session:getVariable("originate_disposition")
  end
  return true
end
session = setmetatable({}, { __index = function(t, k)
  return function() return nil end
end })
function session:getVariable(k) return vars[k] end
function session:setVariable(k, v) vars[k] = v end
function session:ready() return ready end
function session:answered() return true end
function session:getDigits(n, term, ms) clock = clock + math.floor((tonumber(ms) or 0) / 1000); return "" end
function session:execute(app, data)
  if app == "sleep" then
    clock = clock + math.floor((tonumber(data) or 0) / 1000)
  elseif app == "bridge" then
    local exts, outcome, answered_by = {}, nil, nil
    for ext in tostring(data):gmatch("user/(%%d+)@") do exts[#exts + 1] = ext end
    bridges[#bridges + 1] = table.concat(exts, "+")
    vars["BRIDGE_HANGUP_CAUSE"] = nil
    local all_unreg, any_ring = true, false
    for _, ext in ipairs(exts) do
      local o = SC.phones[ext] or "USER_NOT_REGISTERED"
      if o == "ANSWER" then answered_by = ext end
      if o ~= "USER_NOT_REGISTERED" then all_unreg = false end
      if o == "NO_ANSWER" then any_ring = true end
    end
    if answered_by then
      vars["originate_disposition"] = "SUCCESS"
      vars["BRIDGE_HANGUP_CAUSE"] = "NORMAL_CLEARING"
      vars["last_bridge_endpoint"] = "sofia/internal/" .. answered_by .. "@d.example"
      vars["bridge_uuid"] = "b-" .. answered_by
      clock = clock + 30
    elseif all_unreg then
      vars["originate_disposition"] = "USER_NOT_REGISTERED"
    elseif any_ring then
      vars["originate_disposition"] = "NO_ANSWER"
      clock = clock + 15
    else
      vars["originate_disposition"] = SC.phones[exts[1]]
    end
    if SC.hangup_after_bridges and #bridges >= SC.hangup_after_bridges then
      ready = false
      vars["originate_disposition"] = "ORIGINATOR_CANCEL"
    end
  end
end
local started = clock
local ok, err = pcall(dofile, SCRIPT)
local result = "?"
for _, line in ipairs(logs) do
  local r = line:match("Queue handler completed with result: (%%S+)")
  if r then result = r end
end
if not ok then result = "ERROR " .. tostring(err) end
return result .. "|" .. table.concat(bridges, ",") .. "|" .. tostring(clock - started) .. "|" .. tostring(polls)
'''


def lua_table(value):
    if isinstance(value, dict):
        return "{" + ", ".join("[%s] = %s" % (lua_table(k), lua_table(v)) for k, v in value.items()) + "}"
    if isinstance(value, (list, tuple)):
        return "{" + ", ".join(lua_table(v) for v in value) + "}"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return repr(value)
    return '"%s"' % str(value).replace("\\", "\\\\").replace('"', '\\"')


def lua_quote(text):
    return '"%s"' % text.replace("\\", "\\\\").replace('"', '\\"')


def simulate(lua, script, scripts_dir, scenario):
    code = DRIVER.replace("%(script)q", lua_quote(script)).replace("%(dir)q", lua_quote(scripts_dir)) \
        .replace("%(scenario)s", lua_table(scenario)).replace("%%", "%")
    ok, out = lua.run(code)
    if not ok:
        return "ERROR " + out, [], 0, 0
    result, bridges, secs, polls = out.split("|")
    return result, [b for b in bridges.split(",") if b], int(secs), int(polls)


# (name, scenario, expected unpatched, expected patched); expectations are
# (result, bridges) - bridges = the extensions rung, in order.
SCENARIOS = [
    ("19 Oct: 8706 not registered, 1000 free -> 1000 rings and answers",
     {"offers": [["8706"], ["1000"]], "phones": {"8706": "USER_NOT_REGISTERED", "1000": "ANSWER"}},
     ("USER_NOT_REGISTERED", ["8706"]), ("SUCCESS", ["8706", "1000"])),
    ("both offered at once (ring-all group), one unregistered, 1000 answers",
     {"offers": [["8706", "1000"]], "phones": {"8706": "USER_NOT_REGISTERED", "1000": "ANSWER"}},
     ("SUCCESS", ["8706+1000"]), ("SUCCESS", ["8706+1000"])),
    ("CONTROL nobody else free: polls until the queue timeout, then the queue's exit",
     {"offers": [["8706"], []], "phones": {"8706": "USER_NOT_REGISTERED"}},
     ("USER_NOT_REGISTERED", ["8706"]), ("QUEUE_TIMEOUT", ["8706"])),
    ("CONTROL the service keeps offering the same dead phone: at most 6 extra rounds",
     {"offers": [["8706"]], "phones": {"8706": "USER_NOT_REGISTERED"}},
     ("USER_NOT_REGISTERED", ["8706"]), ("USER_NOT_REGISTERED", ["8706"] * 7)),
    ("CONTROL the caller hangs up during the failed ring: no retry",
     {"offers": [["8706"], ["1000"]], "phones": {"8706": "USER_NOT_REGISTERED", "1000": "ANSWER"},
      "hangup_after_bridges": 1},
     ("ORIGINATOR_CANCEL", ["8706"]), ("ORIGINATOR_CANCEL", ["8706"])),
    ("CONTROL a missed ring (NO_ANSWER) behaves exactly as today",
     {"offers": [["8706"], ["1000"]], "phones": {"8706": "NO_ANSWER", "1000": "ANSWER"}},
     ("NO_ANSWER", ["8706"]), ("NO_ANSWER", ["8706"])),
    ("CONTROL codec refused (INCOMPATIBLE_DESTINATION, 27 times in the log) -> next agent",
     {"offers": [["8706"], ["1000"]], "phones": {"8706": "INCOMPATIBLE_DESTINATION", "1000": "ANSWER"}},
     ("INCOMPATIBLE_DESTINATION", ["8706"]), ("SUCCESS", ["8706", "1000"])),
    ("CONTROL one-at-a-time strategy (not ring-all) already moved on before the patch",
     {"offers": [["8706"], ["1000"]], "phones": {"8706": "USER_NOT_REGISTERED", "1000": "ANSWER"},
      "strategy": "longest-idle-agent"},
     ("SUCCESS", ["8706", "1000"]), ("SUCCESS", ["8706", "1000"])),
]


def run_simulations(lua, script, scripts_dir, patched):
    failures = 0
    for name, scenario, want_before, want_after in SCENARIOS:
        want = want_after if patched else want_before
        result, bridges, secs, polls = simulate(lua, script, scripts_dir, scenario)
        good = (result, bridges) == want
        failures += 0 if good else 1
        print("  %s  %s -> %s, rang %s in %ss (%d queue polls)%s" % (
            "ok  " if good else "FAIL", name, result, "/".join(bridges) or "nobody", secs, polls,
            "" if good else "   WANTED %s %s" % want))
    return failures == 0


def main():
    if len(sys.argv) < 4:
        print(__doc__)
        return 2
    lua = Lua(sys.argv[1])
    mode, script = sys.argv[2], sys.argv[3]
    if mode == "compile":
        ok, err = lua.compile_file(script)
        print("   lua 5.3 compile: %s" % ("ok" if ok else "FAILED " + err))
        return 0 if ok else 1
    if mode == "causes":
        ok, out = causes(lua, script)
        print("   retry decision (mcm_idv2.cause): %s" % out.replace("\n", "\n     "))
        return 0 if ok else 1
    if mode == "simulate" and len(sys.argv) >= 5:
        return 0 if run_simulations(lua, script, sys.argv[4], "--patched" in sys.argv) else 1
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
