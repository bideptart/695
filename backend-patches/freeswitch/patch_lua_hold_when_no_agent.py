#!/usr/bin/env python3
"""CC-10, part 3 of 3. Honour "Hold callers when no one is on duty".

THE SETTING
  Admin > Phone system > Call queues > a queue:

    On  - callers wait until somebody comes on duty, or until the timeout
          sends them to the failover
    Off - they go to the failover as soon as the last agent leaves

  Every queue holds today, in both positions, because the only readers of the
  stored key feed mod_callcenter and mod_callcenter is not loaded on 181.

WHAT THIS ADDS, AND THE DISTINCTION THAT MATTERS
  Two facts arrive from the dialplan and the picker:

    cc_hold_when_no_agent   1 hold (default, today's behaviour), 0 leave
                            set by queue_media.py - CC-10 part 1
    data.on_duty            how many people are SIGNED IN to this queue,
                            busy ones included - CC-10 part 2

  The script already knew when nobody was FREE; that is what sends it into the
  hold loop. Acting on that would have been a regression, because a queue with
  three people all on calls would have started sending its callers to
  voicemail. "Nobody is free" and "nobody is on duty" are different questions
  and this only ever acts on the second.

  Checked twice: once before the wait begins, and once on every poll, so a
  queue whose last person signs out while somebody is already waiting sends
  that caller on rather than holding them to the timeout.

  The destination is take_queue_exit(), which is the queue's own failover and
  already exists - it is what the queue timeout uses. No new destination, no
  new audio, nothing to configure.

WHAT IS DELIBERATELY UNCHANGED
  * cc_hold_when_no_agent absent or "1"  -> every behaviour exactly as today.
    An old dialplan that does not set the variable therefore cannot change how
    a queue behaves.
  * A queue with nobody free but somebody on duty -> holds, as today.
  * A queue with no failover configured -> take_queue_exit() returns false and
    the caller waits exactly as they do now. Sending somebody nowhere is worse
    than making them wait.
  * Campaign callers -> untouched. An answered campaign customer already has
    its own budget (cc_no_agent_timeout) and its own abandon path, and this
    setting is an inbound-queue setting.

IDEMPOTENT
  The token `hold_when_no_agent` is looked for first; a second run exits 0
  having changed nothing. Every anchor must match exactly once or nothing is
  written.

USAGE
  patch_lua_hold_when_no_agent.py <path-to-callcenter-queue.lua>

  ALWAYS against a local copy first, then `luac -p` it, then copy it over. The
  live file is 181:/etc/freeswitch/scripts/callcenter-queue.lua (host path;
  /etc/freeswitch is the one directory mounted into mcm-freeswitch). FreeSWITCH
  reads the script fresh for every queue call, so there is no restart - and a
  syntax error is therefore every queue call on the platform, which is why
  apply-hold-when-no-agent.sh checks it twice before it lands.
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/etc/freeswitch/scripts/callcenter-queue.lua"
src = open(PATH).read()

if "hold_when_no_agent" in src:
    print("already applied")
    sys.exit(0)
if "take_queue_exit" not in src:
    raise SystemExit("this script has no take_queue_exit; wrong file or a much older build")
if "callback_position" not in src:
    raise SystemExit("this script predates the picker's position field; wrong file")


def replace_once(old, new, what):
    global src
    n = src.count(old)
    if n != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, n))
    src = src.replace(old, new, 1)


# 1. The setting, and somewhere to keep the picker's count.
replace_once(
    'local no_agent_timeout = tonumber(session:getVariable("cc_no_agent_timeout")) or 5\n',
    'local no_agent_timeout = tonumber(session:getVariable("cc_no_agent_timeout")) or 5\n'
    '-- "Hold callers when no one is on duty" (queue setting, default on).\n'
    '-- Off: the caller goes to this queue\'s failover as soon as the room is\n'
    '-- empty, instead of holding until the queue timeout. An absent variable is\n'
    '-- "hold", which is what every queue did before this existed, so an older\n'
    '-- dialplan cannot change any queue\'s behaviour.\n'
    'local hold_when_no_agent = (session:getVariable("cc_hold_when_no_agent") or "1") ~= "0"\n'
    '-- How many people are SIGNED IN to this queue, from the picker. nil until\n'
    '-- it has answered once. Not the same as how many are free: nobody free is\n'
    '-- an ordinary busy queue and must keep holding.\n'
    'local agents_on_duty = nil\n',
    "settings",
)

# 2. Keep the count from every answer, beside the other things read off it.
replace_once(
    '  callback_position = tonumber(data.position)\n',
    '  callback_position = tonumber(data.position)\n'
    '  -- Who is on duty at all, for "Hold callers when no one is on duty".\n'
    '  agents_on_duty = tonumber(data.on_duty)\n',
    "keep on_duty",
)

# 3. The shared test. It MUST be declared before wait_for_agents_with_moh, not
#    after: a local declared below a function is invisible inside it, which is
#    the exact trap this file's own comment at the top records having fallen
#    into once already (see the note above `take_queue_exit`).
replace_once(
    '-- Function to wait for agents with MOH polling\n'
    'local function wait_for_agents_with_moh()\n',
    '-- Is this queue empty AND told not to hold? Only then is a waiting caller\n'
    '-- sent on. Every uncertain answer holds:\n'
    '--   * the setting is on (or absent)          -> hold, as today\n'
    '--   * the picker has not said yet (nil)      -> hold\n'
    '--   * somebody is on duty, busy or not       -> hold\n'
    '--   * this is a campaign customer            -> hold; they have their own\n'
    '--                                               budget and abandon path\n'
    'local function room_is_empty_and_told_not_to_hold()\n'
    '  if hold_when_no_agent then return false end\n'
    '  if campaign_caller then return false end\n'
    '  if agents_on_duty == nil then return false end\n'
    '  return agents_on_duty <= 0\n'
    'end\n'
    '\n'
    '-- Function to wait for agents with MOH polling\n'
    'local function wait_for_agents_with_moh()\n',
    "test",
)

# 4. Before the wait begins.
replace_once(
    '  if not agents or #agents == 0 then\n'
    '    freeswitch.consoleLog("notice", "No agents immediately available, '
    'entering MOH wait loop for [" .. queue_key .. "]\\n")\n',
    '  if not agents or #agents == 0 then\n'
    '    -- Nobody free. If nobody is on DUTY either and this queue was told not\n'
    '    -- to hold, the caller goes to its failover now instead of listening to\n'
    '    -- hold music nobody will ever answer.\n'
    '    if room_is_empty_and_told_not_to_hold() then\n'
    '      freeswitch.consoleLog("notice", "Nobody on duty in [" .. queue_key .. '
    '"] and this queue does not hold; sending the caller to its failover\\n")\n'
    '      publish_event("member-queue-no-duty", { on_duty = "0" })\n'
    '      if take_queue_exit() then\n'
    '        return "NO_DUTY_EXIT"\n'
    '      end\n'
    '      -- No failover configured. Holding is then the only thing left that\n'
    '      -- is not hanging up on somebody, so it holds, exactly as today.\n'
    '      freeswitch.consoleLog("warn", "Queue [" .. queue_key .. "] does not hold '
    'but has no failover to send the caller to; holding\\n")\n'
    '    end\n'
    '    freeswitch.consoleLog("notice", "No agents immediately available, '
    'entering MOH wait loop for [" .. queue_key .. "]\\n")\n',
    "before the wait",
)

# 5. And on every poll, so a caller is not held by a room that emptied after
#    they joined.
replace_once(
    '    if agents and #agents > 0 then\n'
    '      stop_wait_media()\n'
    '      return agents, nil\n'
    '    end\n'
    '\n'
    '    -- Sleep for poll_interval before next check\n',
    '    if agents and #agents > 0 then\n'
    '      stop_wait_media()\n'
    '      return agents, nil\n'
    '    end\n'
    '\n'
    '    -- The last person signed out while this caller was already waiting.\n'
    '    if room_is_empty_and_told_not_to_hold() then\n'
    '      freeswitch.consoleLog("notice", "The last person left [" .. queue_key .. '
    '"]; this queue does not hold, sending the waiting caller to its failover\\n")\n'
    '      stop_wait_media()\n'
    '      publish_event("member-queue-no-duty", { on_duty = "0", '
    'wait_time = tostring(os.time() - start_time) })\n'
    '      if take_queue_exit() then\n'
    '        return nil, "NO_DUTY_EXIT"\n'
    '      end\n'
    '      -- Nowhere to send them. Carry on waiting rather than drop them.\n'
    '      start_wait_media()\n'
    '    end\n'
    '\n'
    '    -- Sleep for poll_interval before next check\n',
    "during the wait",
)

# 6. And handle_queue must return on that reason rather than falling into the
#    timeout branch, which would play "no agents are available" over a caller
#    take_queue_exit has already sent to voicemail.
replace_once(
    '    if wait_reason == "NO_AGENT_TIMEOUT" then\n'
    '      abandon_campaign_caller("NO_AGENT_TIMEOUT", os.time() - current_epoch)\n'
    '      return "NO_AGENT_TIMEOUT"\n'
    '    end\n',
    '    if wait_reason == "NO_AGENT_TIMEOUT" then\n'
    '      abandon_campaign_caller("NO_AGENT_TIMEOUT", os.time() - current_epoch)\n'
    '      return "NO_AGENT_TIMEOUT"\n'
    '    end\n'
    '    -- The caller has already been sent to the queue\'s failover because the\n'
    '    -- room emptied. Returning here keeps the "no agents are available"\n'
    '    -- message below from playing over the top of it.\n'
    '    if wait_reason == "NO_DUTY_EXIT" then\n'
    '      return "NO_DUTY_EXIT"\n'
    '    end\n',
    "return on the exit",
)

open(PATH, "w").write(src)
print("applied")
