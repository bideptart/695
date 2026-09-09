#!/usr/bin/env python3
"""callcenter-queue.lua stamps how the call was routed, for the call record.

Step 6 of queue routing (reporting). Every answer from the agent picker now
carries a `routing` block (round, rounds, skills, caller, bar, dropped,
waived, held, priority) and a reason in words. This writes them onto the
caller's channel as cc_route_* variables on EVERY poll, so the values the
CDR ends up with are those of the last answer - the one that produced the
agent who picked up, or the last one before the queue gave up. Two counters
accumulate across polls: cc_route_polls and cc_route_held.

Nothing else in the script changes; mod_xml_cdr writes every channel variable
into the CDR file, and /opt/cdr-ingest.py reads them from there.

Idempotent. Usage: patch_lua_route_stamp.py /etc/freeswitch/scripts/callcenter-queue.lua
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/etc/freeswitch/scripts/callcenter-queue.lua"
src = open(PATH).read()
if "cc_route_polls" in src:
    print("already applied")
    sys.exit(0)
if "cc_selected_skill" not in src:
    raise SystemExit("apply patch_lua_caller_skill.py first")


def replace_once(old, new, what):
    global src
    n = src.count(old)
    if n != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, n))
    src = src.replace(old, new)


replace_once(
    'local selected_skill = session:getVariable("cc_selected_skill") or ""\n',
    'local selected_skill = session:getVariable("cc_selected_skill") or ""\n'
    '-- How the call was routed, for the call record: counted across polls here,\n'
    '-- the rest stamped from each answer (see stamp_route below).\n'
    'local route_polls = 0\n'
    'local route_held = 0\n',
    "locals",
)

replace_once(
    '  local told_timeout = tonumber(data.queue_timeout)\n'
    '  if told_timeout and told_timeout > 0 then\n'
    '    queue_timeout = told_timeout\n'
    '  end\n'
    '\n'
    '  return data.agents or {}\n',
    '  local told_timeout = tonumber(data.queue_timeout)\n'
    '  if told_timeout and told_timeout > 0 then\n'
    '    queue_timeout = told_timeout\n'
    '  end\n'
    '\n'
    '  -- What the picker decided, on the channel for the call record. The last\n'
    '  -- answer before an agent picks up (or the queue gives up) is what stays.\n'
    '  route_polls = route_polls + 1\n'
    '  local r = data.routing\n'
    '  if type(r) == "table" then\n'
    '    route_held = route_held + (tonumber(r.held) or 0)\n'
    '    session:setVariable("cc_route_round", tostring(r.round or ""))\n'
    '    session:setVariable("cc_route_rounds", tostring(r.rounds or ""))\n'
    '    session:setVariable("cc_route_skills", type(r.skills) == "table" and table.concat(r.skills, "|") or "")\n'
    '    session:setVariable("cc_route_caller_skill", type(r.caller) == "table" and table.concat(r.caller, "|") or "")\n'
    '    session:setVariable("cc_route_bar", tostring(r.bar or ""))\n'
    '    session:setVariable("cc_route_dropped", r.dropped and "true" or "false")\n'
    '    session:setVariable("cc_route_waived", r.waived and "true" or "false")\n'
    '    session:setVariable("cc_route_priority", tostring(r.priority or ""))\n'
    '  end\n'
    '  session:setVariable("cc_route_polls", tostring(route_polls))\n'
    '  session:setVariable("cc_route_held", tostring(route_held))\n'
    '  if data.reason then\n'
    '    session:setVariable("cc_route_reason", string.sub(tostring(data.reason), 1, 200))\n'
    '  end\n'
    '\n'
    '  return data.agents or {}\n',
    "stamp",
)
open(PATH, "w").write(src)
print("applied")
