-- Authenticate *97 mailbox access without putting the stored PIN in dialplan
-- XML, channel variables or logs. The XML carries only MD5(pepper:pin); the
-- pepper is a host-local secret shared by fs-xml-api and this mounted script.
--
-- Existing users with no configured PIN intentionally take the legacy
-- no-challenge path until a central rollout reaches its scheduled enforcement
-- time. A configured PIN fails closed if the pepper or digest is absent.

require "config"

local PROMPTS = "/etc/freeswitch/sounds/en/us/callie/voicemail/8000/"
local PEPPER_FILE = "/etc/freeswitch/.voicemail-pin-pepper"
local CURL = "/etc/freeswitch/scripts/curl"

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

local function mark_seen()
  local company = safe(session:getVariable("vm_company_uuid"), "^[%w%-]+$")
  local extension = safe(session:getVariable("vm_extension"), "^%d+$")
  local ids = trim(session:getVariable("vm_message_ids"))
  if ids:find("[^%d,]") or ids:sub(1, 1) == "," or ids:sub(-1) == "," or ids:find(",,") then
    ids = ""
  end
  local key = safe(fs_internal_key, "^[%w%._%-]+$")
  if company == "" or extension == "" or ids == "" or key == "" then
    return
  end
  local payload = string.format(
    '{"company_uuid":"%s","extension":"%s","message_ids":[%s]}',
    company, extension, ids)
  local command = table.concat({
    CURL,
    "-sS --max-time 5",
    "-H", string.format("%q", "Authorization: Bearer " .. key),
    "-H", string.format("%q", "Content-Type: application/json"),
    "--data", string.format("%q", payload),
    string.format("%q", fs_internal_api_addr .. "/voicemail-mark-seen"),
  }, " ")
  local pipe = io.popen(command .. " 2>&1")
  if not pipe then
    log("warning", "could not start mark-read callback for extension " .. extension)
    return
  end
  local response = pipe:read("*a") or ""
  local ok = pipe:close()
  if not ok or not response:find('"success":true', 1, true) then
    log("warning", "mark-read callback failed for extension " .. extension)
  end
end

if not session or not session:ready() then return end

session:answer()
session:sleep(300)

local required = trim(session:getVariable("vm_pin_required")) == "Y"
if required then
  if trim(session:getVariable("vm_pin_missing")) == "Y" then
    log("warning", "mandatory mailbox PIN is missing or below the company minimum for extension " ..
      trim(session:getVariable("vm_extension")))
    session:execute("playback", PROMPTS .. "vm-fail_auth.wav")
    session:hangup("CALL_REJECTED")
    return
  end
  local expected = safe(session:getVariable("vm_pin_hash"), "^[0-9a-f]+$")
  local pepper = read_file(PEPPER_FILE)
  if #expected ~= 32 or #pepper < 32 then
    log("err", "configured mailbox PIN cannot be verified; refusing access")
    session:execute("playback", PROMPTS .. "vm-fail_auth.wav")
    session:hangup("CALL_REJECTED")
    return
  end

  session:execute("play_and_get_digits",
    "4 10 3 7000 # " .. PROMPTS .. "vm-enter_pass.wav " ..
    PROMPTS .. "vm-password_not_valid.wav vm_pin_entered \\d+ 3000")
  local entered = safe(session:getVariable("vm_pin_entered"), "^%d+$")
  local api = freeswitch.API()
  local actual = entered ~= "" and trim(api:execute("md5", pepper .. ":" .. entered)) or ""
  session:setVariable("vm_pin_entered", "")
  if actual ~= expected then
    log("warning", "mailbox PIN authentication failed for extension " ..
      trim(session:getVariable("vm_extension")))
    session:execute("playback", PROMPTS .. "vm-fail_auth.wav")
    session:hangup("CALL_REJECTED")
    return
  end
  log("notice", "mailbox PIN authenticated for extension " ..
    trim(session:getVariable("vm_extension")))
end

-- Mark read only after a required PIN succeeds (or immediately for a legacy
-- mailbox with no configured PIN). Playback still proceeds if this callback
-- fails; leaving the message light on is safer than denying the recording.
mark_seen()
