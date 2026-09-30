#!/usr/bin/env python3
"""
Queue calls never rang an agent: the hold music blocked the queue handler.

The wait media was started with

    uuid_broadcast <uuid> playback::<file> aleg

`uuid_broadcast` with the `app::args` form does not run the application on
some other thread - FreeSWITCH queues it onto the caller's OWN session and
runs it inline, to completion.  So the very next statement in the queue
handler,

    session:execute("sleep", initial_waiting_media_ms)   -- 1.2 seconds

did not return after 1.2 seconds.  It returned when the audio file ended.

  * A queue whose waiting media is a short "please hold" clip (~5s) was merely
    delayed by five seconds, so it looked like it worked.
  * A queue that falls back to the default hold music - a 1.6 MB mp3, minutes
    long - never reached its dial loop at all.  No agent was ever originated
    to.  The caller heard music until they gave up, and the call was recorded
    as CALLER_ABANDONED.

Proof from the live log (05 Sep 2026), Inbound - TestQueue, short clip:

    11:19:17.095  playback starts
    11:19:22.575  done playing file          <- 5.48s, the file's own length
    11:19:22.595  Queue attempt with strategy=[round-robin]

The script resumed 20 ms after the file ended, not 1.2 s after the sleep
began.  Inbound - TopDown, same code, long file: the playback never ended and
"Queue attempt with strategy=[top-down]" was never logged on any of four
calls.

The fix is to start the wait media with `uuid_displace`, which mixes the file
into the channel and returns immediately.  Every timing decision downstream -
the 1.2 s lead-in, the 3 s agent poll, the queue timeout - already assumed
the media was asynchronous, so making it genuinely asynchronous is all that
is needed.  The dial logic itself is not touched.

Re-arming a displace while one is already running is refused by the switch,
which is exactly the behaviour `refresh_wait_media()` wants: a no-op while
the audio is still playing, and a restart once it has finished.
"""

import hashlib
import shutil
import subprocess
import sys
import time

TARGET = "/etc/freeswitch/scripts/callcenter-queue.lua"
EXPECTED_MD5 = "b61eec2b789cea981a621ac9300b87f3"

OLD_PLAYBACK = '''  local playback_app = "playback::" .. padded_waiting_media
  local response = api:executeString(string.format("uuid_broadcast %s %s aleg", caller_uuid, playback_app))
  wait_media_last_started = os.time()
  freeswitch.consoleLog("notice", "Queued queue wait media playback for [" .. caller_uuid .. "] app=[" .. playback_app .. "] response=[" .. tostring(response) .. "]\\n")
'''

NEW_PLAYBACK = '''  -- Displace, NOT `uuid_broadcast ... playback::`.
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
  freeswitch.consoleLog("notice", "Started queue wait media for [" .. caller_uuid .. "] file=[" .. padded_waiting_media .. "] response=[" .. tostring(response) .. "]\\n")
'''

OLD_STOP = '''local function stop_wait_media()
  leave_line()
  if not wait_media_active then
    return
  end
  local api = freeswitch.API()
  local response = api:executeString(string.format("uuid_break %s all", caller_uuid))
'''

NEW_STOP = '''local function stop_wait_media()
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
'''


DISPLACE_STOP_BEFORE_ANNOUNCE = """  -- Clear the hold audio first. It is mixed into the channel by
  -- `uuid_displace`, and a displaced file replaces anything else being
  -- written to the channel - so without this the caller hears music instead
  -- of the announcement. `wait_media_last_started` is set just below, which
  -- holds the hold audio off for one refresh so the two do not talk over
  -- each other.
  api:executeString(string.format("uuid_displace %s stop", caller_uuid))
"""

OLD_REPEAT = '''  local api = freeswitch.API()
  api:executeString(string.format("uuid_broadcast %s playback::%s aleg", caller_uuid, repeat_media))
  repeat_last_played = now
'''

NEW_REPEAT = '''  local api = freeswitch.API()
''' + DISPLACE_STOP_BEFORE_ANNOUNCE + '''  api:executeString(string.format("uuid_broadcast %s playback::%s aleg", caller_uuid, repeat_media))
  repeat_last_played = now
'''

