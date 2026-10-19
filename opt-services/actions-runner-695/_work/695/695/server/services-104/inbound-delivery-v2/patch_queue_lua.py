#!/usr/bin/env python3
"""MCM_INBOUND_DELIVERY_V2 - queue part (/etc/freeswitch/scripts/callcenter-queue.lua).

    python3 patch_queue_lua.py <callcenter-queue.lua> --check
    python3 patch_queue_lua.py <callcenter-queue.lua> --apply
    python3 patch_queue_lua.py <callcenter-queue.lua> --revert

Four edits, each anchored on text that must appear exactly once in the LIVE
script (it differs from the repo copy), each marked; --revert gives back the
file byte for byte.

What was wrong (19 Oct 2026 12:29 UTC, call 6075c7ae-..., inbound campaign
queue 6ad5ad43aef992403f3fe569, ring-all): the queue service offered ONE agent
(8706) whose phone was not registered. The bridge failed at once with
originate_disposition=USER_NOT_REGISTERED and BRIDGE_HANGUP_CAUSE=UNKNOWN
(FreeSWITCH only sets the bridge cause after a leg was created).
bridge_all_agents retries only when BRIDGE_HANGUP_CAUSE is NO_ANSWER / BUSY /
REJECT / CALL_REJECTED, so the ring-all loop ended, the caller went to
mcm-inbound-fallback -> voicemail, while agent 1000 was Available.

  defs      one table `mcm_idv2` (one local: the main chunk is near Lua's
            200-locals limit): the causes that mean "this person's phone could
            not ring at all", the round limit, the pause, and
            mcm_idv2.cause(bridge_cause, disposition, caller_ready) -> the
            cause or nil. Never a retry when the caller hung up
            (ORIGINATOR_CANCEL, or the session not ready) or another leg won
            (LOSE_RACE).
  decide    bridge_all_agents: a failed ring whose cause (bridge cause, else
            originate_disposition) is in that list is retryable and returned
            as `unreachable`.
  retry     ring-all loop: on an `unreachable` failure ask the queue service
            again after a 1 s pause (hold audio on, the callback key works)
            instead of ending the call or waiting a whole 45 s ring window.
            The service remembers whom it offered for this call_uuid
            (tried_names, 2 x call_timeout) and offers the next person.
            Bounded: at most mcm_idv2.max_rounds such rounds per call, and the
            queue timeout. A dialler's campaign caller keeps its own branch
            (it already asks again at once, bounded by cc_no_agent_timeout).
  label     the `goto` target at the end of the ring-all loop body.

The single-agent strategies (bridge_to_agent + the loop under "Queue attempt
with strategy") are NOT changed: there should_retry is already "any failed
ring", and the loop asks for the next agent after a 2 s tick.
"""
import sys
from pathlib import Path

MARK = "MCM_INBOUND_DELIVERY_V2"

DEFS_ANCHOR = "local function bridge_to_agent(agent, queue_domain)\n"
DEFS = '''-- MCM_INBOUND_DELIVERY_V2 BEGIN agent-unreachable (19 Oct 2026)
-- A ring that never reached the person's phone is not a missed call: the next
-- person is asked for at once instead of sending the caller to voicemail.
-- FreeSWITCH leaves BRIDGE_HANGUP_CAUSE at UNKNOWN when no leg was created,
-- so originate_disposition is read too. One table: the main chunk is near
-- Lua's 200-locals limit.
local mcm_idv2 = {
  unreachable = {
    USER_NOT_REGISTERED = true,       -- no phone or browser registered
    SUBSCRIBER_ABSENT = true,         -- registered device gone
    USER_BUSY = true,                 -- the device said busy (486)
    NO_USER_RESPONSE = true,          -- no reply from the device
    NORMAL_TEMPORARY_FAILURE = true,  -- 503 from the device / proxy
    DESTINATION_OUT_OF_ORDER = true,  -- 502
    RECOVERY_ON_TIMER_EXPIRE = true,  -- SIP transaction timeout (408)
    NO_ROUTE_DESTINATION = true,      -- 404 for the contact
    INCOMPATIBLE_DESTINATION = true,  -- 488: no common codec / SRTP
    MEDIA_TIMEOUT = true,             -- no media from the device
  },
  -- Never a reason to ring somebody else.
  never = { ORIGINATOR_CANCEL = true, LOSE_RACE = true },
  max_rounds = 6,
  pause_ms = 1000,
  rounds = 0,
}

function mcm_idv2.cause(bridge_cause, disposition, caller_ready)
  if not caller_ready then
    return nil
  end
  local causes = { string.upper(tostring(bridge_cause or "")), string.upper(tostring(disposition or "")) }
  for i = 1, 2 do
    if mcm_idv2.never[causes[i]] then
      return nil
    end
  end
  for i = 1, 2 do
    if mcm_idv2.unreachable[causes[i]] then
      return causes[i]
    end
  end
  return nil
end
-- MCM_INBOUND_DELIVERY_V2 END agent-unreachable

'''

