#!/usr/bin/env python3
"""The queue script tells a waiting caller roughly how long.

"Tell them roughly how long" is a queue setting the switch never acted on.
The estimate comes from the agent picker on every poll
(estimated_wait_seconds); this speaks it on its own timer, the same way the
position announcement works, and using the same stock prompt the platform
already ships:

    "the estimated hold time is" + N + "minutes"

Rules, all of them chosen so the caller is never told something silly:
  * nothing is said while the estimate is unknown (nobody on duty) or zero;
  * anything under a minute is spoken as one minute, and over thirty is not
    spoken at all - a number that large is a guess, not information;
  * it never plays in the same tick as the repeating message or the position,
    so the caller hears one thing at a time.

Idempotent. Usage: patch_lua_wait_estimate.py /etc/freeswitch/scripts/callcenter-queue.lua
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/etc/freeswitch/scripts/callcenter-queue.lua"
src = open(PATH).read()
if "announce_wait" in src:
    print("already applied")
    sys.exit(0)
if "cc_route_polls" not in src:
    raise SystemExit("apply patch_lua_route_stamp.py first")


def replace_once(old, new, what):
    global src
    n = src.count(old)
    if n != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, n))
    src = src.replace(old, new)


# 1. Settings and state, next to the position announcement's own.
replace_once(
    'local announce_last_played = 0\n',
    'local announce_last_played = 0\n'
    '-- "The estimated hold time is N minutes." On only when the dialplan says\n'
    '-- this queue wants it. The number itself comes from the agent picker, which\n'
    '-- is the only thing that knows the line, the people on duty and how long\n'
    '-- this queue\'s calls take.\n'
    'local announce_wait = (session:getVariable("cc_announce_wait") or "") == "1"\n'
    'local wait_estimate_seconds = nil\n'
    'local wait_announce_last_played = 0\n'
    'local wait_sounds = "/etc/freeswitch/sounds/en/us/callie/"\n'
    'local wait_max_minutes = 30\n',
    "locals",
)

# 2. Keep the latest estimate from every answer.
replace_once(
    '  route_polls = route_polls + 1\n',
    '  -- The picker\'s own estimate for this caller, kept for the announcement.\n'
    '  local told_wait = tonumber(data.estimated_wait_seconds)\n'
    '  wait_estimate_seconds = told_wait\n'
    '  route_polls = route_polls + 1\n',
    "keep estimate",
)

# 3. The announcement, mirroring play_position.
replace_once(
    '''local function refresh_wait_media()
''',
    '''-- "The estimated hold time is N minutes", on its own timer. Silence whenever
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
  freeswitch.consoleLog("notice", "Told caller [" .. caller_uuid .. "] the wait is about " .. minutes .. " minute(s) in queue [" .. queue_key .. "]\\n")
end

local function refresh_wait_media()
''',
    "helper",
)

# 4. Call it on the same tick as the others.
replace_once(
    '  play_repeat_media()\n  play_position()\n',
    '  play_repeat_media()\n  play_position()\n  play_wait_estimate()\n',
    "call",
)

open(PATH, "w").write(src)
print("applied")
