--[[
Runs on the agent's channel the instant they answer a queue call.

WHY IT EXISTS. Two things have to happen at the moment of answer, and neither
could happen before:

  1. Stamp the answer time on the CALLER's channel. talk_seconds_now() needs a
     "when did they start talking" and had been reading `bridge_epoch`, which
     FreeSWITCH writes while the channel tears down - by the time the queue
     script looked, it was empty, so every handled report carried talk=0s and
     "agent with least talk time" had nothing to sort on.

  2. Tell the routing service the call was answered. `call-start` is what
     increments calls_answered, and it had never once been sent - the
     esl-manager call site that would send it is commented out - so "agent with
     fewest calls" had nothing to sort on either.

The queue script cannot do either itself: session:execute("bridge", ...) blocks
until the call is over, so by the time it regains control the answer moment has
passed. Hanging this off api_on_answer is what gets us there at the right time.

Arguments are passed literally, so nothing depends on FreeSWITCH expanding
${...} at the right moment - the timestamp is taken here, in Lua, at the moment
this runs.

  argv[1] caller_uuid   the channel to stamp
  argv[2] extension     agent extension
  argv[3] domain        agent domain
  argv[4] queue_id      queue reference

Everything is wrapped: this runs on a live, answered call, and a failure here
must cost a statistic, never the conversation.
--]]

local caller_uuid = argv[1]
local extension   = argv[2]
local domain      = argv[3]
local queue_id    = argv[4]

local now = os.time()

-- 1. Stamp the caller's channel so the queue script can work out talk time
--    when the bridge finally returns.
if caller_uuid and caller_uuid ~= "" then
  local ok, err = pcall(function()
    local api = freeswitch.API()
    api:executeString("uuid_setvar " .. caller_uuid .. " cc_bridge_answer_epoch " .. tostring(now))
    -- 15 Sep 2026: everything the outcome reporter reads at the customer's
    -- hangup, stamped now rather than after the bridge returns (which is too
    -- late for that event): who answered, that they were bridged, and when.
    -- bridge_epoch is only written by the switch during teardown; an early
    -- value here is the same instant and is overwritten by the switch's own.
    if extension and extension ~= "" then
      api:executeString("uuid_setvar " .. caller_uuid .. " cc_bridge_answer_agent " .. tostring(extension))
      api:executeString("uuid_setvar " .. caller_uuid .. " cc_agent " .. tostring(extension))
      api:executeString("uuid_setvar " .. caller_uuid .. " agent_extension " .. tostring(extension))
    end
    api:executeString("uuid_setvar " .. caller_uuid .. " cc_agent_bridged true")
    local prior_epoch = tostring(api:executeString("uuid_getvar " .. caller_uuid .. " bridge_epoch") or "")
    if tonumber(prior_epoch) == nil or tonumber(prior_epoch) <= 0 then
      api:executeString("uuid_setvar " .. caller_uuid .. " bridge_epoch " .. tostring(now))
    end
  end)
  if not ok then
    freeswitch.consoleLog("warn", "cc_answer_stamp: could not stamp the caller: " .. tostring(err) .. "\n")
  end
end

-- 2. Report the answer, which is what makes calls_answered move.
if extension and extension ~= "" and domain and domain ~= "" then
  local ok, err = pcall(function()
    require 'config'
    require 'functions'
    local payload = string.format(
      '{"extension":"%s","domain":"%s","queue_id":"%s"}',
      tostring(extension), tostring(domain), tostring(queue_id or "")
    )
    curl("http://localhost:9006/api/callcenter/agents/call-start", "POST", payload)
  end)
  if not ok then
    freeswitch.consoleLog("warn", "cc_answer_stamp: could not report call-start: " .. tostring(err) .. "\n")
  end
end

freeswitch.consoleLog("notice",
  "cc_answer_stamp: agent=" .. tostring(extension) .. " answered at " .. tostring(now) .. "\n")
