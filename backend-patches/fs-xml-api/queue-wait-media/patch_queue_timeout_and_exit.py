#!/usr/bin/env python3
"""
Two faults a caller sees at the end of a queue, both proved by a live top-down
test on 5 Sep 2026 (three members, 15 s ring each, 60 s queue timeout):

    0s   ring 6031   no answer
    16s  ring 5806   no answer
    33s  ring 7242   no answer
    50s  ring 6031   AGAIN            <- fault 1
    67s  QUEUE_TIMEOUT, call ends     <- fault 2

Fault 1 - a ring that cannot finish is started anyway.
    At 50 s there were 10 seconds of queue time left and the agent rings for
    15. The queue started the ring regardless, so the first agent's phone rang
    for ten seconds and was cut off mid-ring. To anyone watching it looks like
    the queue has gone back to the beginning and broken, and it burns the
    caller's last ten seconds on a ring that was never going to complete.

    Fixed by refusing to start an attempt that the queue timeout will cut off.
    The queue ends instead, which is what the remaining time actually means.

Fault 2 - the queue's own "if nobody answers" destination was ignored.
    `take_queue_exit()` was only ever called when NO agent had been free to
    ring. A caller who was offered to every agent and got no answer - the
    ordinary case - fell out of the handler and the call simply ended. The
    voicemail (or extension, or menu) the admin configured on the queue was
    never reached.

    Fixed by taking the queue's exit on a timeout from the ringing loop too.
    `take_queue_exit` is made single-shot so the paths that already call it
    cannot now send the same caller to voicemail twice.

Net effect for the queue above: three full rings, then voicemail on 1000.
"""

import hashlib
import shutil
import sys
import time

TARGET = "/etc/freeswitch/scripts/callcenter-queue.lua"
EXPECTED_MD5 = "ebdef98beca7ef3b1eebc5fbbf4dd46c"

# ---------------------------------------------------------------- fault 1

OLD_ATTEMPT = '''      if agents and #agents > 0 then
        stop_wait_media()
        local agent = agents[1]

        freeswitch.consoleLog("notice", "Attempting single agent [" .. agent.name .. "] for strategy [" .. ring_strategy .. "]\\n")
'''

NEW_ATTEMPT = '''      if agents and #agents > 0 then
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
            .. agent_ring_seconds .. "s\\n")
          result = "QUEUE_TIMEOUT"
          break
        end

        freeswitch.consoleLog("notice", "Attempting single agent [" .. agent.name .. "] for strategy [" .. ring_strategy .. "]\\n")
'''

# ---------------------------------------------------------------- fault 2

OLD_EXIT_DECL = '''local queue_exit_destination = nil
'''

NEW_EXIT_DECL = '''local queue_exit_destination = nil
-- The queue's no-answer destination is taken at most once per caller. Several
-- paths can decide the queue is over (nobody ever free, the line was full, the
-- ring loop ran out of time) and without this a caller could be sent to
-- voicemail, come back, and be sent there a second time.
local queue_exit_taken = false
'''

OLD_EXIT_HEAD = '''take_queue_exit = function()
  if not queue_exit_destination then return false end
  if not session:ready() then return false end
'''

NEW_EXIT_HEAD = '''take_queue_exit = function()
  if queue_exit_taken then return false end
  if not queue_exit_destination then return false end
  if not session:ready() then return false end
'''

OLD_VM = '''    session:execute("lua", "save-voicemail.lua")
    return true
'''
NEW_VM = '''    queue_exit_taken = true
    session:execute("lua", "save-voicemail.lua")
    return true
'''

OLD_EXT = '''    session:execute("bridge",
      "user/" .. value .. "_web@" .. domain .. ",user/" .. value .. "@" .. domain)
    return true
'''
NEW_EXT = '''    queue_exit_taken = true
    session:execute("bridge",
      "user/" .. value .. "_web@" .. domain .. ",user/" .. value .. "@" .. domain)
    return true
'''

OLD_IVR = '''    session:execute("ivr", value)
    return true
'''
NEW_IVR = '''    queue_exit_taken = true
    session:execute("ivr", value)
    return true
'''

OLD_RESULT = '''  freeswitch.consoleLog("notice", "Bridge result: " .. tostring(result) .. "\\n")
'''

NEW_RESULT = '''  freeswitch.consoleLog("notice", "Bridge result: " .. tostring(result) .. "\\n")

  -- Everybody was rung and nobody picked up. That is the ordinary way a queue
  -- ends, and until now it was the one ending that ignored the queue's own
  -- "if nobody answers" setting: the handler simply returned and the call
  -- stopped. The exit is taken here so the voicemail, extension or menu the
  -- admin chose is actually reached. take_queue_exit is single-shot, so the
  -- paths that already took it above do nothing here.
  if result == "QUEUE_TIMEOUT" then
    take_queue_exit()
  end
'''

REPLACEMENTS = [
    ("attempt guard", OLD_ATTEMPT, NEW_ATTEMPT),
    ("exit flag decl", OLD_EXIT_DECL, NEW_EXIT_DECL),
    ("exit head", OLD_EXIT_HEAD, NEW_EXIT_HEAD),
    ("exit voicemail", OLD_VM, NEW_VM),
    ("exit extension", OLD_EXT, NEW_EXT),
    ("exit ivr", OLD_IVR, NEW_IVR),
    ("timeout takes exit", OLD_RESULT, NEW_RESULT),
]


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

    patched = text
    for name, old, new in REPLACEMENTS:
        if patched.count(old) != 1:
            print("REFUSING: the %s block was found %d times, expected exactly 1"
                  % (name, patched.count(old)))
            return 1
        patched = patched.replace(old, new)

    # The faults, restated as assertions.
    if "seconds_left < agent_ring_seconds" not in patched:
        print("REFUSING: the short-ring guard is missing")
        return 1
    if patched.count("queue_exit_taken = true") != 3:
        print("REFUSING: expected the exit to be marked taken on all three destinations")
        return 1
    if patched.count("if queue_exit_taken then return false end") != 1:
        print("REFUSING: take_queue_exit is not single-shot")
        return 1
    if patched.count("take_queue_exit()") != 3:
        print("REFUSING: expected three take_queue_exit call sites")
        return 1
    # The wait-media fix from the earlier patch must survive untouched.
    if "uuid_displace %s start %s" not in patched:
        print("REFUSING: the wait-media fix is missing from this file")
        return 1

    out = "/root/mcm-patches-20260905/callcenter-queue.lua.patched2"
    with open(out, "w") as fh:
        fh.write(patched)
    print("wrote %s (%d bytes, md5 %s)"
          % (out, len(patched), hashlib.md5(patched.encode()).hexdigest()))
    print("now syntax-check it with FreeSWITCH's own lua before applying:")
    print("  cp %s /etc/freeswitch/scripts/callcenter-queue.lua.candidate" % out)
    print('  fs_cli -x "lua /etc/freeswitch/scripts/mcm-syntaxcheck.lua"')

    if not apply:
        print("\ndry run only. re-run with --apply to install.")
        return 0

    backup = "%s.bak-queue-exit-%s" % (TARGET, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(TARGET, backup)
    shutil.copy2(out, TARGET)
    print("backed up to %s" % backup)
    print("installed %s" % TARGET)
    return 0


if __name__ == "__main__":
    sys.exit(main())
