#!/usr/bin/env python3
"""Ring an agent for the shortest of their own ring time, the queue's ring time
for them, and the queue's per-attempt limit (audit row 2.13, script half).

Target (the live queue script on the switch):
    /etc/freeswitch/scripts/callcenter-queue.lua
Pair: patch_queue_member_ring.py (the router half, which sets the variables
this reads). FreeSWITCH's `lua` dialplan application compiles the script from
disk on every call, so this needs no restart and no reload: the next queue
call runs the new text.

Why
---
resolve_agent_timeout() returned the member's own queue `timeout` when the
row had one, else `call_timeout` (cc_call_timeout, else a fixed 45 s). The
person's own ring time - what their Call Rules say, what a direct call to
them honours - was never consulted, and the queue's per-attempt limit only
counted when the dialplan set it, which it did for campaigns alone.

What this does
--------------
For an inbound queue caller, each leg rings for the shortest of:
  * the queue's ring time for this member (user_detail.timeout, as before),
  * the person's own ring time (cc_member_ring=<ext>:<sec>,... from the router),
  * the queue's per-attempt limit (cc_call_timeout, only when actually set).
Nothing set anywhere: call_timeout exactly as before (45 s unless the dialplan
said otherwise). Never under 5 s. Campaign callers are untouched: their ring
time is the campaign's own, as before. Ring-all keeps the longest leg as the
attempt length, as before.

Apply / check
-------------
    python3 patch_lua_agent_leg_timeout.py --check [LUA_PATH]
    python3 patch_lua_agent_leg_timeout.py [LUA_PATH]
Idempotent, asserts the anchor once, backs up, syntax-checks with luac -p
(aborts and restores the backup if that fails).
"""
import io
import os
import shutil
import subprocess
import sys
import time

DEFAULT_TARGET = "/etc/freeswitch/scripts/callcenter-queue.lua"
APPLIED_MARKER = 'session:getVariable("cc_member_ring")'

OLD = '''local function resolve_agent_timeout(agent)
  -- The campaign's ring time is the truth for its own calls.
  if campaign_caller then
    return call_timeout
  end
  if agent and agent.user_detail then
    local agent_timeout = tonumber(agent.user_detail.timeout)
    if agent_timeout and agent_timeout > 0 then
      return agent_timeout
    end
  end

  return call_timeout
end
'''

NEW = '''-- How long each member's own phone rings, as the router read it from their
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
'''


def luac():
    for name in ("luac", "luac5.4", "luac5.3", "luac5.2"):
        path = shutil.which(name)
        if path:
            return path
    return None


def syntax_ok(path):
    tool = luac()
    if not tool:
        raise SystemExit("ABORT: no luac on this host to syntax-check the result (apt install lua5.4, or check on the switch)")
    result = subprocess.run([tool, "-p", path], capture_output=True, text=True)
    if result.returncode != 0:
        print(result.stderr.strip())
    return result.returncode == 0


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    target = args[0] if args else DEFAULT_TARGET
    if not os.path.isfile(target):
        raise SystemExit("ABORT: not found: %s" % target)
    with io.open(target, "r", encoding="utf-8") as fh:
        src = fh.read()
    if APPLIED_MARKER in src:
        print("already applied, no-op")
        return
    if src.count(OLD) != 1:
        raise SystemExit("ABORT: expected one resolve_agent_timeout anchor, found %d" % src.count(OLD))
    # The new text calls these, and Lua resolves a local only if it is
    # declared earlier in the file: both must already sit above the anchor.
    anchor_at = src.index(OLD)
    for needed in ("local function resolve_agent_extension(agent)", "local campaign_caller ="):
        if src.count(needed) != 1 or src.index(needed) > anchor_at:
            raise SystemExit("ABORT: %r must be declared exactly once, above resolve_agent_timeout" % needed)
    out = src.replace(OLD, NEW, 1)
    if out.count(APPLIED_MARKER) != 1 or out.count("local function resolve_agent_timeout(agent)") != 1:
        raise SystemExit("ABORT: result did not contain the expected markers")
    if check_only:
        print("check ok: anchor matched once, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-leg-timeout-%s" % (target, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    if not syntax_ok(target):
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: luac -p failed, restored backup")
    print("applied. backup: %s" % backup)
    print("no restart needed: the next queue call compiles the script from disk.")


if __name__ == "__main__":
    main()
