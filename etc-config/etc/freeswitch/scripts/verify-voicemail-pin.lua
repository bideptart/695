-- verify-voicemail-pin.lua  (MCM_VM_PIN_CHECK_V1, 27 Oct 2026)
--
-- The *97 "my voicemail" route in /opt/fs-xml-api-1.2.5/dialplan_service.py
-- sets vm_pin_required / vm_pin_hash / vm_pin_missing / vm_company_uuid /
-- vm_extension / vm_message_ids, runs THIS script, and then plays the
-- mailbox's messages. FreeSWITCH carries on with the next dialplan action
-- whenever a Lua script is missing or stops on an error, so playback is only
-- stopped by this script HANGING UP. Every path that is not a proven success
-- therefore ends in a hangup, and the whole body runs inside pcall so that a
-- fault anywhere also hangs up.
--
-- The PIN itself never reaches this script: the dialplan carries only
-- MD5(pepper ":" pin) as lowercase hex, which is what voicemail_pin_digest()
-- in dialplan_service.py computes. The pepper is a host-local secret file
-- (/etc/freeswitch/.voicemail-pin-pepper, root 0600, bind-mounted into the
-- container) that both sides read. Nothing here logs a PIN, a digest, the
-- pepper or the internal key, and the channel is marked sensitive_dtmf while
-- the PIN is typed so FreeSWITCH does not write the digits to its log.
--
-- Decisions come from the dialplan, exactly as its comments define them:
--   vm_pin_required=N              no PIN stored and the company's rollout is
--                                  not enforcing yet -> the product's legacy
--                                  no-challenge path (REQUIRE_PIN_ALWAYS=true
--                                  refuses it instead; the kit's --require-pin)
--   vm_pin_required=Y, missing=Y   enforcement is active and the person has no
--                                  PIN meeting the company minimum -> refused
--   vm_pin_required=Y, hash set    challenge: up to MAX_TRIES entries per call
--   vm_pin_required=Y, no hash     a PIN exists but cannot be verified (pepper
--                                  missing on the API side) -> refused
--   anything else                  refused
-- Ten wrong PINs for one mailbox within 15 minutes lock that mailbox's phone
-- access for the rest of the window (kept in mod_hash, in memory).
--
-- On success the listed messages are marked read through default-api's
-- internal route (PrivateCallAuth, the key in config.lua). If that fails the
-- light just stays on; playback is never refused because of it.
--
-- Self-test without a call:  fs_cli -x "lua /etc/freeswitch/scripts/verify-voicemail-pin.lua selftest [REF]"
-- (prints and logs pepper/md5/hash/curl/key states, never their values)

local MARKER = "MCM_VM_PIN_CHECK_V1"
local REQUIRE_PIN_ALWAYS = true -- MCM_VM_PIN_REQUIRE_ALWAYS
local PROMPTS = "/etc/freeswitch/sounds/en/us/callie/voicemail/8000/"
local IVR = "/etc/freeswitch/sounds/en/us/callie/ivr/8000/"
local PEPPER_FILE = "/etc/freeswitch/.voicemail-pin-pepper"
local CURL = "/etc/freeswitch/scripts/curl"
local MARK_URL_DEFAULT = "http://127.0.0.1:3000/api/internal/voicemail-mark-seen"
local MAX_TRIES = 3
local LOCK_FAILS = 10
local LOCK_WINDOW = 900
local HASH_REALM = "vmpin_fail"

local api = freeswitch.API()

local function log(level, message)
  freeswitch.consoleLog(level, "[voicemail_pin] " .. tostring(message) .. "\n")
end

local function trim(value)
  return (tostring(value or ""):gsub("^%s+", ""):gsub("%s+$", ""))
end

local function read_file(path)
  local handle = io.open(path, "r")
  if not handle then return "" end
  local value = handle:read("*a") or ""
  handle:close()
  return trim(value)
end

local function safe(value, pattern)
  local text = trim(value)
  if text ~= "" and text:match(pattern) then return text end
  return ""
end

local function var(name)
  return session:getVariable(name)
end

local function md5_hex(text)
  return trim(api:execute("md5", text)):lower()
end

-- config.lua holds fs_internal_key (default-api's PRIVATE_CALL_SECRET). A
-- missing or broken config only costs the mark-read callback.
local function internal_key()
  pcall(require, "config")
  return safe(rawget(_G, "fs_internal_key"), "^[%w%._%-]+$")
end

-- ------------------------------------------------------------ lockout
local function fail_key(company, extension)
  return company .. "_" .. extension
end

local function failures(company, extension)
  local raw = trim(api:execute("hash", "select/" .. HASH_REALM .. "/" .. fail_key(company, extension)))
  local count, first = raw:match("^(%d+):(%d+)$")
  if not count then return 0, 0 end
  count, first = tonumber(count), tonumber(first)
  if os.time() - first > LOCK_WINDOW then
    api:execute("hash", "delete/" .. HASH_REALM .. "/" .. fail_key(company, extension))
    return 0, 0
  end
  return count, first
end

local function add_failure(company, extension)
  local count, first = failures(company, extension)
  if count == 0 then first = os.time() end
  count = count + 1
  local key = HASH_REALM .. "/" .. fail_key(company, extension)
  api:execute("hash", "delete/" .. key)
  api:execute("hash", "insert/" .. key .. "/" .. count .. ":" .. first)
  return count
end

local function clear_failures(company, extension)
  api:execute("hash", "delete/" .. HASH_REALM .. "/" .. fail_key(company, extension))
end

-- ------------------------------------------------------------ outcomes
local function play(path)
  if session:ready() then session:execute("playback", path) end
end

local function refuse(reason, prompts)
  log("warning", "mailbox access refused for extension " ..
    safe(var("vm_extension"), "^%d+$") .. ": " .. reason)
  session:setVariable("vm_pin_ok", "N")
  if session:ready() then
    for _, p in ipairs(prompts or { PROMPTS .. "vm-fail_auth.wav" }) do play(p) end
    play(PROMPTS .. "vm-goodbye.wav")
  end
  session:hangup("CALL_REJECTED")
  return "refused"
end

local function refuse_missing(reason)
  -- No recorded "set your PIN in Settings" prompt exists on this switch; the
  -- closest stock prompts say the login failed and to contact the administrator.
  return refuse(reason, { PROMPTS .. "vm-fail_auth.wav", IVR .. "ivr-contact_system_administrator.wav" })
end

-- ------------------------------------------------------------ mark read
local function mark_seen(company, extension)
  local ids = trim(var("vm_message_ids"))
  if ids == "" then return "none" end
  if not ids:match("^%d+[%d,]*$") or ids:find(",,", 1, true) or ids:sub(-1) == "," then
    log("warning", "message list refused; nothing marked read for extension " .. extension)
    return "bad-ids"
  end
  local n = select(2, ids:gsub(",", ",")) + 1
  if n > 50 then
    log("warning", "message list too long; nothing marked read for extension " .. extension)
    return "bad-ids"
  end
  local key = internal_key()
  if key == "" then
    log("warning", "no internal key in config.lua; messages left unread for extension " .. extension)
    return "no-key"
  end
  local url = safe(rawget(_G, "fs_voicemail_mark_seen_url") or MARK_URL_DEFAULT, "^https?://[%w%.%-:/_]+$")
  if url == "" then return "no-url" end
  local payload = string.format('{"company_uuid":"%s","extension":"%s","message_ids":[%s]}',
    company, extension, ids)
  local out = os.tmpname()
  -- The key goes to curl on stdin (--config -), never on a command line that
  -- every local user can read in the process list.
  local pipe = io.popen(CURL .. " -sS --max-time 5 --config - -o " .. out .. " 2>/dev/null", "w")
  if not pipe then
    os.remove(out)
    log("warning", "could not start the mark-read callback for extension " .. extension)
    return "no-curl"
  end
  pipe:write('header = "Authorization: Bearer ' .. key .. '"\n')
  pipe:write('header = "Content-Type: application/json"\n')
  pipe:write('data = "' .. payload:gsub('\\', '\\\\'):gsub('"', '\\"') .. '"\n')
  pipe:write('url = "' .. url .. '"\n')
  pipe:close()
  local response = read_file(out)
  os.remove(out)
  local marked = response:match('"marked"%s*:%s*(%d+)')
  if response:find('"success"%s*:%s*true') and marked then
    log("notice", "marked " .. marked .. " of " .. n .. " listed message(s) read for extension " .. extension)
    return "marked"
  end
  log("warning", "mark-read callback did not succeed; messages left unread for extension " .. extension)
  return "callback-failed"
end

-- ------------------------------------------------------------ the call
local function main()
  if not session or not session:ready() then return "no-session" end
  -- The PIN arrives as DTMF, and the switch logs every digit it receives
  -- ("RECV DTMF", switch_channel.c, INFO level) unless the channel says the
  -- digits are sensitive. Keep that on until the PIN phase is over.
  session:setVariable("sensitive_dtmf", "true")

  local required = trim(var("vm_pin_required"))
  local missing = trim(var("vm_pin_missing"))
  local expected = safe(var("vm_pin_hash"), "^[0-9a-f]+$")
  local company = safe(var("vm_company_uuid"), "^[%w%-]+$")
  local extension = safe(var("vm_extension"), "^%d+$")
  session:execute("unset", "vm_pin_hash")

  if company == "" or extension == "" then return refuse("mailbox not identified") end
  if required ~= "Y" and required ~= "N" then return refuse("no PIN decision from the dialplan") end

  session:answer()
  session:sleep(300)

  if required == "N" then
    if REQUIRE_PIN_ALWAYS then return refuse_missing("no voicemail PIN set (PIN required on this switch)") end
    log("notice", "no PIN on mailbox " .. extension .. " and the company is not enforcing one: no challenge")
    session:setVariable("vm_pin_ok", "Y")
    session:setVariable("sensitive_dtmf", "false")
    mark_seen(company, extension)
    return "open"
  end
  if missing == "Y" then
    return refuse_missing("the company requires a PIN and this mailbox has none meeting its minimum")
  end
  local pepper = read_file(PEPPER_FILE)
  if #expected ~= 32 or #pepper < 32 then
    pepper = nil
    return refuse("the stored PIN cannot be verified")
  end
  if failures(company, extension) >= LOCK_FAILS then
    pepper = nil
    return refuse("too many wrong PINs recently; locked for up to " .. (LOCK_WINDOW // 60) .. " minutes")
  end

  for attempt = 1, MAX_TRIES do
    if not session:ready() then pepper = nil; return "caller-gone" end
    local entered = session:playAndGetDigits(4, 10, 1, 7000, "#",
      PROMPTS .. "vm-enter_pass.wav", nil, "^\\d+$", nil, 3000)
    entered = safe(entered, "^%d+$")
    if not session:ready() then pepper = nil; return "caller-gone" end
    if entered ~= "" then
      local actual = md5_hex(pepper .. ":" .. entered)
      entered = nil
      if actual == expected then
        pepper = nil
        clear_failures(company, extension)
        session:setVariable("vm_pin_ok", "Y")
        log("notice", "mailbox PIN accepted for extension " .. extension .. " (attempt " .. attempt .. ")")
        -- digits are done; keys pressed during playback are ordinary again
        session:setVariable("sensitive_dtmf", "false")
        mark_seen(company, extension)
        return "ok"
      end
      local count = add_failure(company, extension)
      log("warning", "wrong mailbox PIN for extension " .. extension ..
        " (attempt " .. attempt .. " of " .. MAX_TRIES .. ", " .. count .. " in the window)")
      if count >= LOCK_FAILS then
        pepper = nil
        return refuse("too many wrong PINs; locked for up to " .. (LOCK_WINDOW // 60) .. " minutes")
      end
    end
    if attempt < MAX_TRIES then play(PROMPTS .. "vm-fail_auth.wav") end
  end
  pepper = nil
  return refuse("no correct PIN in " .. MAX_TRIES .. " tries")
end

-- ------------------------------------------------------------ self-test (no call)
local function selftest()
  local out = {}
  local pepper = read_file(PEPPER_FILE)
  out[#out + 1] = "pepper=" .. ((#pepper >= 32) and "ok" or "MISSING")
  pepper = nil
  out[#out + 1] = "md5=" .. ((md5_hex("abc") == "900150983cd24fb0d6963f7d28e17f72") and "ok" or "BROKEN")
  local probe = HASH_REALM .. "/selftest_" .. os.time()
  api:execute("hash", "insert/" .. probe .. "/1:1")
  local hv = trim(api:execute("hash", "select/" .. probe))
  api:execute("hash", "delete/" .. probe)
  out[#out + 1] = "hash=" .. ((hv == "1:1") and "ok" or "unavailable")
  local c = io.open(CURL, "r")
  out[#out + 1] = "curl=" .. (c and "yes" or "no")
  if c then c:close() end
  out[#out + 1] = "key=" .. ((internal_key() ~= "") and "yes" or "no")
  out[#out + 1] = "require_pin_always=" .. tostring(REQUIRE_PIN_ALWAYS)
  local ok = out[1] == "pepper=ok" and out[2] == "md5=ok"
  local nonce = safe(argv[2], "^[%w%-]+$")
  local line = MARKER .. " selftest " .. (ok and "ok" or "FAILED") .. " " .. table.concat(out, " ") ..
    (nonce ~= "" and (" ref=" .. nonce) or "")
  log(ok and "notice" or "err", line)
  if stream then stream:write(line .. "\n") end
end

if not session and argv and argv[1] == "selftest" then
  local ok, err = pcall(selftest)
  if not ok then
    log("err", MARKER .. " selftest FAILED: " .. tostring(err):sub(1, 200))
    if stream then stream:write(MARKER .. " selftest FAILED\n") end
  end
  return
end

if not session then return end
local ok, result = pcall(main)
if not ok then
  log("err", "voicemail PIN check stopped on an error; refusing access: " .. tostring(result):sub(1, 200))
  pcall(function() session:setVariable("vm_pin_ok", "N") end)
  pcall(function() session:hangup("CALL_REJECTED") end)
end
