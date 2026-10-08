-- callcenter-queue.lua
-- FreeSWITCH queue handler using fs-callcenter API for agent selection
-- Lua executes when context="queue" in dialplan

require 'config'
require 'functions'
lunajson = require 'lunajson'
-- Which of a person's browser tabs to ring (cc_agent_leg.lua beside this
-- script, 10 Sep 2026). Optional: without it the script rings as before.
local cc_agent_leg_ok, cc_agent_leg = pcall(require, 'cc_agent_leg')
if not cc_agent_leg_ok or type(cc_agent_leg) ~= 'table' then
  cc_agent_leg = nil
end

-- Get caller info first - handle multiple possible variable names
local caller_uuid = session:getVariable("Unique-ID") or session:getVariable("uuid") or session:getVariable("call_uuid") or "unknown"
local caller_name = session:getVariable("effective_caller_id_name") or session:getVariable("caller_id_name") or "Unknown"
local caller_number = session:getVariable("effective_caller_id_number") or session:getVariable("caller_id_number") or session:getVariable("caller_number") or "unknown"
local channel_uuid = session:getVariable("call-uuid") or session:getVariable("Unique-ID") or session:getVariable("uuid") or "unknown"
local sip_call_id =  session:getVariable("sip_h_X-cid") or "" 
local queue_call_uuid = caller_uuid or channel_uuid or "unknown"
 

local caller_is_vip = nil

if session and session:ready() then
    caller_is_vip = session:getVariable("is_vip") or nil
end

local caller_is_vip_str = caller_is_vip and "true" or "false"

-- Get queue information from FreeSWITCH variables
local queue_uuid = session:getVariable("sip_h_X-Queue") or "unknown"
local queue_name = session:getVariable("cc_queue_name") or "unknown"
local queue_exten = session:getVariable("cc_queue_exten") or "unknown"
-- What the caller chose on the menu ("press 2 for Spanish"): a skill id the
-- picker must require for this call. Set by the dialplan; empty otherwise.
local selected_skill = session:getVariable("cc_selected_skill") or ""
-- How the call was routed, for the call record: counted across polls here,
-- the rest stamped from each answer (see stamp_route below).
local route_polls = 0
local route_held = 0
local queue_domain = session:getVariable("sip_h_X-Domain") or ""
local queue_did_number = session:getVariable("sip_h_X-DID") or session:getVariable("did_number") or ""
local queue_key = queue_uuid
local queue_forward_name = session:getVariable("forward_name")
  or session:getVariable("sip_h_X-ForwardName")
  or session:getVariable("cc_queue_name")
  or queue_name
  or ""
local original_forward_type = session:getVariable("sip_h_X-ForwardType") or session:getVariable("forward_type") or ""
local original_forward_value = session:getVariable("sip_h_X-ForwardValue") or session:getVariable("forward_value") or ""

-- Mark this call as originating from queue for tracking throughout call lifecycle
session:setVariable("cc_queue_call", "true")
session:setVariable("cc_queue_id", queue_key)

freeswitch.consoleLog("notice", "CALLCENTER QUEUE HANDLER: caller_uuid=[" .. caller_uuid .. "] caller_number=[" .. caller_number .. "] queue_name=[" .. queue_name .. "] queue_uuid=[" .. queue_uuid .. "] queue_key=[" .. queue_key .. "] queue_call_uuid=[" .. tostring(queue_call_uuid or "") .. "] x_cid=[" .. tostring(sip_call_id or "") .. "]\n")

-- Get queue settings from FreeSWITCH variables (set by queue config)
local ring_strategy = session:getVariable("cc_ring_strategy") or "random"
local queue_timeout = tonumber(session:getVariable("cc_queue_timeout")) or 60
local queue_exit_destination = nil
-- The queue's no-answer destination is taken at most once per caller. Several
-- paths can decide the queue is over (nobody ever free, the line was full, the
-- ring loop ran out of time) and without this a caller could be sent to
-- voicemail, come back, and be sent there a second time.
local queue_exit_taken = false
-- Declared here, assigned far below. `wait_for_agents_with_moh` calls this on
-- timeout and it is defined after that function, so without this line the call
-- compiles as a global lookup, finds nil, and the caller is dropped with an
-- error instead of being sent where the queue says to send them.
local take_queue_exit
-- The picker's estimate for this caller. Declared here, not beside the
-- announcement, because get_available_agents() above assigns it and a local
-- declared below that function is invisible to it (the assignment went to a
-- global and the announcement never played).
local wait_estimate_seconds = nil
-- In-queue callback: "press N and we will call you back", keeping the place.
-- On only when the dialplan says this queue offers it. The offer is spoken on
-- the announcement clock; from the first offer on, the key is listened for on
-- every wait tick. See patch_lua_callback_offer.py for the whole design.
local callback_offer = (session:getVariable("cc_callback_offer") or "") == "1"
local callback_key = tostring(session:getVariable("cc_callback_key") or "1")
local callback_after_callers = tonumber(session:getVariable("cc_callback_after_callers")) or 0
local callback_after_seconds = tonumber(session:getVariable("cc_callback_after_seconds")) or 0
local callback_confirm = (session:getVariable("cc_callback_confirm") or "1") ~= "0"
-- This leg IS a return call: never offered another callback; it tells the
-- picker which callback it is on every poll and reports its outcome.
local callback_return = (session:getVariable("cc_callback_return") or "") == "1"
local callback_id = tostring(session:getVariable("cc_callback_id") or "")
local callback_outcome = tostring(session:getVariable("cc_callback_outcome") or "")
local callback_wait_before = 0
local callback_position = nil
local callback_offered = false
local callback_offer_last_played = 0
local callback_taken = false
local callback_sounds = "/etc/freeswitch/sounds/en/us/callie/"
local callback_custom_offer = "/etc/freeswitch/sounds/mcm/queue/callback-offer.wav"
if callback_return or callback_outcome ~= "" then callback_offer = false end
if callback_after_callers <= 0 and callback_after_seconds <= 0 then callback_offer = false end
if #callback_key ~= 1 or not string.find("0123456789*#", callback_key, 1, true) then callback_offer = false end
local no_agent_timeout = tonumber(session:getVariable("cc_no_agent_timeout")) or 5
-- "Hold callers when no one is on duty" (queue setting, default on).
-- Off: the caller goes to this queue's failover as soon as the room is
-- empty, instead of holding until the queue timeout. An absent variable is
-- "hold", which is what every queue did before this existed, so an older
-- dialplan cannot change any queue's behaviour.
local hold_when_no_agent = (session:getVariable("cc_hold_when_no_agent") or "1") ~= "0"
-- How many people are SIGNED IN to this queue, from the picker. nil until
-- it has answered once. Not the same as how many are free: nobody free is
-- an ordinary busy queue and must keep holding.
local agents_on_duty = nil
local call_timeout = tonumber(session:getVariable("cc_call_timeout")) or 45
-- A server-placed campaign call: the customer has already said hello, so the
-- campaign's own numbers rule here. cc_no_agent_timeout is how long they wait
-- for a free agent before the abandon path, cc_call_timeout is the one ring
-- length whatever each person's own ring time says, and cc_queue_timeout is
-- the most they wait in total. Read from the leg's forward type, or from the
-- campaign context the router answered it in. Inbound queues never set the
-- first two variables and keep every behaviour they had.
local campaign_caller = string.upper(tostring(original_forward_type or "")) == "CAMPAIGN"
  or string.lower(tostring(session:getVariable("context") or "")) == "campaign"
if campaign_caller then
  freeswitch.consoleLog("notice", "CAMPAIGN CALLER: no_agent_timeout=[" .. no_agent_timeout .. "] call_timeout=[" .. call_timeout .. "] queue_timeout=[" .. queue_timeout .. "]\n")
end
local configured_hold_media = session:getVariable("cc_hold_music") or session:getVariable("cc_moh_override") or session:getVariable("cc_moh_file") or "ivr-to_wait_stay_on_the_line"
local configured_waiting_media = session:getVariable("cc_waiting_media") or ""
local configured_no_agent_media = session:getVariable("cc_no_agent_available_media") or ""
local configured_all_busy_media = session:getVariable("cc_all_agent_busy_media") or ""
local default_ivr_media_dir = "/usr/share/freeswitch/sounds/en/us/callie/ivr/"

local function resolve_media_file(value, fallback)
  if value == nil or value == "" or value == "moh-filename.wav" then
    return fallback
  end

  local normalized = tostring(value)
  if string.find(normalized, "://", 1, true) or string.sub(normalized, 1, 1) == "/" then
    return normalized
  end

  if not string.find(normalized, "/", 1, true) then
    if not string.find(normalized, "%.[%a%d]+$") then
      normalized = normalized .. ".wav"
    end
    return default_ivr_media_dir .. normalized
  end

  return normalized
end

local hold_media = resolve_media_file(configured_hold_media, default_ivr_media_dir .. "ivr-to_wait_stay_on_the_line.wav")
local waiting_media = resolve_media_file(configured_waiting_media, hold_media)
local no_agent_media = resolve_media_file(configured_no_agent_media, "")
local all_agent_busy_media = resolve_media_file(configured_all_busy_media, "")
-- The tone while an agent's phone rings. This borrowed the waiting message,
-- so the ring tone chosen on the Media tab did nothing at all. It falls back
-- to the waiting message when none is chosen, which is what used to happen
-- for everybody.
local ringback_tone = resolve_media_file(session:getVariable("cc_ring_tone"), waiting_media)

-- The message played over and over while somebody waits, as opposed to the
-- waiting message, which is the hold audio itself. Both were offered on the
-- Media tab and neither the recording nor its interval ever reached here.
local repeat_media = resolve_media_file(session:getVariable("cc_repeat_media"), "")
local repeat_interval = tonumber(session:getVariable("cc_repeat_interval")) or 0
local repeat_last_played = 0

-- Get wrap-up time from FreeSWITCH variable (set by fs-xml-api from queue settings)
-- Default to 15 seconds if not set or 0
local wrapup_time = tonumber(session:getVariable("cc_wrapup_time")) or 0
if wrapup_time <= 0 then
  wrapup_time = 15  -- Default to 15 seconds
end

session:setVariable("hold_music", hold_media)
session:setVariable("cc_hold_music", hold_media)
session:setVariable("cc_moh_override", hold_media)
-- session:execute("export", "nolocal:hold_music=" .. hold_media)
-- session:execute("export", "nolocal:cc_hold_music=" .. hold_media)
-- session:execute("export", "nolocal:cc_moh_override=" .. hold_media)
freeswitch.consoleLog("notice", "QUEUE SETTINGS: ring_strategy=[" .. ring_strategy .. "] queue_timeout=[" .. queue_timeout .. "] call_timeout=[" .. call_timeout .. "] wrapup_time=[" .. wrapup_time .. "] hold_media=[" .. hold_media .. "] waiting_media=[" .. waiting_media .. "] ringback=[" .. ringback_tone .. "]\n")

-- Initialize CDR variables for call tracking
-- cc_cause: tracks call outcome ("offered", "answered", "abandoned")
-- cc_agent_bridged: tracks if agent was successfully bridged ("true" or "false")
-- cc_queue_joined_epoch: timestamp when call entered the queue (Unix epoch)
-- cc_queue_answered_epoch: timestamp when call was answered by agent (Unix epoch)
local current_epoch = os.time()
session:setVariable("cc_cause", "offered")
session:setVariable("cc_agent_bridged", "false")
session:setVariable("cc_queue_joined_epoch", tostring(current_epoch))
session:setVariable("cc_queue_answered_epoch", "0")

-- Function to publish custom callcenter events
local function publish_event(event_type, event_data)
  -- Build event with proper FreeSWITCH event format
  local event_table = {
    ["Event-Subclass"] = "callcenter::queue",
    ["callcenter_event_type"] = tostring(event_type or "unknown"),
    ["queue"] = tostring(queue_key or "unknown"),
    ["queue_uuid"] = tostring(queue_uuid or "unknown"),
    ["queue_name"] = tostring(queue_name or ""),
    ["domain"] = tostring(queue_domain or "default.com"),
    ["did_number"] = tostring(queue_did_number or ""),
    ["member_uuid"] = tostring(caller_uuid or "unknown"),
    ["channel_uuid"] = tostring(channel_uuid or "unknown"),
    ["sip_call_id"] = tostring(sip_call_id or ""), 
    ["caller_number"] = tostring(caller_number or "unknown"),
    ["caller_name"] = tostring(caller_name or "Unknown"),
    ["forward_type"] = "QUEUE",
    ["forward_value"] = tostring(queue_key or ""),
    ["forward_name"] = tostring(queue_forward_name or ""),
    ["is_vip"] = caller_is_vip_str
  }

  -- Add event-specific data
  if event_data then
    for key, value in pairs(event_data) do
      event_table[key] = tostring(value or "")
    end
  end

  -- Fire the event using sendEvent API
  freeswitch.consoleLog("notice", "Publishing custom event: " .. event_type .. "\n")

  -- Create event with proper headers
  local event = freeswitch.Event("CUSTOM", "callcenter::queue")

  -- Add all fields as headers
  for key, value in pairs(event_table) do
    event:addHeader(key, value)
  end

  -- Fire the event
  event:fire()

  freeswitch.consoleLog("notice", "Event fired to ESL: " .. event_type .. " with channel_uuid=[" .. tostring(channel_uuid) .. "] sip_call_id=[" .. tostring(sip_call_id) .. "]\n")