DECIDE_ANCHOR = '''  local should_retry = false
  if bridge_cause == "NO_ANSWER" or bridge_cause == "BUSY" or bridge_cause == "REJECT" or bridge_cause == "CALL_REJECTED" then
    should_retry = true
  end

  return { succeeded = bridge_succeeded, should_retry = should_retry, disposition = disposition or dialstatus, cause = bridge_cause }
'''
DECIDE_NEW = '''  local should_retry = false
  if bridge_cause == "NO_ANSWER" or bridge_cause == "BUSY" or bridge_cause == "REJECT" or bridge_cause == "CALL_REJECTED" then
    should_retry = true
  end
  -- MCM_INBOUND_DELIVERY_V2: nobody's phone could ring (not registered, the
  -- device refused or did not reply). Retryable: the queue service offers
  -- the next person. Never when the caller hung up.
  local unreachable_cause = nil
  if not bridge_succeeded and session:getVariable("cc_agent_bridged") ~= "true" then
    unreachable_cause = mcm_idv2.cause(bridge_cause, disposition, session:ready())
    if unreachable_cause then
      should_retry = true
      freeswitch.consoleLog("notice", "MCM_INBOUND_DELIVERY_V2: no phone could ring [" .. unreachable_cause .. "] for [" .. table.concat(agent_names, ",") .. "]; asking the queue for the next person\\n")
    end
  end

  return { succeeded = bridge_succeeded, should_retry = should_retry, disposition = disposition or dialstatus, cause = bridge_cause, unreachable = unreachable_cause }
'''

RETRY_ANCHOR = '''      else
        result = bridge_result.cause or bridge_result.disposition or "NO_ANSWER"
      end

      local remaining_queue_time = queue_timeout - (os.time() - start_time)
'''
RETRY_NEW = '''      else
        result = bridge_result.cause or bridge_result.disposition or "NO_ANSWER"
      end

      -- MCM_INBOUND_DELIVERY_V2: no phone could ring. Ask the queue service
      -- again after a short pause (it skips whoever it already offered this
      -- call) rather than waiting out a whole ring window. Bounded by
      -- mcm_idv2.max_rounds and the queue timeout.
      if bridge_result and bridge_result.unreachable then
        mcm_idv2.rounds = mcm_idv2.rounds + 1
        if mcm_idv2.rounds > mcm_idv2.max_rounds then
          freeswitch.consoleLog("notice", "MCM_INBOUND_DELIVERY_V2: " .. mcm_idv2.max_rounds .. " rounds where no phone could ring; ending the queue loop\\n")
          result = bridge_result.disposition or bridge_result.cause or "UNKNOWN"
          break
        end
        if not campaign_caller then
          local next_agents = nil
          local stop_reason = nil
          while true do
            if not session:ready() then
              stop_reason = "CALLER_ABANDONED"
              break
            end
            if os.time() - start_time >= queue_timeout then
              stop_reason = "QUEUE_TIMEOUT"
              break
            end
            start_wait_media()
            if queue_wait_tick(mcm_idv2.pause_ms) then
              stop_reason = "CALLBACK_REQUESTED"
              break
            end
            next_agents = get_available_agents(queue_key, ring_strategy)
            if next_agents and #next_agents > 0 then
              break
            end
          end
          if stop_reason then
            freeswitch.consoleLog("notice", "MCM_INBOUND_DELIVERY_V2: nobody else offered (" .. stop_reason .. ")\\n")
            result = stop_reason
            break
          end
          stop_wait_media()
          agents = next_agents
          freeswitch.consoleLog("notice", "MCM_INBOUND_DELIVERY_V2: round " .. mcm_idv2.rounds .. ", ringing " .. tostring(#agents) .. " agent(s) offered next\\n")
          goto mcm_idv2_next_round
        end
      end

      local remaining_queue_time = queue_timeout - (os.time() - start_time)
'''

