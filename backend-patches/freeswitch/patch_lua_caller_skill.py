#!/usr/bin/env python3
"""callcenter-queue.lua passes the caller's chosen skill to the agent picker.

Step 4 of queue routing. The dialplan sets `cc_selected_skill=<skill id>` on
a call that came through a menu key marked "caller needs <skill>". This makes
the script read it and add `skill=<id>` to the agents request, so the picker
can require it for this call. No variable: the request is unchanged.

Idempotent. Usage: patch_lua_caller_skill.py /etc/freeswitch/scripts/callcenter-queue.lua
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/etc/freeswitch/scripts/callcenter-queue.lua"
src = open(PATH).read()
if "cc_selected_skill" in src:
    print("already applied")
    sys.exit(0)


def replace_once(old, new, what):
    global src
    n = src.count(old)
    if n != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, n))
    src = src.replace(old, new)


replace_once(
    'local queue_exten = session:getVariable("cc_queue_exten") or "unknown"\n',
    'local queue_exten = session:getVariable("cc_queue_exten") or "unknown"\n'
    '-- What the caller chose on the menu ("press 2 for Spanish"): a skill id the\n'
    '-- picker must require for this call. Set by the dialplan; empty otherwise.\n'
    'local selected_skill = session:getVariable("cc_selected_skill") or ""\n',
    "local",
)
replace_once(
    '  if caller_number and caller_number ~= "" and caller_number ~= "unknown" then\n'
    '    table.insert(query_params, "caller=" .. urlencode(caller_number))\n'
    '  end\n',
    '  if caller_number and caller_number ~= "" and caller_number ~= "unknown" then\n'
    '    table.insert(query_params, "caller=" .. urlencode(caller_number))\n'
    '  end\n'
    '  if selected_skill and selected_skill ~= "" then\n'
    '    table.insert(query_params, "skill=" .. urlencode(selected_skill))\n'
    '  end\n',
    "query param",
)
open(PATH, "w").write(src)
print("applied")