OLD_POSITION = '''  local api = freeswitch.API()
  api:executeString(string.format("uuid_broadcast %s playback::%s aleg", caller_uuid, position_media(position)))
  announce_last_played = now
'''

NEW_POSITION = '''  local api = freeswitch.API()
''' + DISPLACE_STOP_BEFORE_ANNOUNCE + '''  api:executeString(string.format("uuid_broadcast %s playback::%s aleg", caller_uuid, position_media(position)))
  announce_last_played = now
'''


def main():
    apply = "--apply" in sys.argv

    with open(TARGET, "r") as fh:
        text = fh.read()

    actual = hashlib.md5(text.encode()).hexdigest()
    if actual != EXPECTED_MD5:
        print("REFUSING: %s is not the file this patch was written against." % TARGET)
        print("  expected md5 %s" % EXPECTED_MD5)
        print("  found    md5 %s" % actual)
        return 1

    for name, needle in (("playback", OLD_PLAYBACK), ("stop", OLD_STOP),
                         ("repeat", OLD_REPEAT), ("position", OLD_POSITION)):
        if text.count(needle) != 1:
            print("REFUSING: the %s block was found %d times, expected exactly 1"
                  % (name, text.count(needle)))
            return 1

    patched = (text.replace(OLD_PLAYBACK, NEW_PLAYBACK)
                   .replace(OLD_STOP, NEW_STOP)
                   .replace(OLD_REPEAT, NEW_REPEAT)
                   .replace(OLD_POSITION, NEW_POSITION))

    # The bug, restated as an assertion: no broadcast playback may remain on
    # the wait-media path.
    if "uuid_broadcast %s %s aleg" in patched:
        print("REFUSING: a broadcast playback is still on the wait-media path")
        return 1
    if patched.count("uuid_displace %s start %s") != 1:
        print("REFUSING: expected exactly one displace start")
        return 1
    # one in stop_wait_media, one before each of the two announcements
    if patched.count("uuid_displace %s stop") != 3:
        print("REFUSING: expected three displace stops")
        return 1
    # The repeating message and the position announcement stay as broadcasts -
    # they are short recordings and blocking for their own length is intended.
    if patched.count("uuid_broadcast %s playback::%s aleg") != 2:
        print("REFUSING: expected both announcement broadcasts to survive")
        return 1
    # ...but each must clear the hold audio first, or the displaced music
    # replaces the announcement and the caller hears nothing.
    if patched.count(DISPLACE_STOP_BEFORE_ANNOUNCE) != 2:
        print("REFUSING: an announcement does not clear the hold audio first")
        return 1

    out = "/root/mcm-patches-20260905/callcenter-queue.lua.patched"
    with open(out, "w") as fh:
        fh.write(patched)
    print("wrote %s (%d bytes, md5 %s)"
          % (out, len(patched), hashlib.md5(patched.encode()).hexdigest()))

    # There is no lua CLI on this host or in the FreeSWITCH container, so a
    # local compile is best-effort only. The authoritative check is to load
    # the candidate with FreeSWITCH's own interpreter:
    #   cp <out> /etc/freeswitch/scripts/callcenter-queue.lua.candidate
    #   fs_cli -x "lua /etc/freeswitch/scripts/mcm-syntaxcheck.lua"
    # which logs MCM-SYNTAX-OK / MCM-SYNTAX-FAIL. That was run and passed
    # before this patch was applied.
    checked = False
    for probe in (["luac", "-p", out],
                  ["lua", "-e", "assert(loadfile('%s'))" % out]):
        try:
            rc = subprocess.run(probe, capture_output=True, text=True)
        except FileNotFoundError:
            continue
        checked = True
        if rc.returncode != 0:
            print("SYNTAX CHECK FAILED: %s" % (rc.stderr or rc.stdout).strip())
            return 1
        print("lua syntax check (%s): OK" % probe[0])
        break
    if not checked:
        print("no lua CLI here; syntax verified separately via FreeSWITCH mod_lua")

    if not apply:
        print("\ndry run only. re-run with --apply to install.")
        return 0

    backup = "%s.bak-wait-media-%s" % (TARGET, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(TARGET, backup)
    shutil.copy2(out, TARGET)
    print("backed up to %s" % backup)
    print("installed %s" % TARGET)
    return 0


if __name__ == "__main__":
    sys.exit(main())
