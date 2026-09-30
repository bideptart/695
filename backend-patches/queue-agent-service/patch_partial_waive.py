#!/usr/bin/env python3
"""Drop only as much of the requirement as is actually unsatisfiable.

Found by the live routing test, 9 Sep 2026. A queue that asks for Accounting
and a caller who pressed "Spanish" on the menu together produce a combined
requirement. When NOBODY on the queue holds both, the service waived the
whole thing - the caller reached anybody at all, including people who do not
handle accounting. That is more than the situation calls for.

Now the caller's own choice is dropped first: if somebody on the queue holds
the QUEUE's skills, the call stays with them and the reason says the caller's
choice could not be honoured. Only when the queue's own skills are unheld
too is everything waived, exactly as before.

Idempotent. Usage: patch_partial_waive.py /opt/queue-agent-service/queue_agent_service.py
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/opt/queue-agent-service/queue_agent_service.py"
src = open(PATH).read()
if "caller_waived" in src:
    print("already applied")
    sys.exit(0)
if '"routing": {' not in src:
    raise SystemExit("apply patch_routing_summary.py first")

old = '''        if not holders:
            waived = True
            skill_note = " (nobody on this queue holds %s%s, so the skill requirement was ignored)" % (label, bar_text)
        else:
            counted_rows = holders
            qualified = [r for r in ringable if holds_skills(r, required, bar, evaluation, chosen)]
'''
new = '''        # Drop only what cannot be met. The caller's own choice goes first:
        # a queue that asks for Accounting keeps asking for it even when
        # nobody on it speaks the language the caller pressed.
        if not holders and chosen and required:
            queue_only = [r for r in rows if holds_skills(r, required, bar, evaluation)]
            if queue_only:
                caller_waived = True
                holders = queue_only
                chosen = []
                picked = skill_label(list(caller_skills or []), rows)
                label = skill_label(required, rows)
                if len(required) > 1:
                    label = joiner.join(label.split(", "))
        if not holders:
            waived = True
            skill_note = " (nobody on this queue holds %s%s, so the skill requirement was ignored)" % (label, bar_text)
        else:
            counted_rows = holders
            qualified = [r for r in ringable if holds_skills(r, required, bar, evaluation, chosen)]
'''
n = src.count(old)
if n != 1:
    raise SystemExit("anchor matched %d times, expected 1" % n)
src = src.replace(old, new, 1)

old = '''            skill_note = " (needs %s%s%s)" % (
                label, bar_text,
                "; %d without it held back" % held_back if held_back else "")
'''
new = '''            skill_note = " (needs %s%s%s%s)" % (
                label, bar_text,
                "; nobody here holds %s, which the caller asked for" % picked if caller_waived else "",
                "; %d without it held back" % held_back if held_back else "")
'''
n = src.count(old)
if n != 1:
    raise SystemExit("note anchor matched %d times, expected 1" % n)
src = src.replace(old, new, 1)

old = '''    skill_note = ""
    counted_rows = rows
    waived = False
'''
new = '''    skill_note = ""
    counted_rows = rows
    waived = False
    caller_waived = False
    picked = ""
'''
n = src.count(old)
if n != 1:
    raise SystemExit("flag anchor matched %d times, expected 1" % n)
src = src.replace(old, new, 1)

old = '''            "dropped": bool(asks and bar <= 0),
            "waived": bool(waived),
'''
new = '''            "dropped": bool(asks and bar <= 0),
            "waived": bool(waived),
            "caller_waived": bool(caller_waived),
'''
n = src.count(old)
if n != 1:
    raise SystemExit("routing anchor matched %d times, expected 1" % n)
src = src.replace(old, new, 1)

# The record keeps what the caller ASKED for, even when it could not be
# honoured; caller_waived is what says it was not.
old = '''            "caller": skill_names_list(chosen, rows),
'''
new = '''            "caller": skill_names_list(list(caller_skills or []), rows),
'''
n = src.count(old)
if n != 1:
    raise SystemExit("caller-record anchor matched %d times, expected 1" % n)
src = src.replace(old, new, 1)

open(PATH, "w").write(src)
print("applied")
