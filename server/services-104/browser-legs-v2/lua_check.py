#!/usr/bin/env python3
"""MCM_BROWSER_LEGS_V2 - Lua checks for cc_agent_leg.lua, without a lua binary.

Drives the container's liblua5.3 through ctypes (see inbound-delivery-v2).

    python3 lua_check.py <liblua5.3.so> compile <script.lua>
    python3 lua_check.py <liblua5.3.so> tests   <cc_agent_leg.lua> <expected M.VERSION>
        browser_legs against a fake api_exec: the 19 Oct case and its controls.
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



MODULE_TESTS = r"""
local M = dofile(%(script)s)
local fails, n = {}, 0
local function expect(what, got, want)
  n = n + 1
  if got ~= want then fails[#fails + 1] = what .. ": got " .. tostring(got) .. ", want " .. tostring(want) end
end
local function api(text) return function(cmd) return text end end
local REALM = "1788355756574.mycountrymobile.com"
local function row(token, port)
  return "sofia/internal/sip:" .. token .. "@" .. token .. ".invalid;transport=ws;alias=49.200.217.10~" .. port .. "~6"
end
local DEAD, LIVE = row("j9lg1t16mp", 51889), row("j9lg1t16mp", 52004)
local OTHER = row("zz9top", 40000)

-- 19 Oct: two rows, same identity, the first dead -> both come back
local legs, mode = M.browser_legs("1000_web", REALM, api(DEAD .. "," .. LIVE), nil)
expect("19 Oct fanout mode", mode, "fanout")
expect("19 Oct fanout count", #legs, 2)
expect("19 Oct dead first", legs[1], DEAD)
expect("19 Oct live second", legs[2], LIVE)
-- targeted with two rows of the wanted identity
legs, mode = M.browser_legs("1000_web", REALM, api(DEAD .. "\n" .. LIVE .. "\n" .. OTHER), "sip:j9lg1t16mp@j9lg1t16mp.invalid")
expect("targeted mode", mode, "targeted")
expect("targeted count", #legs, 2)
expect("targeted has dead", legs[1], DEAD)
expect("targeted has live", legs[2], LIVE)
-- targeted by a stored contact with a stale alias: current rows win
legs, mode = M.browser_legs("1000_web", REALM, api(LIVE), "sip:j9lg1t16mp@j9lg1t16mp.invalid;transport=ws;alias=49.200.217.10~51889~6")
expect("stale alias mode", mode, "targeted")
expect("stale alias count", #legs, 1)
expect("stale alias uses the live row", legs[1], LIVE)
-- stored alias, switch has nothing -> dial the stored copy
legs, mode = M.browser_legs("1000_web", REALM, api("error/user_not_registered"), "sip:j9lg1t16mp@j9lg1t16mp.invalid;transport=ws;alias=1.2.3.4~1~6")
expect("direct fallback mode", mode, "direct")
expect("direct fallback leg", legs[1], "sofia/internal/sip:j9lg1t16mp@j9lg1t16mp.invalid;transport=ws;alias=1.2.3.4~1~6")
legs, mode = M.browser_legs("1000_web", REALM, function() error("boom") end, "sofia/internal/sip:a@b.invalid;alias=1.2.3.4~1~6")
expect("direct when lookup fails", mode, "direct")
expect("direct when lookup fails leg", legs[1], "sofia/internal/sip:a@b.invalid;alias=1.2.3.4~1~6")
-- stored alias for a tab that is not registered, other tabs are -> all rows
legs, mode = M.browser_legs("1000_web", REALM, api(OTHER), "sip:j9lg1t16mp@j9lg1t16mp.invalid;alias=1.2.3.4~1~6")
expect("direct but gone: mode", mode, "fanout-missed")
expect("direct but gone: rows", #legs, 1)
-- single row unchanged
legs, mode = M.browser_legs("1000_web", REALM, api(LIVE), nil)
expect("single fanout", mode .. "/" .. #legs, "fanout/1")
legs, mode = M.browser_legs("1000_web", REALM, api(LIVE), "sip:j9lg1t16mp@j9lg1t16mp.invalid")
expect("single targeted", mode .. "/" .. #legs, "targeted/1")
-- different identities unchanged (all kept, in order)
legs, mode = M.browser_legs("1000_web", REALM, api(DEAD .. "," .. OTHER), nil)
expect("two identities", mode .. "/" .. #legs, "fanout/2")
expect("two identities order", legs[2], OTHER)
legs, mode = M.browser_legs("1000_web", REALM, api(DEAD .. "," .. OTHER), "sip:zz9top@zz9top.invalid")
expect("targeted picks one identity", mode .. "/" .. #legs .. "/" .. legs[1], "targeted/1/" .. OTHER)
legs, mode = M.browser_legs("1000_web", REALM, api(DEAD), "sip:nobody@nobody.invalid")
expect("wanted tab missing", mode .. "/" .. #legs, "fanout-missed/1")
-- exact duplicate string collapsed
legs, mode = M.browser_legs("1000_web", REALM, api(LIVE .. "," .. LIVE .. "," .. DEAD), nil)
expect("exact duplicate collapsed", #legs, 2)
legs, mode = M.browser_legs("1000_web", REALM, api(LIVE .. "," .. LIVE), "sip:j9lg1t16mp@j9lg1t16mp.invalid")
expect("exact duplicate collapsed (targeted)", #legs, 1)
-- unregistered / lookup-failed (no ring_contact)
legs, mode = M.browser_legs("1000_web", REALM, api("error/user_not_registered"), nil)
expect("unregistered", mode .. "/" .. #legs, "unregistered/0")
legs, mode = M.browser_legs("1000_web", REALM, api(""), nil)
expect("empty answer", mode .. "/" .. #legs, "unregistered/0")
legs, mode = M.browser_legs("1000_web", REALM, function() error("x") end, nil)
expect("lookup raises", mode .. "/" .. #legs, "lookup-failed/0")
legs, mode = M.browser_legs("1000_web", REALM, function() return nil end, nil)
expect("lookup returns nil", mode .. "/" .. #legs, "lookup-failed/0")
legs, mode = M.browser_legs("", REALM, api(LIVE), nil)
expect("empty login", mode, "lookup-failed")
-- helpers untouched
expect("identity", M.identity(DEAD), "j9lg1t16mp@j9lg1t16mp.invalid")
expect("is_browser_leg", tostring(M.is_browser_leg(DEAD)), "true")
-- every returned url is a usable leg of its own (what the queue script joins)
for _, u in ipairs((M.browser_legs("1000_web", REALM, api(DEAD .. "," .. LIVE), nil))) do
  expect("leg shape", u:find("^sofia/internal/sip:") ~= nil, true)
  expect("leg has no comma", u:find(",", 1, true), nil)
end
expect("version", M.VERSION, %(version)s)
if #fails > 0 then return "FAIL\n" .. table.concat(fails, "\n") end
return "ok " .. n .. " checks"
"""


def lua_quote(text):
    return '"%s"' % text.replace("\\", "\\\\").replace('"', '\\"')


def module_tests(lua, script, version):
    code = MODULE_TESTS.replace("%(script)s", lua_quote(script)).replace("%(version)s", lua_quote(version))
    ok, out = lua.run(code)
    return ok and out.startswith("ok"), out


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
    if mode == "tests" and len(sys.argv) >= 5:
        ok, out = module_tests(lua, script, sys.argv[4])
        print("   browser_legs tests: %s" % out.replace("\n", "\n     "))
        return 0 if ok else 1
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
