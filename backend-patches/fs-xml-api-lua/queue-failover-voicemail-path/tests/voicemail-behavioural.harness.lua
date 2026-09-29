-- REAL behavioural harness for the voicemail-failover path fix.
--
-- Drives the ACTUAL, UNMODIFIED functions.lua's voicemail_save() (the
-- function save-voicemail.lua calls, the function this patch's fix makes
-- reachable via the queue-failover path for the first time) against a fake
-- `session`/`freeswitch` (the only things stubbed - real FreeSWITCH globals
-- this standalone interpreter has no access to) and a SCRATCH storage root
-- (base_dir), not the real voicemail directory - so this proves the real
-- disk-write mechanics work without touching production storage.
--
-- Per the orchestrator's specific instruction: look for the ordinary
-- failures of never-run code - a directory that does not exist, a
-- permission the process lacks, a file written where nothing later reads.
-- This harness checks all three directly against the real filesystem.
--
-- Usage: lua5.1 voicemail-behavioural.harness.lua <path to real functions.lua> <scratch dir>

local functions_path = arg[1]
local scratch = arg[2]
if not functions_path or not scratch then
  print("usage: lua5.1 voicemail-behavioural.harness.lua <functions.lua> <scratch dir>")
  os.exit(2)
end

local passed, failed = 0, 0
local function check(name, cond, detail)
  if cond then
    passed = passed + 1
    print("  ok   " .. name)
  else
    failed = failed + 1
    print("  FAIL " .. name .. (detail and (" - " .. tostring(detail)) or ""))
  end
end

-- `config` is real platform config (DB creds, etc.) - stubbed out entirely
-- rather than loaded, so this test touches nothing but the scratch dir.
-- `lunajson` is a genuine third-party JSON library, not business logic under
-- test here, and voicemail_save() itself never touches JSON - stubbed the
-- same way, not because its real behaviour matters to this test.
package.loaded["config"] = true
package.loaded["lunajson"] = {}
base_dir = scratch .. "/"
sounds_dir = scratch .. "/sounds/"

-- The two calls voicemail_save() makes into freeswitch.API()/consoleLog -
-- captured, not silenced, so a real error would still show.
local console_lines = {}
freeswitch = {
  consoleLog = function(level, msg) table.insert(console_lines, level .. ": " .. msg) end,
  API = function() return { executeString = function() end } end,
}

-- The session stub: every method voicemail_save() actually calls, nothing
-- more, each one recording what it was given so the test can assert on it.
local recorded = {}
-- In range (30..900) on purpose: voicemail_save() clamps out-of-range values,
-- and testing the pass-through cleanly needs a value the clamp leaves alone.
-- The clamp itself is checked separately, below.
local FAKE_MAX_SECONDS = "45"
session = {
  ready = function() return true end,
  answer = function() recorded.answered = true end,
  getVariable = function(self, name)
    if name == "vm_max_seconds" then return FAKE_MAX_SECONDS end
    return nil
  end,
  streamFile = function(self, path) table.insert(recorded, { op = "streamFile", path = path }) end,
  recordFile = function(self, path, maxlen, thresh, silence)
    table.insert(recorded, { op = "recordFile", path = path, maxlen = maxlen })
    -- Simulate a real recording landing on disk, the same shape
    -- session:recordFile() would really leave behind.
    local f = io.open(path, "wb")
    if f then f:write("RIFF-fake-wav-bytes"); f:close() end
    return 0
  end,
  setVariable = function(self, name, value) recorded[name] = value end,
}

os.execute("rm -rf " .. scratch .. " && mkdir -p " .. scratch)

-- Load the REAL, unmodified functions.lua. Its own `require 'config'` is a
-- no-op thanks to package.loaded above; everything else in it runs for real.
local chunk, err = loadfile(functions_path)
check("functions.lua loads and parses (the real file, not re-typed)", chunk ~= nil, err)
if not chunk then os.exit(1) end
local ok, runerr = pcall(chunk)
check("functions.lua's top-level body executes without error", ok, runerr)

check("the real voicemail_save function is defined after loading (not stubbed)", type(voicemail_save) == "function")

local test_accountcode = "e63b3249-f060-4984-aa9c-1fb1096cc088" -- shape of a real company_uuid
local test_uniqueid = "70835e03-ba06-4064-be0a-edfdbc8440d6"    -- shape of a real channel uuid

