-- Offline test for outbound_call_failure_handler.lua. No switch needed.
-- usage: lua5.3 test_handler.lua <handler.lua> <stock_listing.txt>
local handler, listing = arg[1], arg[2]
local STOCK = "/etc/freeswitch/sounds/en/us/callie/ivr/8000/"
local CUSTOM = "/etc/freeswitch/sounds/mcm/failure/"

local stock = {}
for line in io.lines(listing) do stock[STOCK .. line:gsub("%s+$", "")] = true end
assert(stock[STOCK .. "ivr-call_rejected.wav"], "control: stock listing did not load")

local real_open = io.open
local disk
io.open = function(path, mode)
  if path == handler then return real_open(path, mode) end
  if disk[path] then return { close = function() end } end
  return nil
end

freeswitch = { consoleLog = function() end }

local function run(vars)
  local r = { played = nil, set = {}, hangup = nil }
  session = {
    ready = function() return true end,
    getVariable = function(_, k) return vars[k] end,
    execute = function(_, app, data)
      if app == "playback" then r.played = data
      elseif app == "hangup" then r.hangup = data
      elseif app == "set" then local k, v = data:match("^(.-)=(.*)$"); r.set[k] = v end
    end,
  }
  dofile(handler)
  return r
end

local DIAL = { "INVALID_INPUT", "NO_PACKAGE_FOUND", "NO_RATE", "BLOCKED_DESTINATION", "NOT_AVAILABLE",
  "UNKNOWN_ERR", "LOW_BALANCE", "IN_ACTIVE_DESTINATION", "NO_ANSWER", "NOANSWER", "BUSY", "CANCEL",
  "CONGESTION", "CHANUNAVAIL", "ACCOUNT_SUSPENDED", "ACCOUNT_RESTRICTED", "INSUFFICIENT_BALANCE",
  "EMERGENCY_UNROUTABLE", "SOMETHING_NEW" }
local SIP = { "400", "404", "480", "486", "487", "488", "500", "502", "503", "603", "604", "599" }
local SILENT_OK = { CANCEL = true, ["487"] = true }

local fails, checks = 0, 0
local function check(ok, msg) checks = checks + 1; if not ok then fails = fails + 1; print("FAIL " .. msg) end end

local function sweep(label, expect)
  for _, d in ipairs(DIAL) do expect(label, d, run({ DIALSTATUS = d })) end
  for _, c in ipairs(SIP) do expect(label, c, run({ sip_term_status = c })) end
end

-- A: the disk as measured on 181 today: stock prompts only.
disk = stock
sweep("A stock-only", function(l, code, r)
  if SILENT_OK[code] then
    check(r.played == nil and r.set.call_failure_message_played == "false", l .. " " .. code .. " should stay silent")
  else
    check(r.played and disk[r.played], l .. " " .. code .. " played " .. tostring(r.played))
    check(r.set.call_failure_message_played == "true", l .. " " .. code .. " flag")
  end
  check(r.hangup == "NORMAL_CLEARING", l .. " " .. code .. " hangup")
end)

-- B: a bespoke .wav wins over the stock one.
disk = setmetatable({ [CUSTOM .. "ivr-low_balance.wav"] = true }, { __index = stock })
check(run({ DIALSTATUS = "LOW_BALANCE" }).played == CUSTOM .. "ivr-low_balance.wav", "B bespoke wav preferred")
disk = setmetatable({ [CUSTOM .. "ivr-low_balance.mp3"] = true }, { __index = stock })
check(run({ DIALSTATUS = "LOW_BALANCE" }).played == CUSTOM .. "ivr-low_balance.mp3", "B bespoke mp3 still works")

-- C: nothing on disk at all: never play a missing file, and say so.
disk = {}
sweep("C empty", function(l, code, r)
  check(r.played == nil, l .. " " .. code .. " played a missing file " .. tostring(r.played))
  check(r.set.call_failure_message_played == "false", l .. " " .. code .. " flag claims a prompt played")
  check(r.hangup == "NORMAL_CLEARING", l .. " " .. code .. " hangup")
end)

-- D: behaviour that must not change.
disk = stock
check(run({ DIALSTATUS = "SUCCESS" }).played == nil, "D success plays nothing")
check(run({ dialstatus = "BUSY" }).set.call_failure_reason == "BUSY", "D lower-case variable read")
check(run({ DIALSTATUS = "ACCOUNT_SUSPENDED", sip_term_status = "503" }).set.call_failure_reason == "ACCOUNT_SUSPENDED", "D platform reason beats SIP code")
check(run({ DIALSTATUS = "BUSY", sip_term_status = "404" }).set.call_failure_reason == "404", "D SIP code beats ordinary DIALSTATUS")

print(string.format("%s: %d checks, %d failed", handler:match("[^/]+$"), checks, fails))
os.exit(fails == 0 and 0 or 1)
