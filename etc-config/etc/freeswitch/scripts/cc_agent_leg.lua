-- cc_agent_leg.lua - which of a person's browser tabs a queue call rings.
--
-- Lives beside callcenter-queue.lua (/etc/freeswitch/scripts) and is loaded
-- by it with pcall(require, 'cc_agent_leg'); the queue script rings as it
-- always did when this file is missing. Pure functions only, so it runs and
-- is tested under plain lua5.1 / lua5.3 with a fake `api_exec`.
--
-- Why (rows #1 and #6 of the 9 Sep 2026 dialer tests): a login such as
-- 1000_web may be registered from several tabs and devices. The switch keeps
-- every registration once the profile carries multiple-registrations=true,
-- and `sofia_contact */1000_web@realm` then answers with every contact,
-- comma separated. A bare `user/1000_web@realm` leg would expand to that
-- list on its own, but only when it stands alone in a bridge: next to any
-- other leg it is dialled "no-block" and cut to its first element (proved
-- 9 Sep, "Only calling the first element in the list in this mode"). So the
-- expansion is done here, up front, and every contact becomes a top-level
-- leg of the bridge with its own header block.
--
-- When the picker says which tab joined the campaign (`ring_contact`, the
-- identity the browser registered with: sip:<token>@<host>.invalid) only
-- that tab is rung. If that tab is not in the registration table the person
-- is still reached: every registered tab rings, and the log says so.

local M = {}

M.VERSION = "2026-09-10"

local function trim(s)
  return (tostring(s or ""):gsub("^%s+", ""):gsub("%s+$", ""))
end

-- "sofia/internal/sip:abc@x.invalid;transport=ws;alias=..." -> "abc@x.invalid"
-- "sip:1000_p1@192.168.12.35:12186;transport=TLS"            -> "1000_p1@192.168.12.35"
-- Lower-cased; nil when there is no user@host in it.
function M.identity(url)
  local s = tostring(url or ""):lower()
  local user, host = s:match("sips?:([^@;>%s,]+)@([^;>%s,]+)")
  if not user or not host then
    return nil
  end
  host = host:gsub(":%d+$", "")
  return user .. "@" .. host
end

-- The output of `sofia_contact`, as a list of "sofia/<profile>/<url>" strings.
-- "error/user_not_registered" and anything else that is not a leg is dropped.
function M.split_contacts(text)
  local out = {}
  for piece in tostring(text or ""):gmatch("[^,\r\n]+") do
    piece = trim(piece)
    if piece:find("^sofia/") then
      out[#out + 1] = piece
    end
  end
  return out
end

-- True when the value already names one dialable contact on its own: a full
-- sofia leg, or a sip URL carrying the proxy alias the edge needs.
function M.is_direct_contact(value)
  local s = tostring(value or "")
  if s:find("^sofia/") then
    return true
  end
  return s:find("^sips?:") ~= nil and s:find("alias=", 1, true) ~= nil
end

-- Which legs to dial for one browser/app login.
--   login      "1000_web" (or "1000_mobile")
--   realm      "1787400463485.mycountrymobile.com"
--   api_exec   function(command) -> string   (freeswitch.API():executeString)
--   ring_contact  optional; the tab that joined (identity or full contact)
-- Returns legs (list of "sofia/..." strings; empty means "keep the bare
-- user/ leg") and a word for the log: targeted | direct | fanout |
-- fanout-missed | unregistered | lookup-failed.
function M.browser_legs(login, realm, api_exec, ring_contact)
  login, realm = trim(login), trim(realm)
  if login == "" or realm == "" then
    return {}, "lookup-failed"
  end
  local wanted = trim(ring_contact)
  if wanted ~= "" and M.is_direct_contact(wanted) then
    if not wanted:find("^sofia/") then
      wanted = "sofia/internal/" .. wanted
    end
    return { wanted }, "direct"
  end
  local ok, raw = pcall(api_exec, "sofia_contact */" .. login .. "@" .. realm)
  if not ok or type(raw) ~= "string" then
    return {}, "lookup-failed"
  end
  local rows = M.split_contacts(raw)
  if #rows == 0 then
    return {}, "unregistered"
  end
  -- One leg per tab. Two rows with the same identity are the same tab (a
  -- reconnect the switch has not expired yet); the first is kept.
  local seen, unique = {}, {}
  for _, url in ipairs(rows) do
    local id = M.identity(url) or url
    if not seen[id] then
      seen[id] = true
      unique[#unique + 1] = url
    end
  end
  local want = M.identity(wanted)
  if want then
    for _, url in ipairs(unique) do
      if M.identity(url) == want then
        return { url }, "targeted"
      end
    end
    return unique, "fanout-missed"
  end
  return unique, "fanout"
end

-- A leg that reaches a browser: the bare login form, or an expanded contact.
-- The queue script uses this to keep the browser header block (no G.711
-- pinning, no SRTP offer) on legs that no longer say "_web@".
function M.is_browser_leg(leg)
  local s = tostring(leg or "")
  return s:find("_web@", 1, true) ~= nil or s:find("transport=ws", 1, true) ~= nil
end

return M