end

local function stamp_queue_bridge_vars(bridge_uuid, answered_epoch, agent_name, agent_extension, agent_display_name)
  if not bridge_uuid or bridge_uuid == "" or bridge_uuid == "unknown" then
    return
  end

  local api = freeswitch.API()
  local bridged_vars = {
    cc_queue_call = "true",
    cc_queue_id = tostring(queue_key or ""),
    cc_queue_name = tostring(queue_name or ""),
    cc_queue_exten = tostring(queue_exten or ""),
    cc_cause = "answered",
    cc_agent_bridged = "true",
    cc_queue_joined_epoch = tostring(current_epoch),
    cc_queue_answered_epoch = tostring(answered_epoch or "0"),
    cc_agent = tostring(agent_extension or ""),
    agent_extension = tostring(agent_extension or ""),
    agent_name = tostring(agent_display_name or "")
  }

  for key, value in pairs(bridged_vars) do
    api:executeString("uuid_setvar " .. bridge_uuid .. " " .. key .. " " .. value)
  end
end

local function resolve_agent_extension(agent)
  if not agent then
    return ""
  end

  local direct_extension = tostring(agent.extension or "")
  if direct_extension ~= "" then
    return direct_extension
  end

  local agent_name = tostring(agent.name or "")
  if agent_name ~= "" then
    local from_name = string.match(agent_name, "^([^@]+)") or agent_name
    from_name = string.gsub(from_name, "_web$", "")
    from_name = string.gsub(from_name, "_hw$", "")
    if from_name ~= "" then
      return from_name
    end
  end

  local agent_contact = tostring(agent.contact or "")
  if agent_contact ~= "" then
    local from_contact =
      string.match(agent_contact, "user/([^@]+)@")
      or string.match(agent_contact, "sip:([^@]+)@")
      or string.match(agent_contact, "^([^@]+)@")
      or ""

    from_contact = string.gsub(from_contact, "_web$", "")
    from_contact = string.gsub(from_contact, "_hw$", "")
    if from_contact ~= "" then
      return from_contact
    end
  end

  return ""
end

-- Function to call fs-callcenter API using HTTP
local function get_available_agents(queue, strategy)
  local url = "http://localhost:9006/api/callcenter/queues/" .. queue .. "/agents"
  local query_params = {}

  if strategy and strategy ~= "" then
    table.insert(query_params, "strategy=" .. urlencode(strategy))
  end
  if queue_call_uuid and queue_call_uuid ~= "" then
    table.insert(query_params, "call_uuid=" .. urlencode(queue_call_uuid))
  end
  if call_timeout and call_timeout > 0 then
    table.insert(query_params, "call_timeout=" .. urlencode(tostring(call_timeout)))
  end
  -- So the service can send a repeat caller back to whoever they spoke to
  -- last, when the queue asks for that.
  if caller_number and caller_number ~= "" and caller_number ~= "unknown" then
    table.insert(query_params, "caller=" .. urlencode(caller_number))
  end
  if selected_skill and selected_skill ~= "" then
    table.insert(query_params, "skill=" .. urlencode(selected_skill))
  end
  -- A return call stands where the original call stood; the picker needs
  -- the id to put it there.
  if callback_return and callback_id ~= "" then
    table.insert(query_params, "callback=" .. urlencode(callback_id))
  end
  if #query_params > 0 then
    url = url .. "?" .. table.concat(query_params, "&")
  end

  freeswitch.consoleLog("notice", "Querying fs-callcenter API: " .. url .. " (strategy=[" .. tostring(strategy) .. "] queue_call_uuid=[" .. tostring(queue_call_uuid or "") .. "] x_cid=[" .. tostring(sip_call_id or "") .. "])\n")

  -- Use the curl function from functions.lua which handles HTTP requests properly
  local response = curl(url)

  if not response or string.len(response) == 0 then
    freeswitch.consoleLog("err", "Empty response from fs-callcenter API\n")
    return nil
  end

  freeswitch.consoleLog("notice", "fs-callcenter response: " .. response .. "\n")

  -- Parse JSON response
  local ok, data = pcall(lunajson.decode, response)
  if not ok then
    freeswitch.consoleLog("err", "Failed to parse fs-callcenter response: " .. response .. "\n")
    return nil
  end

  -- The service also says what this queue should do when nobody picks up, and
  -- how long to wait. Both were saved by the product all along and ignored here:
  -- the wait was hardcoded to sixty seconds and the exit was never read, so a
  -- caller was hung up on whatever the queue had been set to do.
  if data.exit and data.exit.type and data.exit.value then
    queue_exit_destination = {
      type = tostring(data.exit.type),
      value = tostring(data.exit.value),
    }
  end
  local told_timeout = tonumber(data.queue_timeout)
  if told_timeout and told_timeout > 0 then
    queue_timeout = told_timeout
  end

  -- What the picker decided, on the channel for the call record. The last
  -- answer before an agent picks up (or the queue gives up) is what stays.
  -- The picker's own estimate for this caller, kept for the announcement.
  local told_wait = tonumber(data.estimated_wait_seconds)
  wait_estimate_seconds = told_wait
  callback_position = tonumber(data.position)
  -- Who is on duty at all, for "Hold callers when no one is on duty".
  agents_on_duty = tonumber(data.on_duty)
  if type(data.callback) == "table" then
    local before = tonumber(data.callback.wait_before) or 0
    if before > 0 and callback_wait_before == 0 then
      callback_wait_before = before
      session:setVariable("cc_callback_wait_before", tostring(before))
    end
  end
  route_polls = route_polls + 1
  local r = data.routing
  if type(r) == "table" then
    route_held = route_held + (tonumber(r.held) or 0)
    session:setVariable("cc_route_round", tostring(r.round or ""))
    session:setVariable("cc_route_rounds", tostring(r.rounds or ""))
    session:setVariable("cc_route_skills", type(r.skills) == "table" and table.concat(r.skills, "|") or "")
    session:setVariable("cc_route_caller_skill", type(r.caller) == "table" and table.concat(r.caller, "|") or "")
    session:setVariable("cc_route_bar", tostring(r.bar or ""))
    session:setVariable("cc_route_dropped", r.dropped and "true" or "false")
    session:setVariable("cc_route_waived", r.waived and "true" or "false")
    session:setVariable("cc_route_priority", tostring(r.priority or ""))
    -- Per-requirement rows (category, bar, state) for the call record. Encoded
    -- whole and capped by COUNT in cdr-ingest, never by string length: a cut
    -- JSON string is unparseable. pcall so a bad row cannot break routing.
    if type(r.rows) == "table" and #r.rows > 0 then
      local ok_rows, rows_json = pcall(lunajson.encode, r.rows)
      if ok_rows and type(rows_json) == "string" then
        session:setVariable("cc_route_rows", rows_json)
      end
    end
  end
  session:setVariable("cc_route_polls", tostring(route_polls))
  session:setVariable("cc_route_held", tostring(route_held))
  if data.reason then
    session:setVariable("cc_route_reason", string.sub(tostring(data.reason), 1, 200))
  end

  return data.agents or {}
end

-- Seconds the caller and the agent were actually joined. The switch stamps
-- bridge_epoch on the caller's channel when the legs join; the bridge app only
-- returns once they part, so "now minus then" is the talk time.
local function talk_seconds_now()
  -- cc_bridge_answer_epoch is stamped on this channel by cc_answer_stamp.lua
  -- the instant the agent answers. Preferred over bridge_epoch, which
  -- FreeSWITCH only writes while the channel is tearing down - by the time
  -- this is called it has been reliably empty, which is why every handled
  -- report carried talk=0s.
  local joined = tonumber(session:getVariable("cc_bridge_answer_epoch")) or 0
  if joined <= 0 then
    joined = tonumber(session:getVariable("bridge_epoch")) or 0
  end
  if joined <= 0 then
    -- Unknown, and it stays unknown. A guess here would quietly corrupt the
    -- ordering that "least talk time" depends on.
    return 0
  end
  local talk = os.time() - joined
  if talk < 0 then
    return 0
  end
  return talk
end

-- After an answered call: who took it, for how long, and from which number.
-- The only source of talk time the routing service has, and what lets it send
-- this caller back to the same person next time. A failure here is a log
-- line; the call is already over.
local function report_handled(agent_name, domain, queue_id)
  local extension = string.match(tostring(agent_name or ""), "^([^@]+)") or tostring(agent_name or "")
  extension = string.gsub(extension, "_web", "")
  extension = string.gsub(extension, "_hw", "")
  -- Ring-all cannot always tell who picked up; "unknown" is not a person.
  if extension == "" or extension == "unknown" then
    return
  end

  local talk = talk_seconds_now()
  local url = "http://localhost:9006/api/callcenter/agents/handled"
  local payload = lunajson.encode({
    ["extension"] = extension,
    ["domain"] = domain,
    ["queue_id"] = queue_id or "",
    ["talk_time_seconds"] = talk,
    ["caller_number"] = caller_number or "",
    ["callback_id"] = callback_id
  })

  local ok, err = pcall(curl, url, "POST", payload)
  if ok then
    freeswitch.consoleLog("notice", "Reported handled call: agent=[" .. extension .. "] talk=" .. talk .. "s caller=[" .. tostring(caller_number) .. "]\n")
  else
    freeswitch.consoleLog("warn", "Could not report the handled call for [" .. extension .. "]: " .. tostring(err) .. "\n")
  end
end

-- The dispositions that mean "rung, nobody picked up" (the same set the
-- dialer engine reads as no-answer). A busy or rejecting phone is not a miss.
local RING_ALL_NO_ANSWER = {
  NO_ANSWER = true, NO_USER_RESPONSE = true, ORIGINATOR_CANCEL = true,
  ALLOTTED_TIMEOUT = true, PROGRESS_TIMEOUT = true,
}

-- Function to record agent no-answer event
local function record_agent_no_answer(agent_name, domain, queue_id)
  -- Extract extension from agent_name (format: extension@domain)
  local extension = string.match(agent_name, "^([^@]+)")
  if not extension then
    extension = agent_name
  end

  -- Strip device suffixes
  extension = string.gsub(extension, "_web", "")
  extension = string.gsub(extension, "_hw", "")

  local url = "http://localhost:9006/api/callcenter/agents/no-answer"
  local payload = lunajson.encode({
    ["extension"] = extension,
    ["domain"] = domain,
    ["queue_id"] = queue_id or ""
  })

  freeswitch.consoleLog("notice", "Recording agent no-answer: " .. agent_name .. "\n")
  local response = curl(url, "POST", payload)
  freeswitch.consoleLog("notice", "No-answer recorded for [" .. agent_name .. "]\n")
end

-- Row #6 (10 Sep 2026): while a person's phone is ringing for this call they
-- must not be offered a call by another queue. The picker is told before the
-- ring (state Receiving, with the call uuid and the ring length) and again
-- when the ring ends without them answering (state Waiting). An answered
-- ring is cleared by the event manager's own on-call update. A failure here
-- is a log line; the ring goes ahead regardless.
local function post_agent_ring_state(agent, state, ring_seconds)
  local login = tostring((type(agent) == "table" and agent.name) or "")
  local extension = login:match("^([^@]+)") or ""
  extension = extension:gsub("_web$", ""):gsub("_hw$", "")
  local domain = login:match("@(.+)$") or tostring(queue_domain or "")
  if extension == "" or extension == "unknown" or domain == "" then
    return false
  end
  local payload = lunajson.encode({
    ["extension"] = extension,
    ["domain"] = domain,
    ["queue_id"] = tostring(queue_key or ""),
    ["state"] = tostring(state or ""),
    ["call_uuid"] = tostring(queue_call_uuid or ""),
    ["ring_seconds"] = tonumber(ring_seconds) or 0,
    ["source"] = "queue-script"
  })
  local ok, err = pcall(curl, "http://localhost:9006/api/callcenter/agents/state", "PUT", payload)
  if not ok then
    freeswitch.consoleLog("warn", "Could not tell the picker that [" .. login .. "] is " .. tostring(state) .. ": " .. tostring(err) .. "\n")
    return false
  end
  freeswitch.consoleLog("notice", "Agent ring state: [" .. login .. "] " .. tostring(state) .. " for " .. tostring(queue_call_uuid or "") .. "\n")
  return true
end