LABEL_ANCHOR = '''      end -- not a campaign caller
    end
  else
'''
LABEL_NEW = '''      end -- not a campaign caller
      ::mcm_idv2_next_round:: -- MCM_INBOUND_DELIVERY_V2
    end
  else
'''

EDITS = [
    ("defs", DEFS_ANCHOR, DEFS + DEFS_ANCHOR),
    ("decide", DECIDE_ANCHOR, DECIDE_NEW),
    ("retry", RETRY_ANCHOR, RETRY_NEW),
    ("label", LABEL_ANCHOR, LABEL_NEW),
]

# What the new code calls, all defined above handle_queue in the live script.
REQUIRED = [
    "local function get_available_agents(queue, strategy)",
    "local function start_wait_media()",
    "local function queue_wait_tick(ms)",
    "local function stop_wait_media()",
    "local campaign_caller = ",
    "local function bridge_all_agents(agents, queue_domain)",
    'if ring_strategy == "ring-all" then',
]


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--check", "--apply", "--revert"):
        print(__doc__)
        return 2
    path, mode = Path(sys.argv[1]), sys.argv[2]
    raw = path.read_bytes()
    text = raw.decode("utf-8")
    if b"\r\n" in raw:
        print("STOPPING: the script has CRLF line ends - not the build this patch was written for")
        return 1

    if mode == "--revert":
        if MARK not in text:
            print("   callcenter-queue.lua: not patched - nothing to revert")
            return 0
        out = text
        for name, anchor, new in EDITS:
            if out.count(new) != 1:
                print("STOPPING: edit '%s' is not there exactly once - cannot take it out" % name)
                return 1
            out = out.replace(new, anchor, 1)
        if MARK in out:
            print("STOPPING: the marker is still present after taking the edits out")
            return 1
        path.write_bytes(out.encode("utf-8"))
        print("   callcenter-queue.lua: reverted (4 edits)")
        return 0

    if MARK in text:
        print("   callcenter-queue.lua: already patched")
        return 0
    missing = [r for r in REQUIRED if r not in text]
    if missing:
        print("STOPPING: callcenter-queue.lua lacks %s - not the build this patch was written for" % ", ".join(missing))
        return 1
    # The ring-all decide anchor sits inside bridge_all_agents, the retry and
    # label anchors inside handle_queue's ring-all branch: check the order so a
    # moved block cannot be patched in the wrong function.
    pos_all = text.find("local function bridge_all_agents(agents, queue_domain)")
    pos_handle = text.find("local function handle_queue()")
    pos_ringall = text.find('if ring_strategy == "ring-all" then', pos_handle)
    out = text
    for name, anchor, new in EDITS:
        n = out.count(anchor)
        if n != 1:
            print("STOPPING: anchor '%s' found %d times, expected 1 - not the build this patch was written for" % (name, n))
            return 1
    if not (pos_all < text.find(DECIDE_ANCHOR) < pos_handle < pos_ringall < text.find(RETRY_ANCHOR) < text.find(LABEL_ANCHOR)):
        print("STOPPING: the anchors are not where this patch expects them (bridge_all_agents / ring-all loop)")
        return 1
    for name, anchor, new in EDITS:
        out = out.replace(anchor, new, 1)
    if mode == "--check":
        print("   callcenter-queue.lua: would patch (4 edits: defs, decide, retry, label)")
        return 0
    path.write_bytes(out.encode("utf-8"))
    print("   callcenter-queue.lua: patched (4 edits)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