print("\n== Calling the REAL voicemail_save(accountcode, uniqueid), scratch storage ==")
local call_ok, call_err = pcall(voicemail_save, test_accountcode, test_uniqueid)
check("voicemail_save() runs to completion without a Lua error", call_ok, call_err)

local expected_dir = scratch .. "/storage/voicemail/default/" .. test_accountcode
local expected_file = expected_dir .. "/msg_" .. test_uniqueid .. ".wav"

print("\n== Checking the ACTUAL filesystem, not just recorded calls ==")
local dir_exists = os.execute("test -d '" .. expected_dir .. "'") == true or os.execute("test -d '" .. expected_dir .. "'") == 0
check("the mailbox directory was REALLY created on disk by the real os.execute(\"mkdir -p\") call (not a directory that does not exist)", dir_exists, expected_dir)

local f = io.open(expected_file, "rb")
local file_exists = f ~= nil
if f then f:close() end
check("the message file was REALLY written at the exact path voicemail_save() computed (not written where nothing later reads)", file_exists, expected_file)

check("session:recordFile() was called with the expected path", (function()
  for _, r in ipairs(recorded) do
    if r.op == "recordFile" then return r.path == expected_file end
  end
  return false
end)(), expected_file)

check("vm_max_seconds was honoured and passed through (channel-configurable, read correctly)", (function()
  for _, r in ipairs(recorded) do
    if r.op == "recordFile" then return r.maxlen == tonumber(FAKE_MAX_SECONDS) end
  end
  return false
end)())

-- A stub recordFile() returns instantly, so start_epoch==stop_epoch and the
-- real code's own message_length<3 branch is what genuinely executes here -
-- asserting the >=3s branch would be asserting the wrong thing against this
-- stub, not a real failure. This checks the branch that DOES run: is_voicemail
-- correctly stays unset for a (simulated) too-short recording.
check("is_voicemail correctly NOT set for a zero-duration stub recording (the <3s discard branch, which is what this stub genuinely exercises)",
  recorded["is_voicemail"] == nil)

print("\n== A normal-length recording (>=3s): the KEEP branch, not just the discard branch ==")
local real_os_time = os.time
local time_calls = 0
os.time = function()
  time_calls = time_calls + 1
  -- voicemail_save() calls os.time() twice: start_epoch, then stop_epoch.
  -- Second call 12s later simulates a real 12-second voicemail.
  if time_calls == 1 then return 1000000 end
  return 1000012
end
local keep_accountcode = "99999999-8888-7777-6666-555555555555"
pcall(voicemail_save, keep_accountcode, "ffffffff-eeee-dddd-cccc-bbbbbbbbbbbb")
os.time = real_os_time
check("a real-length (12s) recording sets is_voicemail=Y and is kept", recorded["is_voicemail"] == "Y")
check("its duration is recorded correctly on the channel", recorded["vm_duration"] == 12)
local kept_file = scratch .. "/storage/voicemail/default/" .. keep_accountcode .. "/msg_ffffffff-eeee-dddd-cccc-bbbbbbbbbbbb.wav"
local kf = io.open(kept_file, "rb")
check("the kept recording's file is really still on disk", kf ~= nil, kept_file)
if kf then kf:close() end

print("\n== The out-of-range vm_max_seconds clamp (8s input -> 30s floor, the real code's own safety rail) ==")
session.getVariable = function(self, name)
  if name == "vm_max_seconds" then return "8" end
  return nil
end
recorded = {}
pcall(voicemail_save, "clamp-test-account", "clamp-test-uuid")
check("8s input is clamped up to the 30s floor, not passed through raw", (function()
  for _, r in ipairs(recorded) do
    if r.op == "recordFile" then return r.maxlen == 30 end
  end
  return false
end)())

print("\n== Directory scoped correctly: two different accountcodes never collide ==")
local other_accountcode = "11111111-2222-3333-4444-555555555555"
pcall(voicemail_save, other_accountcode, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee")
local other_dir_exists = os.execute("test -d '" .. scratch .. "/storage/voicemail/default/" .. other_accountcode .. "'")
check("a second accountcode gets its OWN directory, not the first one's", other_dir_exists == true or other_dir_exists == 0)
check("the first accountcode's file is still there, untouched by the second call", (function()
  local ff = io.open(expected_file, "rb"); local ok2 = ff ~= nil; if ff then ff:close() end; return ok2
end)())

print(string.format("\n%d passed, %d failed", passed, failed))
os.exit(failed > 0 and 1 or 0)