-- The handset logins registered for an extension, from the switch's own
-- registration table: "1000_p1", "1000_p2". A bare "user/1000@realm" leg in
-- an agent's contact must be replaced by one leg per handset, because the
-- directory's fan-out for the bare login is only honoured when that leg is
-- alone in the bridge; next to the browser leg it is dialled "no-block" and
-- cut to its first element, the bare login that no handset registers any
-- more (proved 9 Sep 2026: desk phones never rang on colleague calls).
-- Empty when nothing is registered; the caller then keeps the bare leg.
local function registered_handsets(ext, realm)
  local out = {}
  if not ext or ext == "" or not realm or realm == "" then
    return out
  end
  local ok, regs = pcall(function()
    return freeswitch.API():executeString("show registrations")
  end)
  if not ok or type(regs) ~= "string" then
    return out
  end
  local seen = {}
  for line in regs:gmatch("[^\r\n]+") do
    local user, user_realm = line:match("^([^,]+),([^,]+),")
    if user and user_realm == realm and user:match("^" .. ext .. "_p%d+$") and not seen[user] then
      seen[user] = true
      out[#out + 1] = user
    end
  end
  table.sort(out)
  return out
end

local function build_agent_dialstring(agent_contact, leg_timeout, agent_display_name, agent_extension, agent_ring_contact)
  if not agent_contact or agent_contact == "" then
    return ""
  end

  local contact = tostring(agent_contact)
  local bridge_forward_type = "QUEUE"
  local bridge_forward_value = tostring(queue_key or "")

  if string.upper(tostring(original_forward_type or "")) == "CAMPAIGN" then
    bridge_forward_type = tostring(original_forward_type)
    bridge_forward_value = tostring(original_forward_value or "")
  end

  -- api_on_answer fires on THIS agent's leg the moment they pick up, which is
  -- the only point at which the answer time can be captured: the queue script
  -- is blocked inside bridge() until the call ends. Arguments are literal, so
  -- nothing depends on FreeSWITCH expanding ${...} at the right moment.
  -- Domain from the agent's own contact rather than queue_domain: that comes
  -- from the X-Domain SIP header and is empty on some paths, and a call-start
  -- with no domain names nobody and is discarded.
  local answer_domain = string.match(contact, "@([^@/]+)$") or tostring(queue_domain or "")

  local answer_hook = string.format(
    "api_on_answer='luarun /etc/freeswitch/scripts/cc_answer_stamp.lua %s %s %s %s'",
    tostring(caller_uuid or ""),
    tostring(agent_extension or ""),
    answer_domain,
    tostring(bridge_forward_value or "")
  )

  local queue_headers = string.format(
    "sip_h_X-ForwardType=QUEUE,sip_h_X-ForwardValue=%s,leg_timeout=%d,%s",
    bridge_forward_value,
    leg_timeout,
    answer_hook
  )

  if bridge_forward_type ~= "QUEUE" then
    -- MCM_ANSWER_STAMP_ON_CAMPAIGN_LEGS (15 Sep 2026): keep the answer hook on
    -- campaign legs too. Without it the customer's channel never learns who
    -- answered or when until the bridge returns, which is after its hangup
    -- event has gone out: 29 talked calls were reported ABANDONED and no
    -- server-dialled call ever named its agent.
    queue_headers = string.format(
      "sip_h_X-ForwardType=%s,sip_h_X-ForwardValue=%s,leg_timeout=%d,%s",
      bridge_forward_type,
      bridge_forward_value,
      leg_timeout,
      answer_hook
    )
    -- Everything the campaign already put on the customer's leg, carried onto
    -- the agent's leg so the agent's screen knows which campaign, which lead
    -- and which contact this call is. Without X-CampaignNumberUuid a wrap-up
    -- note on a server-dialled call is saved against the campaign with a null
    -- lead, and the outcome controller never sees the leg at all.
    for _, h in ipairs({"X-CampaignUuid", "X-CampaignNumberUuid", "X-CampaignName",
                        "X-CampaignType", "X-ContactUuid", "X-ContactName",
                        "X-ContactNumber"}) do
      local v = session:getVariable("sip_h_" .. h)
      if v and v ~= "" then
        queue_headers = queue_headers .. ",sip_h_" .. h .. "=" .. v
      end
    end
  end

  -- Browser asks for live transcripts by X-cid; esl-manager keys the call on the caller leg's Call-ID.
  local transcript_cid = (sip_call_id ~= "" and sip_call_id) or tostring(session:getVariable("sip_call_id") or "")
  if transcript_cid ~= "" and not string.find(transcript_cid, "[,%s]") then
    queue_headers = queue_headers .. ",sip_h_X-cid=" .. transcript_cid
  end

  -- MCM_CAMPAIGN_CONNECT_15SEP: tell the agent's device to answer by itself when the
  -- campaign asked for it. The flag arrives on the customer's leg from
  -- esl-manager and the router copies it onto the channel as cc_auto_answer;
  -- before 15 Sep 2026 nothing read it and the agent's leg went out as a
  -- plain ringing INVITE, which cost a measured 3.80 s median between the
  -- phone ringing and it answering.
  --   X-AutoAnswer          the browser client; it has always looked for this
  --   X-AutoAnswerTimeout   the window, so the browser needs no HTTP fetch
  --   sip_auto_answer       FreeSWITCH's own, which emits
  --                         "Call-Info: <sip:host>;answer-after=0" for desk
  --                         phones. Untested on our handsets; harmless to a
  --                         phone that ignores it.
  local cc_auto_answer = string.lower(tostring(session:getVariable("cc_auto_answer") or ""))
  if cc_auto_answer == "true" or cc_auto_answer == "1" or cc_auto_answer == "yes" or cc_auto_answer == "on" then
    local window = tonumber(session:getVariable("cc_auto_answer_seconds")) or 2
    queue_headers = queue_headers
      .. ",sip_h_X-AutoAnswer=true"
      .. ",sip_h_X-AutoAnswerTimeout=" .. tostring(math.floor(window))
      .. ",sip_auto_answer=true"
  end

  if agent_extension and agent_extension ~= "" then
    local normalized_extension = tostring(agent_extension)
    queue_headers = queue_headers
      .. ",cc_agent=" .. normalized_extension
      .. ",agent_extension=" .. normalized_extension
  end

  -- Add agent display name as both a regular channel variable and SIP header
  -- so ESL bridge events can resolve it from variable_agent_name.
  if agent_display_name and agent_display_name ~= "" then
    queue_headers = queue_headers
      .. ",agent_name=" .. agent_display_name
  end

  if string.sub(contact, 1, 1) == "[" or string.sub(contact, 1, 1) == "{" then
    return contact, {}
  end

  -- An agent's contact may name more than one endpoint, comma separated:
  -- the browser (1000_web) and the desk phone (1000). "[vars]a,b" would put
  -- the queue headers on the first leg only, so each leg gets its own copy
  -- and the desk phone leg carries the same cc_agent / X-ForwardType the
  -- call records and the agent screen read.
  -- A desk phone speaks G.711 (and sometimes opus). A browser caller already
  -- on opus would otherwise be passed through as opus-only and the phone
  -- answers 488. Browser legs (_web) keep the plain header block.
  -- rtp_secure_media=optional: offer SRTP to the handset, accept plain from
  -- one that cannot (the switch never offers it on its own).
  local function decorate(list)
    local out = {}
    for _, leg in ipairs(list) do
      if leg ~= "" then
        local hdrs = queue_headers
        if not (cc_agent_leg and cc_agent_leg.is_browser_leg(leg)) and not leg:find("_web@", 1, true) then
          hdrs = "absolute_codec_string=^^:PCMA:PCMU:opus,rtp_secure_media=optional," .. queue_headers
        end
        out[#out + 1] = string.format("[%s]%s", hdrs, leg)
      end
    end
    return table.concat(out, ","), out
  end

  local wanted = {}
  -- The same legs, but with EVERY registered contact of each browser login.
  -- Used only when the targeted tab fails before it could ring: a cached
  -- registration whose WebSocket has gone (12 Sep 2026, cc_agent_leg_fallback).
  local wanted_all = {}
  local narrowed = false
  for leg in string.gmatch(contact, "[^,]+") do
    leg = leg:gsub("^%s+", ""):gsub("%s+$", "")
    local bare_ext, bare_realm = leg:match("^user/(%d+)@([^@/]+)$")
    -- A browser or app login (1000_web, 1000_mobile): one leg per registered
    -- tab, or only the tab that joined when the picker names it. Handset
    -- logins (1000_p1) never match this pattern and keep their own path.
    local app_login, app_realm = leg:match("^user/(%d+_%a+)@([^@/]+)$")
    if cc_agent_leg and app_login then
      local urls, mode, all_urls = cc_agent_leg.browser_legs(app_login, app_realm, function(cmd)
        return freeswitch.API():executeString(cmd)
      end, agent_ring_contact)
      all_urls = all_urls or {}
      freeswitch.consoleLog("notice", "Browser legs for [" .. app_login .. "@" .. app_realm .. "]: " .. tostring(mode) .. " (" .. #urls .. " leg(s))\n")
      if #urls > 0 then
        for _, url in ipairs(urls) do
          wanted[#wanted + 1] = url
        end
      else
        wanted[#wanted + 1] = leg
      end
      if #all_urls > #urls then
        narrowed = true
        for _, url in ipairs(all_urls) do
          wanted_all[#wanted_all + 1] = url
        end
      elseif #urls > 0 then
        for _, url in ipairs(urls) do
          wanted_all[#wanted_all + 1] = url
        end
      else
        wanted_all[#wanted_all + 1] = leg
      end
    elseif bare_ext then
      local handsets = registered_handsets(bare_ext, bare_realm)
      if #handsets > 0 then
        for _, login in ipairs(handsets) do
          wanted[#wanted + 1] = "user/" .. login .. "@" .. bare_realm
          wanted_all[#wanted_all + 1] = "user/" .. login .. "@" .. bare_realm
        end
      else
        wanted[#wanted + 1] = leg
        wanted_all[#wanted_all + 1] = leg
      end
    elseif leg ~= "" then
      wanted[#wanted + 1] = leg
      wanted_all[#wanted_all + 1] = leg
    end
  end
  local dialstring, legs = decorate(wanted)
  if #legs == 0 then
    return string.format("[%s]%s", queue_headers, contact), { contact }
  end
  if not narrowed then
    return dialstring, wanted
  end
  local fallback_dialstring = decorate(wanted_all)
  return dialstring, wanted, fallback_dialstring, wanted_all
end

local function execute_bridge_attempt(dialstring, bridge_timeout)
  if not dialstring or dialstring == "" then
    freeswitch.consoleLog("err", "Skipping bridge attempt because dialstring is empty\n")
    return nil
  end

  session:execute("unset", "sip_h_X-Outbound")
  return dial_string(dialstring, bridge_timeout or call_timeout)
end

local wait_media_active = false
local wait_media_last_started = 0
local wait_media_refresh_interval = tonumber(session:getVariable("cc_waiting_media_refresh")) or 3
local wait_media_silence_ms = tonumber(session:getVariable("cc_waiting_media_silence_ms")) or 500
local agent_lookup_jitter_max_ms = tonumber(session:getVariable("cc_agent_lookup_jitter_ms")) or 120

-- "You are caller number N." On only when the dialplan says this queue wants
-- it. The line is counted in mod_hash so every caller in the queue shares one
-- list; see the header of patch_position_announce.py for the whole design.
local announce_position = (session:getVariable("cc_announce_position") or "") == "1"
local announce_interval = tonumber(session:getVariable("cc_announce_interval")) or 60
if announce_interval < 30 then announce_interval = 30 end
-- The first announcement comes this long after the caller starts waiting: the
-- welcome has only just finished, and a number spoken over it is lost.
local announce_first_after = 10
local announce_last_played = 0
-- "The estimated hold time is N minutes." On only when the dialplan says
-- this queue wants it. The number itself comes from the agent picker, which
-- is the only thing that knows the line, the people on duty and how long
-- this queue's calls take.
local announce_wait = (session:getVariable("cc_announce_wait") or "") == "1"
wait_estimate_seconds = nil -- declared near the top; see patch_lua_callback_offer.py
local wait_announce_last_played = 0
local wait_sounds = "/etc/freeswitch/sounds/en/us/callie/"
local wait_max_minutes = 30
local position_realm = "queue_line_" .. queue_key
local position_joined = os.time()
local position_sounds = "/etc/freeswitch/sounds/mcm/queue/"
local position_max_spoken = 100
local in_line = false

local function join_line()
  if not announce_position or in_line then return end
  local api = freeswitch.API()
  api:executeString(string.format("hash insert/%s/%s/%d", position_realm, caller_uuid, position_joined))
  in_line = true
end

local function leave_line()
  if not announce_position or not in_line then return end
  local api = freeswitch.API()
  api:executeString(string.format("hash delete/%s/%s", position_realm, caller_uuid))
  in_line = false
end

-- One more than the number of callers who joined this queue's line before us.
-- Entries older than the queue timeout are leftovers from a script that never
-- got to clean up, so they are dropped rather than counted.
local function line_position()
  local api = freeswitch.API()
  local dump = api:executeString("hash_dump db " .. position_realm) or ""
  local prefix = "D/" .. position_realm .. "_"
  local now = os.time()
  local stale_after = queue_timeout + 60
  local ahead = 0
  for line in string.gmatch(dump, "[^\r\n]+") do
    if string.sub(line, 1, #prefix) == prefix then
      local key, value = string.match(string.sub(line, #prefix + 1), "^([^/]+)/(.*)$")
      local joined = tonumber(value)
      if key and joined and key ~= caller_uuid then
        if (now - joined) > stale_after then
          api:executeString(string.format("hash delete/%s/%s", position_realm, key))
        elseif joined < position_joined or (joined == position_joined and key < caller_uuid) then
          ahead = ahead + 1
        end
      end
    end
  end
  return ahead + 1
end

local function position_media(position)
  if position <= 1 then
    return position_sounds .. "position-next.wav"
  end
  if position > position_max_spoken then
    return position_sounds .. "position-many.wav"
  end
  return string.format("file_string://%sposition-intro.wav!%sdigits/%d.wav!%sposition-outro.wav",
    position_sounds, position_sounds, position, position_sounds)
end

local function trim(value)
  if value == nil then
    return ""
  end

  return tostring(value):gsub("^%s+", ""):gsub("%s+$", "")
end
 

local function normalize_strategy(value)
  local normalized = string.lower(trim(value))
  normalized = string.gsub(normalized, "_", "-")
  normalized = string.gsub(normalized, "%s+", "-")

  if normalized == "" or normalized == "linear" or normalized == "call-linear" or normalized == "sequentially-by-agent-order" then
    return "top-down"
  end
  if normalized == "ringall" then
    return "ring-all"
  end
  if normalized == "longest-idle" then
    return "longest-idle-agent"
  end
  if normalized == "least-talk-time" or normalized == "least-talk" then
    return "agent-with-least-talk-time"
  end
  if normalized == "fewest-calls" or normalized == "fewest-call" then
    return "agent-with-fewest-calls"
  end
  return normalized
end

ring_strategy = normalize_strategy(ring_strategy)

local function compute_lookup_jitter_ms()
  if agent_lookup_jitter_max_ms <= 0 then
    return 0
  end

  local source = tostring(queue_call_uuid or caller_uuid or channel_uuid or "")
  if source == "" then
    return 0
  end

  local hash = 0
  for index = 1, string.len(source) do
    hash = (hash + (string.byte(source, index) * index)) % (agent_lookup_jitter_max_ms + 1)
  end

  return hash
end

local function apply_initial_agent_lookup_jitter()
  local jitter_ms = compute_lookup_jitter_ms()
  if jitter_ms <= 0 or not session:ready() then
    return
  end

  freeswitch.consoleLog("notice", "Applying queue lookup jitter of [" .. tostring(jitter_ms) .. "] ms for call_uuid=[" .. tostring(queue_call_uuid or "") .. "] queue=[" .. tostring(queue_key or "") .. "]\n")
  session:execute("sleep", tostring(jitter_ms))
end

-- How long each member's own phone rings, as the router read it from their
-- Call Rules (cc_member_ring=ext:sec,ext:sec). Empty when the router could
-- not say; then only the queue's own numbers apply. The queue's per-attempt
-- limit (cc_call_timeout) counts only when the dialplan actually set it: the
-- 45 s the script falls back to is a default, not a setting.
local member_ring_seconds = {}
for ext, secs in string.gmatch(tostring(session:getVariable("cc_member_ring") or ""), "([^:,]+):(%d+)") do
  member_ring_seconds[ext] = tonumber(secs)
end
local queue_attempt_limit = tonumber(session:getVariable("cc_call_timeout")) or 0
local LEG_TIMEOUT_MIN = 5

local function resolve_agent_timeout(agent)
  -- The campaign's ring time is the truth for its own calls.
  if campaign_caller then
    return call_timeout
  end
  -- The shortest of: the queue's ring time for this member, the person's own
  -- ring time, and the queue's per-attempt limit. Nothing set anywhere: the
  -- 45 s (or whatever call_timeout is) exactly as before.
  local shortest = nil
  local function consider(seconds)
    seconds = tonumber(seconds)
    if seconds and seconds > 0 and (shortest == nil or seconds < shortest) then
      shortest = seconds
    end
  end
  if agent and agent.user_detail then
    consider(agent.user_detail.timeout)
  end
  local ext = resolve_agent_extension(agent)
  if ext ~= "" then
    consider(member_ring_seconds[ext])
  end
  consider(queue_attempt_limit)
  if shortest == nil then
    return call_timeout
  end
  if shortest < LEG_TIMEOUT_MIN then
    shortest = LEG_TIMEOUT_MIN
  end
  return shortest
end

local function queue_wait_media_playback()
  if waiting_media == "" or not session:ready() then
    return
  end

  local api = freeswitch.API()
  local padded_waiting_media = string.format(
    "file_string://silence_stream://%d!%s!silence_stream://%d",
    wait_media_silence_ms,
    waiting_media,
    wait_media_silence_ms
  )
  -- Displace, NOT `uuid_broadcast ... playback::`.
  --
  -- A broadcast playback is queued onto the caller's own session and executed
  -- inline, to completion. The script's next `sleep` therefore did not return
  -- after its own timeout - it returned when the audio file ended. With a
  -- short "please hold" clip that only looked like a few seconds of delay;
  -- with a real hold-music file (minutes long) the queue handler never
  -- reached its dial loop, so no agent was ever rung and every caller was
  -- recorded as CALLER_ABANDONED. Do not put `uuid_broadcast` back here.
  --
  -- `uuid_displace` mixes the file into the channel and returns immediately,
  -- so the lead-in wait, the agent poll and the queue timeout all keep their
  -- own timing. Re-arming while a displace is already running is refused by
  -- the switch, which is what `refresh_wait_media` wants: a no-op while the
  -- audio plays, a restart once it has ended.
  local response = api:executeString(string.format("uuid_displace %s start %s", caller_uuid, padded_waiting_media))
  wait_media_last_started = os.time()
  freeswitch.consoleLog("notice", "Started queue wait media for [" .. caller_uuid .. "] file=[" .. padded_waiting_media .. "] response=[" .. tostring(response) .. "]\n")
end

local function is_blocking_wait_media(media)
  local normalized = string.lower(tostring(media or ""))
  return string.find(normalized, "local_stream://", 1, true) == 1
end

local function start_wait_media()
  join_line()
  if wait_media_active or not session:ready() then
    return
  end

  session:setVariable("ringback", ringback_tone)
  wait_media_active = true
  if waiting_media ~= "" and not is_blocking_wait_media(waiting_media) then
    queue_wait_media_playback()
  elseif is_blocking_wait_media(waiting_media) then
    freeswitch.consoleLog("notice", "Queue waiting media [" .. waiting_media .. "] is a blocking stream source, skipping active playback and relying on polling/ringback only for [" .. caller_uuid .. "]\n")
  else
    freeswitch.consoleLog("notice", "Queue waiting media is empty for [" .. caller_uuid .. "], relying on ringback only\n")
  end
end

-- "You are still in the queue", on a timer. Played over the hold audio and then
-- the hold audio is held off for one refresh, so the two do not talk over each
-- other.
local function play_repeat_media()
  if repeat_media == "" or repeat_interval <= 0 or not session:ready() then
    return
  end

  local now = os.time()
  if repeat_last_played == 0 then
    -- Start the clock on the first poll rather than announcing the moment
    -- somebody arrives: they have only just heard the greeting.
    repeat_last_played = now
    return
  end

  if (now - repeat_last_played) < repeat_interval then
    return
  end

  local api = freeswitch.API()
  -- Clear the hold audio first. It is mixed into the channel by
  -- `uuid_displace`, and a displaced file replaces anything else being
  -- written to the channel - so without this the caller hears music instead
  -- of the announcement. `wait_media_last_started` is set just below, which
  -- holds the hold audio off for one refresh so the two do not talk over
  -- each other.
  api:executeString(string.format("uuid_displace %s stop", caller_uuid))
  api:executeString(string.format("uuid_broadcast %s playback::%s aleg", caller_uuid, repeat_media))
  repeat_last_played = now
  wait_media_last_started = now
  freeswitch.consoleLog("notice", "Played the repeating message for [" .. caller_uuid .. "] (every " .. repeat_interval .. "s)\n")
end

-- "You are caller number N", on its own timer. Skipped on a poll where the
-- repeating message has just played, so the caller is never told two things at
-- once. Any failure here is silence, never a dropped call.
local function play_position()
  if not announce_position or not in_line or not session:ready() then
    return
  end

  local now = os.time()
  if announce_last_played == 0 then
    announce_last_played = now - announce_interval + announce_first_after
    return
  end
  if (now - announce_last_played) < announce_interval then
    return
  end
  if repeat_last_played == now then
    return
  end

  local ok, position = pcall(line_position)
  if not ok or not position then
    freeswitch.consoleLog("warn", "Could not count the queue line for [" .. caller_uuid .. "]: " .. tostring(position) .. "\n")
    announce_last_played = now
    return
  end

  local api = freeswitch.API()
  -- Clear the hold audio first. It is mixed into the channel by
  -- `uuid_displace`, and a displaced file replaces anything else being
  -- written to the channel - so without this the caller hears music instead
  -- of the announcement. `wait_media_last_started` is set just below, which
  -- holds the hold audio off for one refresh so the two do not talk over
  -- each other.
  api:executeString(string.format("uuid_displace %s stop", caller_uuid))
  api:executeString(string.format("uuid_broadcast %s playback::%s aleg", caller_uuid, position_media(position)))
  announce_last_played = now
  wait_media_last_started = now
  freeswitch.consoleLog("notice", "Told caller [" .. caller_uuid .. "] they are number " .. position .. " in queue [" .. queue_key .. "]\n")
end

-- "The estimated hold time is N minutes", on its own timer. Silence whenever
-- the number would be a guess: unknown, zero, or beyond half an hour.
local function play_wait_estimate()
  if not announce_wait or not session:ready() then
    return
  end

  local seconds = tonumber(wait_estimate_seconds)
  if not seconds or seconds <= 0 then
    return
  end

  local minutes = math.floor((seconds + 59) / 60)
  if minutes < 1 then minutes = 1 end
  if minutes > wait_max_minutes then
    return
  end

  local now = os.time()
  if wait_announce_last_played == 0 then
    wait_announce_last_played = now - announce_interval + announce_first_after
    return
  end
  if (now - wait_announce_last_played) < announce_interval then
    return
  end
  -- One thing at a time: never on top of the repeating message or the position.
  if repeat_last_played == now or announce_last_played == now then
    return
  end

  local minute_file = (minutes == 1) and "time/8000/minute.wav" or "time/8000/minutes.wav"
  local media = string.format("file_string://%sivr/8000/ivr-estimated_hold_time.wav!%sdigits/%d.wav!%s%s",
    wait_sounds, position_sounds, minutes, wait_sounds, minute_file)

  local api = freeswitch.API()
  -- Same reason as the position announcement: the hold audio is displaced into
  -- the channel and would otherwise play over this.
  api:executeString(string.format("uuid_displace %s stop", caller_uuid))
  api:executeString(string.format("uuid_broadcast %s playback::%s aleg", caller_uuid, media))
  wait_announce_last_played = now
  wait_media_last_started = now
  freeswitch.consoleLog("notice", "Told caller [" .. caller_uuid .. "] the wait is about " .. minutes .. " minute(s) in queue [" .. queue_key .. "]\n")
end

-- In-queue callback ---------------------------------------------------------

local function callback_file_exists(path)
  local f = io.open(path, "rb")
  if f then
    f:close()
    return true
  end
  return false
end

local function callback_join_media(parts)
  if #parts == 1 then
    return parts[1]
  end
  return "file_string://" .. table.concat(parts, "!")
end

local function callback_key_media(key)
  if key == "*" then return callback_sounds .. "digits/8000/star.wav" end
  if key == "#" then return callback_sounds .. "digits/8000/pound.wav" end
  return callback_sounds .. "digits/8000/" .. key .. ".wav"
end

local function callback_digits_media(number)
  local parts = {}
  for d in tostring(number or ""):gmatch("%d") do
    parts[#parts + 1] = callback_sounds .. "digits/8000/" .. d .. ".wav"
  end
  return parts
end

-- The number they called from, digits only, or nil when it cannot be rung:
-- withheld, unknown, or not a telephone number's worth of digits.
local function callback_number_usable(number)
  local text = string.lower(tostring(number or ""))
  if text == "" or text == "unknown" or text:find("anonymous", 1, true)
     or text:find("restricted", 1, true) or text:find("private", 1, true) then
    return nil
  end
  local digits = text:gsub("%D", "")
  if #digits < 7 or #digits > 15 then
    return nil
  end
  return digits
end

-- "... press 1 for yes, 2 for no". "" when nothing was pressed in two tries.
local function callback_ask_yes_no(parts)
  parts[#parts + 1] = callback_sounds .. "ivr/8000/ivr-one_yes_two_no.wav"
  return tostring(session:playAndGetDigits(1, 1, 2, 5000, "", callback_join_media(parts), "", "[12]") or "")
end

-- A number typed on the keypad, read back and confirmed. nil after three tries.
local function callback_ask_number()
  for _ = 1, 3 do
    if not session:ready() then return nil end
    local entered = tostring(session:playAndGetDigits(7, 15, 1, 10000, "#",
      callback_join_media({ callback_sounds .. "ivr/8000/ivr-please_enter_the_number_where_we_can_reach_you.wav",
                            callback_sounds .. "ivr/8000/ivr-followed_by_pound.wav" }), "", "\\d+") or "")
    entered = entered:gsub("%D", "")
    if #entered >= 7 then
      local parts = { callback_sounds .. "ivr/8000/ivr-you_entered.wav" }
      for _, p in ipairs(callback_digits_media(entered)) do parts[#parts + 1] = p end
      if callback_ask_yes_no(parts) == "1" then
        return entered
      end
    else
      session:execute("playback", callback_sounds .. "ivr/8000/ivr-that_was_an_invalid_entry.wav")
    end
  end
  return nil
end

local function callback_condition_holds()
  if not callback_offer or callback_taken then return false end
  local ahead = (callback_position or 1) - 1
  if callback_after_callers > 0 and ahead > callback_after_callers then return true end
  if callback_after_seconds > 0 then
    local waited = os.time() - current_epoch
    local estimate = tonumber(wait_estimate_seconds) or 0
    if waited >= callback_after_seconds or estimate >= callback_after_seconds then return true end
  end
  return false
end

-- The caller pressed the key: settle the number, tell the picker, thank
-- them and hang up. Every failure leaves them exactly where they were.
local function take_callback()
  if callback_taken or not session:ready() then return false end
  local api = freeswitch.API()
  api:executeString(string.format("uuid_displace %s stop", caller_uuid))
  local number = callback_number_usable(caller_number)
  if number and callback_confirm then
    local parts = { callback_sounds .. "ivr/8000/ivr-would_you_like_to_receive_a_call_at_this_number.wav" }
    for _, p in ipairs(callback_digits_media(number)) do parts[#parts + 1] = p end
    local answer = callback_ask_yes_no(parts)
    if answer == "2" then
      number = callback_ask_number()
    elseif answer ~= "1" then
      number = nil
    end
  elseif not number then
    number = callback_ask_number()
  end
  if not number or not session:ready() then
    freeswitch.consoleLog("notice", "Callback not taken for [" .. caller_uuid .. "]: no number confirmed; back to holding\n")
    if session:ready() then
      session:execute("playback", callback_sounds .. "ivr/8000/ivr-to_wait_stay_on_the_line.wav")
    end
    wait_media_last_started = 0
    return false
  end

  local waited = os.time() - current_epoch
  local payload = lunajson.encode({
    ["call_uuid"] = queue_call_uuid,
    ["number"] = number,
    ["caller_name"] = caller_name or "",
    ["caller_number"] = caller_number or "",
    ["domain"] = queue_domain or "",
    ["company_uuid"] = session:getVariable("company_uuid") or "",
    ["queue_name"] = queue_name or "",
    ["queue_exten"] = queue_exten or "",
    ["did"] = queue_did_number or "",
    ["position"] = callback_position or 0,
    ["waited"] = waited,
    ["skills"] = selected_skill or "",
  })
  local ok, response = pcall(curl, "http://localhost:9006/api/callcenter/queues/" .. queue_key .. "/callbacks", "POST", payload)
  local reply = nil
  if ok and response and response ~= "" then
    local parsed, data = pcall(lunajson.decode, response)
    if parsed and type(data) == "table" and data.ok == true then
      reply = data
    end
  end
  if not reply then
    freeswitch.consoleLog("warn", "Callback not recorded for [" .. caller_uuid .. "]: " .. tostring(response) .. "; back to holding\n")
    if session:ready() then
      session:execute("playback", callback_join_media({ callback_sounds .. "ivr/8000/ivr-im_sorry.wav",
                                                        callback_sounds .. "ivr/8000/ivr-to_wait_stay_on_the_line.wav" }))
    end
    wait_media_last_started = 0
    return false
  end

  callback_taken = true
  local id = tostring(reply.id or "")
  local position = tostring(reply.position or callback_position or "")
  session:setVariable("cc_callback_requested", "true")
  session:setVariable("cc_callback_id", id)
  session:setVariable("cc_callback_number", number)
  session:setVariable("cc_callback_position", position)
  session:setVariable("cc_callback_waited", tostring(waited))
  session:setVariable("cc_cause", "callback")
  publish_event("member-queue-end", {
    cause = "callback", callback_id = id, number = number,
    wait_time = tostring(waited), position = position,
  })
  freeswitch.consoleLog("notice", "Callback [" .. id .. "] taken for [" .. caller_uuid .. "], number ending "
    .. string.sub(number, -4) .. ", after " .. waited .. "s at position " .. position .. " in queue [" .. queue_key .. "]\n")
  if session:ready() then
    session:execute("playback", callback_join_media({ callback_sounds .. "ivr/8000/ivr-thank_you.wav",
                                                      callback_sounds .. "ivr/8000/ivr-we_will_return_your_call_at_this_number.wav",
                                                      callback_sounds .. "voicemail/8000/vm-goodbye.wav" }))
    session:hangup("NORMAL_CLEARING")
  end
  return true
end

-- "If you would like us to call you back, press N", on the announcement
-- clock, once the queue's condition holds. A key pressed during the offer
-- itself counts, which is why this plays inline rather than as a broadcast.
local function play_callback_offer()
  if not callback_offer or callback_taken or not session:ready() then return end
  if not callback_condition_holds() then return end
  local now = os.time()
  if callback_offer_last_played == 0 then
    callback_offer_last_played = now - announce_interval + announce_first_after
    return
  end
  if (now - callback_offer_last_played) < announce_interval then return end
  if repeat_last_played == now or announce_last_played == now or wait_announce_last_played == now then return end

  local media = callback_custom_offer
  if not callback_file_exists(media) then
    media = callback_join_media({ callback_sounds .. "ivr/8000/ivr-if_you_would_like_us_to_call_back.wav",
                                  callback_key_media(callback_key) })
  end
  local api = freeswitch.API()
  api:executeString(string.format("uuid_displace %s stop", caller_uuid))
  callback_offer_last_played = now
  callback_offered = true
  wait_media_last_started = now
  local pressed = tostring(session:playAndGetDigits(0, 1, 1, 2000, "", media, "", "[0-9*#]") or "")
  freeswitch.consoleLog("notice", "Offered caller [" .. caller_uuid .. "] a callback on key " .. callback_key
    .. " in queue [" .. queue_key .. "]; pressed [" .. pressed .. "]\n")
  if pressed == callback_key then
    take_callback()
  end
end

local function refresh_wait_media()
  -- Before the early returns below: the repeating message is its own recording
  -- on its own timer, and must still play when the hold audio is a blocking
  -- stream or absent entirely.
  play_repeat_media()
  play_position()
  play_wait_estimate()
  play_callback_offer()

  if not wait_media_active or waiting_media == "" or not session:ready() or is_blocking_wait_media(waiting_media) then
    return
  end

  if (os.time() - wait_media_last_started) >= wait_media_refresh_interval then
    queue_wait_media_playback()
  end
end

local function queue_wait_tick(ms)
  if callback_offered and not callback_taken and session:ready() then
    local pressed = tostring(session:getDigits(1, "", ms) or "")
    if pressed == callback_key then
      take_callback()
    end
  else
    session:execute("sleep", tostring(ms))
  end
  if callback_taken then
    return true
  end
  refresh_wait_media()
  return callback_taken
end

local function stop_wait_media()
  leave_line()
  -- Stopping the displace happens BEFORE the `wait_media_active` check on
  -- purpose. This runs immediately before every bridge attempt, and hold
  -- music left mixing into the channel would be played over the agent once
  -- they answered. Stopping audio that is not running is a harmless -ERR;
  -- failing to stop it is a broken call.
  local api = freeswitch.API()
  api:executeString(string.format("uuid_displace %s stop", caller_uuid))
  if not wait_media_active then
    return
  end
  local response = api:executeString(string.format("uuid_break %s all", caller_uuid))
  wait_media_active = false
  wait_media_last_started = 0
  freeswitch.consoleLog("notice", "Queue wait media state cleared for [" .. caller_uuid .. "] response=[" .. tostring(response) .. "]\n")
end

local function is_session_answered()
  local ok, answered = pcall(function() return session:answered() end)
  if ok and answered then
    return true
  end

  local answer_state = string.lower(tostring(session:getVariable("Answer-State") or session:getVariable("answer_state") or ""))
  local channel_call_state = string.upper(tostring(session:getVariable("Channel-Call-State") or session:getVariable("channel_call_state") or ""))

  return answer_state == "answered" or channel_call_state == "ACTIVE"
end

local function ensure_answered_for_queue()
  if not session:ready() then
    return false
  end

  if not is_session_answered() then
    freeswitch.consoleLog("notice", "Queue A-leg not answered yet, answering before queue attempts for [" .. caller_uuid .. "]\n")
    session:answer()
  end

  return session:ready()
end

local function prime_waiting_media_before_first_attempt()
  if not ensure_answered_for_queue() then
    return false
  end

  start_wait_media()

  local initial_waiting_media_ms = tonumber(session:getVariable("cc_initial_waiting_media_ms")) or 1200
  if initial_waiting_media_ms > 0 and session:ready() then
    session:execute("sleep", tostring(initial_waiting_media_ms))
  end

  refresh_wait_media()
  return session:ready()
end

-- Function to bridge call to single agent
local function bridge_to_agent(agent, queue_domain)
  -- Agent is now an object with {name, contact, user_detail} 
  -- originate_timeout: time to wait for answer (in seconds)
  -- leg_timeout: max duration of the leg (in seconds)
  local attempt_timeout = resolve_agent_timeout(agent)
  local leg_timeout = attempt_timeout
  -- Extract display name from user_detail if available, otherwise use agent name
  local first_name = ""
  local last_name = ""
  local name = ""
    if agent and agent.user_detail then
        first_name = agent.user_detail.first_name or ""
        last_name = agent.user_detail.last_name or ""
        name = agent.user_detail.name or ""
    end
  
  local display_name = (first_name .. " " .. last_name):gsub("^%s+", ""):gsub("%s+$", "")

  if display_name == "" then
      display_name = tostring(name or ""):gsub("^%s+", ""):gsub("%s+$", "")
  end

  local agent_extension = resolve_agent_extension(agent)
  local dialstring, _rung_legs, fallback_dialstring, fallback_legs =
    build_agent_dialstring(agent.contact, leg_timeout, display_name, agent_extension, agent.ring_contact)

  freeswitch.consoleLog("notice", "Bridging to agent [" .. agent.name .. "] and [" .. agent_extension .. "] (display: [" .. display_name .. "]) with contact [" .. dialstring .. "]\n")
  session:setVariable("cc_agent", agent_extension)
  session:setVariable("agent_extension", agent_extension)
  session:setVariable("agent_name", display_name)  -- Store display name for bridge event
  session:setVariable("call_timeout", tostring(attempt_timeout))
  session:setVariable("continue_on_fail", "true")

  post_agent_ring_state(agent, "Receiving", attempt_timeout)

  -- Publish agent assignment event with both agent name and display name
  publish_event("member-offered", {
    agent_name = display_name,
    agent_extension = agent_extension, 
    strategy = ring_strategy
  })

  -- Execute bridge
  local attempt_started = os.time()
  local dialstatus = execute_bridge_attempt(dialstring, attempt_timeout)

  local disposition = session:getVariable("originate_disposition")
  local bridge_cause = session:getVariable("BRIDGE_HANGUP_CAUSE") or session:getVariable("last_bridge_result") or "UNKNOWN"
  -- cc_agent_leg_fallback_cause: the cause of an agent leg that died before it could ring arrives
  -- in originate_disposition; BRIDGE_HANGUP_CAUSE is "UNKNOWN" in that case, so
  -- asking should_fallback with it always answered no and the fallback added on
  -- 12 Sep never ran (proven live 12 Sep 13:44-13:47). Prefer the disposition.
  local failure_cause = bridge_cause
  if disposition and disposition ~= "" and disposition ~= "UNKNOWN" then
    failure_cause = disposition
  end

  -- cc_agent_leg_fallback: the tab that joined can lose its WebSocket while
  -- the switch still holds its registration. The INVITE then dies at the edge
  -- in about a millisecond and the customer is dropped with nobody rung. When
  -- the dial comes back at once with such a cause, ring every contact this
  -- person still has, for the time the failed attempt did not use.
  local fallback_reason = nil
  if not dialstring or dialstring == "" then
    fallback_reason = "EMPTY_DIALSTRING"
  elseif cc_agent_leg and cc_agent_leg.should_fallback then
    if cc_agent_leg.should_fallback(failure_cause, os.time() - attempt_started) then
      fallback_reason = tostring(failure_cause)
    end
  end
  if fallback_reason and fallback_dialstring and fallback_dialstring ~= "" and session:ready() then
    freeswitch.consoleLog("warning", "Agent leg fallback for [" .. tostring(display_name) .. " / ext " .. tostring(agent_extension)
      .. "]: the tab that joined did not ring (" .. fallback_reason .. "); ringing all "
      .. tostring(#(fallback_legs or {})) .. " registered contact(s)\n")
    session:setVariable("cc_agent_leg_fallback", fallback_reason)
    local remaining = attempt_timeout - (os.time() - attempt_started)
    if remaining < 1 then remaining = 1 end
    dialstatus = execute_bridge_attempt(fallback_dialstring, remaining)
    disposition = session:getVariable("originate_disposition")
    bridge_cause = session:getVariable("BRIDGE_HANGUP_CAUSE") or session:getVariable("last_bridge_result") or "UNKNOWN"
  end

  local bridge_status = session:getVariable("bridge_to_hangup_cause") or session:getVariable("originate_cause") or "UNKNOWN"

  -- Log all bridge-related variables for debugging
  freeswitch.consoleLog("notice", "BRIDGE_ATTEMPT: agent=[" .. agent.name .. "]\n")
  freeswitch.consoleLog("notice", "  originate_disposition=[" .. tostring(disposition) .. "]\n")
  freeswitch.consoleLog("notice", "  BRIDGE_HANGUP_CAUSE=[" .. tostring(bridge_cause) .. "]\n")
  freeswitch.consoleLog("notice", "  bridge_to_hangup_cause=[" .. tostring(bridge_status) .. "]\n")

  -- Check if bridge was successful: if we got past the bridge execute, it likely succeeded
  -- Bridge fails only on specific failure causes
  local bridge_succeeded = false

  if bridge_cause == "SUCCESS" or bridge_cause == "NORMAL_CLEARING" then
    bridge_succeeded = true
  elseif bridge_cause == "NONE" or bridge_cause == "UNKNOWN" then
    -- If hangup cause is NONE or UNKNOWN, check if call duration > 0 (call was connected)
    local call_duration = tonumber(session:getVariable("call_duration")) or 0
    if call_duration > 0 then
      bridge_succeeded = true
    end
  elseif bridge_cause ~= "NO_ANSWER" and bridge_cause ~= "BUSY" and bridge_cause ~= "REJECT" and bridge_cause ~= "CALL_REJECTED" and bridge_cause ~= "NO_USER_RESPONSE" then
    -- If it's not a known failure cause, assume it succeeded
    bridge_succeeded = true
  end

  freeswitch.consoleLog("notice", "  bridge_cause=[" .. tostring(bridge_cause) .. "]\n")
  freeswitch.consoleLog("notice", "  bridge_succeeded=[" .. tostring(bridge_succeeded) .. "]\n")
  if not bridge_succeeded then
    post_agent_ring_state(agent, "Waiting", 0)
  end

  -- Set cc_cause and cc_agent_bridged variables based on bridge result
  if bridge_succeeded then
    local answered_epoch = tostring(os.time())
    session:setVariable("cc_cause", "answered")
    session:setVariable("cc_agent_bridged", "true")
    session:setVariable("cc_queue_answered_epoch", answered_epoch)
    session:setVariable("cc_agent", agent_extension)
    local bridge_uuid = session:getVariable("bridge_uuid") or "unknown"
    stamp_queue_bridge_vars(bridge_uuid, answered_epoch, agent.name, agent_extension, display_name)
    report_handled(agent.name, queue_domain, queue_key)

    -- Publish wrap-up required event for ESL-Manager to handle (only for answered calls)
    publish_event("agent-wrapup-required", {
      agent_name = display_name,
      agent_extension = agent_extension,
      wrapup_duration = tostring(wrapup_time),
      cc_cause = "answered",
      member_uuid = caller_uuid,
      queue_id = queue_key,
      channel_uuid = channel_uuid,
      sip_call_id = sip_call_id
    })
  else
    session:setVariable("cc_cause", "abandoned")
    session:setVariable("cc_agent_bridged", "false")
    publish_event("bridge-failed", {
      call_uuid = queue_call_uuid,
      agent_name = display_name,
      agent_extension = agent_extension,
      queue_id = queue_key,
      cause = bridge_cause,
      channel_uuid = channel_uuid,
      sip_call_id = sip_call_id
    })
    -- Do NOT publish wrap-up for failed/abandoned attempts - agent doesn't need to wrap-up if never answered
  end

  -- Determine if we should retry
  local should_retry = false
  if  not bridge_succeeded then
    should_retry = true
  end

  return { succeeded = bridge_succeeded, should_retry = should_retry, disposition = disposition, cause = bridge_cause }
end

-- Function to bridge to all agents (ring_all strategy)
local function bridge_all_agents(agents, queue_domain)
  if #agents == 0 then
    return "NO_ANSWER"
  end

  -- Build dialstring with all agent contacts and timeout parameters
  local attempt_timeout = call_timeout
  local dialstrings = {}
  -- cc_agent_leg_fallback: the same ring with every registered contact of
  -- anyone whose joined tab was targeted.
  local fallback_dialstrings = {}
  local ring_all_narrowed = false
  local agent_names = {}
  local agent_extensions = {}
  local agent_display_names = {}
  local agent_info_map = {}  -- Map agent name to the full agent object with user details
  for i, agent in ipairs(agents) do
    -- Extract display name from user_detail if available
    local first_name = ""
    local last_name = ""
    local name = ""

    if agent and agent.user_detail then
        first_name = agent.user_detail.first_name or ""
        last_name = agent.user_detail.last_name or ""
        name = agent.user_detail.name or ""
    end

    local leg_timeout = resolve_agent_timeout(agent)
    if leg_timeout > attempt_timeout then
      attempt_timeout = leg_timeout
    end

    local display_name = (first_name .. " " .. last_name):gsub("^%s+", ""):gsub("%s+$", "")
    if display_name == "" then
      display_name = tostring(name or ""):gsub("^%s+", ""):gsub("%s+$", "")
    end
    local agent_extension = resolve_agent_extension(agent)
    local agent_dialstring, agent_legs, agent_fallback, agent_fallback_legs =
      build_agent_dialstring(agent.contact, leg_timeout, display_name, agent_extension, agent.ring_contact)
    agent.leg_identities = {}
    -- The fallback legs are named here too: when the ring-all falls back, the
    -- person who answers must still be recognised from their contact.
    for _, rung_leg in ipairs(agent_legs or {}) do
      local leg_id = cc_agent_leg and cc_agent_leg.identity(rung_leg) or nil
      if leg_id then
        table.insert(agent.leg_identities, leg_id)
      end
    end
    for _, rung_leg in ipairs(agent_fallback_legs or {}) do
      local leg_id = cc_agent_leg and cc_agent_leg.identity(rung_leg) or nil
      if leg_id then
        table.insert(agent.leg_identities, leg_id)
      end
    end
    if agent_fallback and agent_fallback ~= "" then
      ring_all_narrowed = true
      table.insert(fallback_dialstrings, agent_fallback)
    else
      table.insert(fallback_dialstrings, agent_dialstring)
    end
    table.insert(dialstrings, agent_dialstring)
    table.insert(agent_names, display_name)
    table.insert(agent_extensions, agent_extension)
    agent.extension = agent_extension
    agent_info_map[agent.name] = agent 
  end

  local dialstring = table.concat(dialstrings, ",")

  for _, rung in ipairs(agents) do
    post_agent_ring_state(rung, "Receiving", attempt_timeout)
  end

  freeswitch.consoleLog("notice", "Ring all agents: " .. dialstring .. "\n")
  session:setVariable("cc_agents", table.concat(agent_names, ","))
  session:setVariable("call_timeout", tostring(attempt_timeout))
  session:setVariable("continue_on_fail", "true")

  -- Publish agent offer event for all agents with display names
  publish_event("member-offered", {
    agent_names = table.concat(agent_names, ","),
    agent_extensions = table.concat(agent_extensions, ","), 
    strategy = ring_strategy,
    agent_count = tostring(#agents)
  })

  -- Execute bridge
  local attempt_started = os.time()
  local dialstatus = execute_bridge_attempt(dialstring, attempt_timeout)

  local disposition = session:getVariable("originate_disposition")
  local bridge_endpoint = session:getVariable("last_bridge_endpoint") or "unknown"
  local bridge_cause = session:getVariable("BRIDGE_HANGUP_CAUSE") or session:getVariable("last_bridge_result") or "UNKNOWN"
  -- cc_agent_leg_fallback_cause: the cause of an agent leg that died before it could ring arrives
  -- in originate_disposition; BRIDGE_HANGUP_CAUSE is "UNKNOWN" in that case, so
  -- asking should_fallback with it always answered no and the fallback added on
  -- 12 Sep never ran (proven live 12 Sep 13:44-13:47). Prefer the disposition.
  local failure_cause = bridge_cause
  if disposition and disposition ~= "" and disposition ~= "UNKNOWN" then
    failure_cause = disposition
  end

  -- cc_agent_leg_fallback, ring-all form: every leg died at the edge before it
  -- could ring, so ring every contact these people still have.
  if ring_all_narrowed and session:ready() and cc_agent_leg and cc_agent_leg.should_fallback
     and cc_agent_leg.should_fallback(failure_cause, os.time() - attempt_started) then
    local fallback_dialstring = table.concat(fallback_dialstrings, ",")
    if fallback_dialstring ~= "" and fallback_dialstring ~= dialstring then
      freeswitch.consoleLog("warning", "Agent leg fallback for [" .. table.concat(agent_names, ", ")
        .. " / ext " .. table.concat(agent_extensions, ",")
        .. "]: the tab(s) that joined did not ring (" .. tostring(failure_cause)
        .. "); ringing every registered contact\n")
      session:setVariable("cc_agent_leg_fallback", tostring(failure_cause))
      local remaining = attempt_timeout - (os.time() - attempt_started)
      if remaining < 1 then remaining = 1 end
      dialstatus = execute_bridge_attempt(fallback_dialstring, remaining)
      disposition = session:getVariable("originate_disposition")
      bridge_endpoint = session:getVariable("last_bridge_endpoint") or "unknown"
      bridge_cause = session:getVariable("BRIDGE_HANGUP_CAUSE") or session:getVariable("last_bridge_result") or "UNKNOWN"
    end
  end
  local answering_agent = "unknown"
  local bridge_uuid = session:getVariable("bridge_uuid") or "unknown"

  -- Try to find which agent answered by matching endpoint against our agent info
  -- Extract just the user part from agent name (before @) for matching
  for agent_name, agent_info in pairs(agent_info_map) do
    local agent_user = string.match(agent_name, "^([^@]+)")  -- Extract user part
    if agent_user and string.find(bridge_endpoint, agent_user) then
      answering_agent = agent_name
      freeswitch.consoleLog("notice", "Agent matched: agent_user=[" .. agent_user .. "] (name=[" .. agent_info.name .. "] extension=[" .. tostring(agent_info.extension or "") .. "]) in endpoint=[" .. bridge_endpoint .. "]\n")
      break
    end
  end

  -- Log all bridge-related variables for debugging
  -- A browser tab's contact carries no extension, so the loop above cannot
  -- name who answered from it. The legs were expanded here, so the answered
  -- endpoint is matched against each person's own legs instead.
  if (answering_agent == "unknown" or answering_agent == "") and cc_agent_leg and bridge_endpoint ~= "unknown" then
    local answered_id = cc_agent_leg.identity(bridge_endpoint)
    if answered_id then
      for _, rung in ipairs(agents) do
        for _, leg_id in ipairs(rung.leg_identities or {}) do
          if leg_id == answered_id then
            answering_agent = tostring(rung.name or "unknown")
            freeswitch.consoleLog("notice", "Agent matched by contact: [" .. answering_agent .. "] answered from [" .. bridge_endpoint .. "]\n")
            break
          end
        end
        if answering_agent ~= "unknown" and answering_agent ~= "" then
          break
        end
      end
    end
  end

  freeswitch.consoleLog("notice", "BRIDGE_ATTEMPT_RING_ALL: agents=[" .. table.concat(agent_names, ",") .. "]\n")
  freeswitch.consoleLog("notice", "  originate_disposition=[" .. tostring(disposition) .. "]\n")
  freeswitch.consoleLog("notice", "  BRIDGE_HANGUP_CAUSE=[" .. tostring(bridge_cause) .. "]\n")
  freeswitch.consoleLog("notice", "  last_bridge_endpoint=[" .. bridge_endpoint .. "]\n")

  -- Check if bridge was successful
  local bridge_succeeded = false

  if bridge_cause == "SUCCESS" then
    bridge_succeeded = true
  elseif bridge_cause == "NORMAL_CLEARING" then
    bridge_succeeded = true
  elseif bridge_cause == "NONE" or bridge_cause == "UNKNOWN" then
    -- If hangup cause is NONE or UNKNOWN, check if call duration > 0 (call was connected)
    local call_duration = tonumber(session:getVariable("call_duration")) or 0
    if call_duration > 0 then
      bridge_succeeded = true
    end
  elseif bridge_cause ~= "NO_ANSWER" and bridge_cause ~= "BUSY" and bridge_cause ~= "REJECT" and bridge_cause ~= "CALL_REJECTED" then
    -- If it's not a known failure cause, assume it succeeded
    bridge_succeeded = true
  end

  freeswitch.consoleLog("notice", "  bridge_succeeded=[" .. tostring(bridge_succeeded) .. "] answering_agent=[" .. answering_agent .. "]\n")
  -- Everyone whose ring ended without a bridge is free again now. The one
  -- who answered is marked on-call by the event manager.
  for _, rung in ipairs(agents) do
    if not (bridge_succeeded and tostring(rung.name or "") == tostring(answering_agent or "")) then
      post_agent_ring_state(rung, "Waiting", 0)
    end
  end

  -- Publish event based on bridge result
  if bridge_succeeded then
    local answered_epoch = tostring(os.time())
    session:setVariable("cc_cause", "answered")
    session:setVariable("cc_agent_bridged", "true")
    session:setVariable("cc_queue_answered_epoch", answered_epoch)
    -- 15 Sep 2026: the leg that answered stamped its extension on this channel
    -- the instant it answered (cc_answer_stamp.lua). last_bridge_endpoint is
    -- never set by the bridge app, so in a ring-all this is the only name.
    if (not answering_agent or answering_agent == "" or answering_agent == "unknown") then
      local stamped_ext = tostring(session:getVariable("cc_bridge_answer_agent") or "")
      if stamped_ext ~= "" then
        for candidate_name, candidate in pairs(agent_info_map) do
          local candidate_user = string.match(tostring(candidate_name), "^([^@]+)") or tostring(candidate_name)
          candidate_user = string.gsub(candidate_user, "_web$", "")
          if tostring(candidate.extension or "") == stamped_ext or candidate_user == stamped_ext then
            answering_agent = tostring(candidate_name)
            freeswitch.consoleLog("notice", "Agent matched by answer stamp: [" .. answering_agent .. "] ext [" .. stamped_ext .. "]\n")
            break
          end
        end
      end
    end
    if (not answering_agent or answering_agent == "" or answering_agent == "unknown") and #agents == 1 then
      -- The one person rung: their login (1000@domain), not the display name
      -- the old line used, so the handled report, the wrap-up event and the
      -- bridge stamp name somebody the picker knows.
      answering_agent = tostring(agents[1].name or agent_names[1] or "")
    end

    local answering_agent_info = agent_info_map[answering_agent] or {}
    
    -- Get display name for the answering agent from user_detail
    local answering_agent_display = answering_agent
    if answering_agent_info.user_detail and answering_agent_info.user_detail.name then
      answering_agent_display = answering_agent_info.user_detail.name
    end
    if (not answering_agent_info.extension or answering_agent_info.extension == "") and answering_agent and answering_agent ~= "" and answering_agent ~= "unknown" then
      answering_agent_info.extension = string.match(answering_agent, "^([^@]+)") or answering_agent
    end
    session:setVariable("cc_agent", answering_agent_info.extension or "")
    session:setVariable("cc_agent_display_name", answering_agent_display or "")
    stamp_queue_bridge_vars(      bridge_uuid,      answered_epoch,      answering_agent,      answering_agent_info.extension or "",      answering_agent_display or ""    )
    report_handled(answering_agent, queue_domain, queue_key)
    -- Publish wrap-up required event for ESL-Manager to handle (only for answered calls)
    publish_event("agent-wrapup-required", {
      agent_name = answering_agent,
      wrapup_duration = tostring(wrapup_time),
      cc_cause = "answered",
      member_uuid = caller_uuid,
      queue_id = queue_key,
      channel_uuid = channel_uuid,
      sip_call_id = sip_call_id
    })
  else
    -- Name the people actually rung. `agent_name` / `agent_extension` used to
    -- be the loop variables from above, out of scope here (nil), and
    -- `agent_extensions` was the table itself, so the event named nobody and
    -- the picker warned "agent update with nobody named" on every miss.
    local rung_logins = {}
    for _, rung in ipairs(agents) do
      table.insert(rung_logins, tostring(rung.name or ""))
    end
    local ring_all_cause = tostring(disposition or bridge_cause or "")
    -- The call record: same as the single-agent path has always stamped.
    session:setVariable("cc_cause", "abandoned")
    session:setVariable("cc_agent_bridged", "false")
    publish_event("bridge-failed", {
      call_uuid = queue_call_uuid,
      agent_extension = (#agents == 1) and tostring(agent_extensions[1] or "") or "",
      agent_name = (#agents == 1) and tostring(agent_names[1] or "") or "",
      agent_names = table.concat(agent_names, ","),
      agent_extensions = table.concat(agent_extensions, ","),
      agent_logins = table.concat(rung_logins, ","),
      queue_id = queue_key,
      cause = bridge_cause,
      disposition = ring_all_cause,
      channel_uuid = channel_uuid,
      sip_call_id = sip_call_id
    })
    -- A ring nobody picked up while the caller was still there is a missed
    -- offer for every person rung, exactly as the single-agent path has
    -- always counted it; the picker's max_no_answer rule then stops offering
    -- calls to a phone nobody is at. A caller who hung up during the ring,
    -- or a phone that said busy, is not a miss.
    if session:ready() and RING_ALL_NO_ANSWER[ring_all_cause] then
      for _, rung in ipairs(agents) do
        local ok, err = pcall(record_agent_no_answer, tostring(rung.name or ""), queue_domain, queue_key)
        if not ok then
          freeswitch.consoleLog("warn", "Could not record the missed call for [" .. tostring(rung.name) .. "]: " .. tostring(err) .. "\n")
        end
      end
    end
    -- Do NOT publish wrap-up for failed attempts - agents don't need to wrap-up if bridge never happened
  end

  local should_retry = false
  if bridge_cause == "NO_ANSWER" or bridge_cause == "BUSY" or bridge_cause == "REJECT" or bridge_cause == "CALL_REJECTED" then
    should_retry = true
  end

  return { succeeded = bridge_succeeded, should_retry = should_retry, disposition = disposition or dialstatus, cause = bridge_cause }
end

-- Is this queue empty AND told not to hold? Only then is a waiting caller
-- sent on. Every uncertain answer holds:
--   * the setting is on (or absent)          -> hold, as today
--   * the picker has not said yet (nil)      -> hold
--   * somebody is on duty, busy or not       -> hold
--   * this is a campaign customer            -> hold; they have their own
--                                               budget and abandon path
local function room_is_empty_and_told_not_to_hold()
  if hold_when_no_agent then return false end
  if campaign_caller then return false end
  if agents_on_duty == nil then return false end
  return agents_on_duty <= 0
end

-- Function to wait for agents with MOH polling
local function wait_for_agents_with_moh()
  local start_time = os.time()
  local poll_interval = 3  -- Check every 2 seconds
  local agents = nil
  -- An answered campaign customer waits cc_no_agent_timeout for a free agent,
  -- not the whole queue timeout, polled every second so a two-second budget
  -- is a two-second budget.
  local wait_budget = queue_timeout
  if campaign_caller then
    wait_budget = no_agent_timeout
    poll_interval = 1
  end

  freeswitch.consoleLog("notice", "Waiting for available agents, polling every " .. poll_interval .. " seconds...\n")

  -- Ensure the caller leg is answered before queue wait audio
  if not ensure_answered_for_queue() then
    freeswitch.consoleLog("warn", "Session no longer ready while trying to answer for queue wait\n")
    return nil, "CALLER_ABANDONED"
  end
  start_wait_media()

  while true do
    -- Check if session is still active
    if not session:ready() then
      freeswitch.consoleLog("warn", "Session no longer ready, exiting queue wait\n")
      stop_wait_media()
      return nil, "CALLER_ABANDONED"
    end

    -- Check elapsed time
    local elapsed_time = os.time() - start_time
    if campaign_caller and elapsed_time >= wait_budget then
      freeswitch.consoleLog("warn", "No agent free for campaign caller [" .. caller_uuid .. "] within " .. wait_budget .. "s, abandoning\n")
      stop_wait_media()
      return nil, "NO_AGENT_TIMEOUT"
    end
    if elapsed_time >= queue_timeout then
      freeswitch.consoleLog("warn", "Queue timeout reached for [" .. queue_key .. "] after " .. elapsed_time .. " seconds\n")
      stop_wait_media()
      publish_event("member-queue-timeout", { wait_time = tostring(elapsed_time) })
      if take_queue_exit() then
        return nil, "QUEUE_EXIT_TAKEN"
      end
      return nil, "QUEUE_TIMEOUT"
    end

    -- Poll for available agents
    freeswitch.consoleLog("debug", "Polling for agents (elapsed: " .. elapsed_time .. "s)\n")
    agents = get_available_agents(queue_key, ring_strategy)

    if agents and #agents > 0 then
      stop_wait_media()
      return agents, nil
    end

    -- The last person signed out while this caller was already waiting.
    if room_is_empty_and_told_not_to_hold() then
      freeswitch.consoleLog("notice", "The last person left [" .. queue_key .. "]; this queue does not hold, sending the waiting caller to its failover\n")
      stop_wait_media()
      publish_event("member-queue-no-duty", { on_duty = "0", wait_time = tostring(os.time() - start_time) })
      if take_queue_exit() then
        return nil, "NO_DUTY_EXIT"
      end
      -- Nowhere to send them. Carry on waiting rather than drop them.
      start_wait_media()
    end

    -- Sleep for poll_interval before next check
    freeswitch.consoleLog("notice", "No agents available yet, sleeping for " .. poll_interval .. " seconds before re-query\n")
    if queue_wait_tick(poll_interval * 1000) then
      return nil, "CALLBACK_REQUESTED"
    end
  end
end

-- Send the caller where this queue says to, now that it has given up on them.
-- Each destination uses the same application the dialplan uses for it, so an
-- exit behaves exactly like reaching that place any other way.
take_queue_exit = function()
  if queue_exit_taken then return false end
  if not queue_exit_destination then return false end
  if not session:ready() then return false end

  local kind = string.upper(queue_exit_destination.type or "")
  local value = queue_exit_destination.value or ""
  local domain = session:getVariable("sip_h_X-Domain")
                 or session:getVariable("domain_name") or ""

  freeswitch.consoleLog("notice",
    "Queue gave up; sending caller to " .. kind .. " " .. value .. "\n")

  if kind == "VOICEMAIL" then
    -- accountcode is already on the channel from the dialplan, and it is what
    -- keeps one company's voicemail separate from another's on disk.
    session:setVariable("vm_target_extension", value)
    session:execute("answer", "")
    queue_exit_taken = true
    session:execute("lua", "save-voicemail.lua")
    return true
  end

  if kind == "EXTENSION" then
    session:setVariable("continue_on_fail", "true")
    session:setVariable("hangup_after_bridge", "true")
    queue_exit_taken = true
    session:execute("bridge",
      "user/" .. value .. "_web@" .. domain .. ",user/" .. value .. "@" .. domain)
    return true
  end

  if kind == "IVR" then
    session:execute("answer", "")
    queue_exit_taken = true
    session:execute("ivr", value)
    return true
  end

  -- Anything else is left alone deliberately. Guessing a destination for a type
  -- this does not understand would send the caller somewhere nobody chose,
  -- which is worse than the hangup it would be replacing.
  freeswitch.consoleLog("warn",
    "Queue exit type " .. kind .. " is not handled here; ending as before\n")
  return false
end

-- A campaign customer nobody could take in time. The dialplan that ran this
-- script plays the campaign's abandon message and ends the call once it
-- returns; here the call record is set straight and the event manager told.
-- No queue "no agents" recording and no queue exit: those belong to inbound
-- queues.
local function abandon_campaign_caller(reason, waited_seconds)
  session:setVariable("cc_cause", "abandoned")
  session:setVariable("cc_agent_bridged", "false")
  session:setVariable("cc_abandon_reason", tostring(reason or "NO_AGENT_TIMEOUT"))
  publish_event("member-queue-end", {
    cause = "abandoned",
    hang_cause = tostring(reason or "NO_AGENT_TIMEOUT"),
    wait_time = tostring(waited_seconds or 0),
  })
end

-- Main queue handling logic
local function handle_queue()
  freeswitch.consoleLog("notice", "Queue handler started for [" .. queue_key .. "]\n")
  local first_attempt_media_primed = false

  -- Publish call arrival event
  publish_event("call-start", {
    call_uuid = queue_call_uuid,
    call_type = "queue",
    queue = queue_key,
    caller_number = session:getVariable("caller_id_number") or "",
  })

  apply_initial_agent_lookup_jitter()

  -- Try to get available agents immediately (pass strategy to API)
  local agents = get_available_agents(queue_key, ring_strategy)
  local wait_reason = nil

  -- How many callers this queue will hold at once. The screen has always
  -- promised that past this number a caller goes to the failover rather than
  -- joining the line, and nothing enforced it - a queue capped at five held as
  -- many as arrived.
  --
  -- Counted with mod_hash, which releases a caller's slot when they hang up, so
  -- nothing has to be tidied up afterwards. Checked here rather than at the top
  -- of the script because the failover is only known once the service has
  -- answered, and sending somebody to a destination not yet read is how a caller
  -- ends up in silence.
  local max_callers = tonumber(session:getVariable("cc_max_callers")) or 0
  if max_callers > 0 then
    local cap_api = freeswitch.API()
    local waiting = tonumber(cap_api:executeString("limit_usage hash queue_callers " .. queue_key)) or 0
    if waiting >= max_callers then
      freeswitch.consoleLog("warn", "Queue [" .. queue_key .. "] is full (" .. waiting .. "/" .. max_callers .. "), sending the caller to the failover\n")
      publish_event("member-queue-full", { waiting = tostring(waiting), cap = tostring(max_callers) })
      if take_queue_exit() then
        return "QUEUE_FULL_EXIT"
      end
      return "QUEUE_FULL"
    end
    -- Claim this caller's place. No transfer target is given: going over the cap
    -- is handled above, using the queue's own failover.
    session:execute("limit", "hash queue_callers " .. queue_key .. " " .. max_callers)
  end

  -- If no agents available, wait with MOH polling
  -- Check if we got agents or timed out
  if not agents or #agents == 0 then
    -- Nobody free. If nobody is on DUTY either and this queue was told not
    -- to hold, the caller goes to its failover now instead of listening to
    -- hold music nobody will ever answer.
    if room_is_empty_and_told_not_to_hold() then
      freeswitch.consoleLog("notice", "Nobody on duty in [" .. queue_key .. "] and this queue does not hold; sending the caller to its failover\n")
      publish_event("member-queue-no-duty", { on_duty = "0" })
      if take_queue_exit() then
        return "NO_DUTY_EXIT"
      end
      -- No failover configured. Holding is then the only thing left that
      -- is not hanging up on somebody, so it holds, exactly as today.
      freeswitch.consoleLog("warn", "Queue [" .. queue_key .. "] does not hold but has no failover to send the caller to; holding\n")
    end
    freeswitch.consoleLog("notice", "No agents immediately available, entering MOH wait loop for [" .. queue_key .. "]\n")

    -- Publish no-agents event
    publish_event("no-agents-available", { timeout_seconds = queue_timeout })

    -- Wait for agents with MOH polling (every 2 seconds)
    agents, wait_reason = wait_for_agents_with_moh()
    if wait_reason == "CALLBACK_REQUESTED" then
      return "CALLBACK_REQUESTED"
    end
    if wait_reason == "CALLER_ABANDONED" then
      local caller_hangup_cause = session:getVariable("hangup_cause") or "ORIGINATOR_CANCEL"
      publish_event("member-queue-end", { cause = "abandoned", hang_cause = caller_hangup_cause })
      return "CALLER_ABANDONED"
    end
    if wait_reason == "NO_AGENT_TIMEOUT" then
      abandon_campaign_caller("NO_AGENT_TIMEOUT", os.time() - current_epoch)
      return "NO_AGENT_TIMEOUT"
    end
    -- The caller has already been sent to the queue's failover because the
    -- room emptied. Returning here keeps the "no agents are available"
    -- message below from playing over the top of it.
    if wait_reason == "NO_DUTY_EXIT" then
      return "NO_DUTY_EXIT"
    end

    if agents and #agents > 0 then
      freeswitch.consoleLog("notice", "Agents became available after wait loop: " .. tostring(#agents) .. " agents\n")
      first_attempt_media_primed = true
    else
      freeswitch.consoleLog("warn", "Queue timeout or no agents returned for [" .. queue_key .. "]\n")

      -- Play unavailable message
      session:execute("playback", no_agent_media ~= "" and no_agent_media or "vm-no_agents.wav")

      -- Publish abandoned event
      publish_event("member-queue-end", { cause = "timeout", wait_time = tostring(queue_timeout) })

      return "QUEUE_TIMEOUT"
    end
  end

  freeswitch.consoleLog("notice", "Available agents found: " .. tostring(#agents) .. " agents\n")

  if not first_attempt_media_primed then
    if not prime_waiting_media_before_first_attempt() then
      publish_event("member-queue-end", { cause = "abandoned", hang_cause = session:getVariable("hangup_cause") or "ORIGINATOR_CANCEL" })
      return "CALLER_ABANDONED"
    end
  end
  stop_wait_media()

  -- Set MOH for bridge
  session:setVariable("ringback", ringback_tone)

  -- Apply ring strategy with retry logic
  local result
  if ring_strategy == "ring-all" then
    -- Retry ring_all until queue timeout instead of ending the caller
    -- immediately on a fast NO_ANSWER from the first originate attempt.
    local start_time = os.time()
    while true do
      local elapsed_time = os.time() - start_time
      if elapsed_time >= queue_timeout then
        freeswitch.consoleLog("notice", "Queue timeout reached after " .. elapsed_time .. " seconds for strategy [" .. ring_strategy .. "]\n")
        result = "QUEUE_TIMEOUT"
        break
      end

      if not session:ready() then
        freeswitch.consoleLog("warn", "Session hung up during [" .. ring_strategy .. "] retry loop\n")
        result = "CALLER_ABANDONED"
        break
      end

      local bridge_result = bridge_all_agents(agents, queue_domain)

      if not bridge_result then
        result = "NO_ANSWER"
      elseif bridge_result.succeeded or session:getVariable("cc_agent_bridged") == "true" then
        result = bridge_result.disposition or bridge_result.cause or "SUCCESS"
        break
      elseif not bridge_result.should_retry then
        result = bridge_result.disposition or bridge_result.cause or "UNKNOWN"
        break
      else
        result = bridge_result.cause or bridge_result.disposition or "NO_ANSWER"
      end

      local remaining_queue_time = queue_timeout - (os.time() - start_time)
      if campaign_caller then
        -- The customer is on the line with nobody talking to them. Another
        -- full ring only if it fits in the queue's total wait and somebody is
        -- free within cc_no_agent_timeout; otherwise abandon now, not after a
        -- silent pause. NO_ANSWER is the result the abandon path already
        -- reads.
        if remaining_queue_time < call_timeout then
          freeswitch.consoleLog("notice", "Campaign caller [" .. caller_uuid .. "]: " .. remaining_queue_time .. "s left, not enough for another " .. call_timeout .. "s ring; abandoning\n")
          result = "NO_ANSWER"
          break
        end
        local refreshed = nil
        local waited = 0
        while session:ready() do
          refreshed = get_available_agents(queue_key, ring_strategy)
          if refreshed and #refreshed > 0 then break end
          if waited >= no_agent_timeout then break end
          session:execute("sleep", "1000")
          waited = waited + 1
        end
        if not session:ready() then
          result = "CALLER_ABANDONED"
          break
        end
        if not refreshed or #refreshed == 0 then
          freeswitch.consoleLog("notice", "Campaign caller [" .. caller_uuid .. "]: nobody free within " .. no_agent_timeout .. "s after a missed ring; abandoning\n")
          result = "NO_ANSWER"
          break
        end
        agents = refreshed
      else
      local attempt_wait = math.min(call_timeout, remaining_queue_time)
      if attempt_wait <= 0 then
        result = "QUEUE_TIMEOUT"
        break
      end

      freeswitch.consoleLog("notice", "Strategy [" .. ring_strategy .. "] returned [" .. tostring(result) .. "], waiting " .. attempt_wait .. " seconds for bridge window before retry\n")
      session:execute("sleep", tostring(attempt_wait * 1000))

      local refreshed_agents = get_available_agents(queue_key, ring_strategy)
      if refreshed_agents and #refreshed_agents > 0 then
        agents = refreshed_agents
      end
      end -- not a campaign caller
    end
  else
    local start_time = os.time()
    local bridge_result = nil
    local poll_interval = 2

    while true do
      local elapsed_time = os.time() - start_time
      if elapsed_time >= queue_timeout then
        freeswitch.consoleLog("notice", "Queue timeout reached after " .. elapsed_time .. " seconds\n")
        result = "QUEUE_TIMEOUT"
        break
      end

      freeswitch.consoleLog("notice", "Queue attempt with strategy=[" .. ring_strategy .. "] (elapsed: " .. elapsed_time .. "s / " .. queue_timeout .. "s timeout)\n")

      if not agents or #agents == 0 then 
        if not session:ready() then
          freeswitch.consoleLog("warn", "Session hung up during agent polling, exiting queue handler\n")
          result = "CALLER_ABANDONED"
          break
        end

        start_wait_media()
        if queue_wait_tick(poll_interval * 1000) then
          result = "CALLBACK_REQUESTED"
          break
        end

        elapsed_time = os.time() - start_time
        if campaign_caller and elapsed_time >= no_agent_timeout then
          freeswitch.consoleLog("notice", "No agent free for campaign caller [" .. caller_uuid .. "] within " .. no_agent_timeout .. "s, abandoning\n")
          result = "NO_AGENT_TIMEOUT"
          break
        end
        if elapsed_time >= queue_timeout then
          freeswitch.consoleLog("notice", "Queue timeout reached while waiting for agent availability\n")
          result = "QUEUE_TIMEOUT"
          break
        end

        freeswitch.consoleLog("notice", "Re-querying API for next eligible agent\n")
        agents = get_available_agents(queue_key, ring_strategy)
      end

      if agents and #agents > 0 then
        stop_wait_media()
        local agent = agents[1]

        -- Never start a ring the queue timeout will cut off part-way.
        --
        -- Without this the queue would begin one more attempt with only a few
        -- seconds left, so an agent's phone rang briefly and died mid-ring -
        -- which reads as "the queue went back to the first person and broke",
        -- and spends the caller's last seconds on a ring that could never be
        -- answered in time. If there is not room for a full ring, the queue is
        -- over: fall through to the queue's own no-answer destination.
        local agent_ring_seconds = resolve_agent_timeout(agent)
        local seconds_left = queue_timeout - (os.time() - start_time)
        if seconds_left < agent_ring_seconds then
          freeswitch.consoleLog("notice",
            "Not starting another ring: " .. seconds_left .. "s left of the "
            .. queue_timeout .. "s queue timeout, and [" .. agent.name .. "] rings for "
            .. agent_ring_seconds .. "s\n")
          result = "QUEUE_TIMEOUT"
          break
        end

        freeswitch.consoleLog("notice", "Attempting single agent [" .. agent.name .. "] for strategy [" .. ring_strategy .. "]\n")

        if not session:ready() then
          freeswitch.consoleLog("warn", "Session hung up during retry, exiting queue handler\n")
          result = "CALLER_ABANDONED"
          break
        end

        bridge_result = bridge_to_agent(agent, queue_domain)
        agents = nil

        local call_duration = tonumber(session:getVariable("call_duration")) or 0
        local bridge_cause = bridge_result.cause

        if call_duration > 0 then
          freeswitch.consoleLog("notice", "Call connected with duration " .. call_duration .. ", exiting retry loop\n")
          result = bridge_result.disposition
          break
        end

        if bridge_cause == "SUCCESS" or bridge_cause == "NORMAL_CLEARING" then
          freeswitch.consoleLog("notice", "Bridge succeeded with cause [" .. bridge_cause .. "]\n")
          result = bridge_result.disposition
          break
        end

        if bridge_cause == "NO_ANSWER" then
          record_agent_no_answer(agent.name, queue_domain, queue_key)
          freeswitch.consoleLog("notice", "Agent did not answer, requesting next eligible agent from fs-callcenter\n")
        elseif bridge_result.should_retry then
          freeswitch.consoleLog("notice", "Retryable bridge failure [" .. tostring(bridge_cause) .. "], requesting next eligible agent from fs-callcenter\n")
        else
          freeswitch.consoleLog("notice", "Bridge failed with non-retry cause [" .. tostring(bridge_cause) .. "], ending queue loop\n")
          result = bridge_result.disposition or bridge_cause or "UNKNOWN"
          break
        end
      end
    end

    if not result then
      result = "QUEUE_TIMEOUT"
    end
  end

  freeswitch.consoleLog("notice", "Bridge result: " .. tostring(result) .. "\n")

  -- Everybody was rung and nobody picked up. That is the ordinary way a queue
  -- ends, and until now it was the one ending that ignored the queue's own
  -- "if nobody answers" setting: the handler simply returned and the call
  -- stopped. The exit is taken here so the voicemail, extension or menu the
  -- admin chose is actually reached. take_queue_exit is single-shot, so the
  -- paths that already took it above do nothing here.
  if result == "QUEUE_TIMEOUT" then
    take_queue_exit()
  end

  -- Publish call completion event
  local final_bridge_uuid = session:getVariable("bridge_uuid") or ""
  if result == "CALLER_ABANDONED" then
    publish_event("member-queue-end", {
      cause = "abandoned",
      hang_cause = session:getVariable("hangup_cause") or "ORIGINATOR_CANCEL",
      b_leg_uuid = final_bridge_uuid,
      bridge_uuid = final_bridge_uuid,
    })
  elseif result == "CALLBACK_REQUESTED" then
    -- Published by take_callback, with the callback's own details.
  elseif result == "QUEUE_TIMEOUT" then
    publish_event("member-queue-end", { cause = "timeout", hang_cause = result, b_leg_uuid = final_bridge_uuid, bridge_uuid = final_bridge_uuid })
  elseif result == "NO_AGENT_TIMEOUT" then
    abandon_campaign_caller("NO_AGENT_TIMEOUT", os.time() - current_epoch)
  elseif result ~= "NO_ANSWER" then
    publish_event("member-queue-end", { cause = "completed", hang_cause = result, duration = session:getVariable("call_duration") or 0, b_leg_uuid = final_bridge_uuid, bridge_uuid = final_bridge_uuid })
  else
    publish_event("member-queue-end", { cause = "abandoned", hang_cause = result, b_leg_uuid = final_bridge_uuid, bridge_uuid = final_bridge_uuid })
  end

  return result
end

-- Execute queue handler
if session:ready() and callback_outcome ~= "" and callback_id ~= "" then
  -- A return call the customer did not accept: tell the picker and stop.
  local ok, err = pcall(curl, "http://localhost:9006/api/callcenter/callbacks/" .. callback_id .. "/outcome",
    "POST", lunajson.encode({ ["outcome"] = callback_outcome, ["by"] = "switch" }))
  freeswitch.consoleLog("notice", "Callback [" .. callback_id .. "] outcome " .. callback_outcome
    .. " reported: " .. tostring(ok and "ok" or err) .. "\n")
elseif session:ready() then
  local result = handle_queue()
  leave_line()
  freeswitch.consoleLog("notice", "Queue handler completed with result: " .. tostring(result) .. "\n")
else
  freeswitch.consoleLog("err", "Session not ready\n")
end
