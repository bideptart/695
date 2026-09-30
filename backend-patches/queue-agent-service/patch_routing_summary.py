#!/usr/bin/env python3
"""The picker says, in data, how it decided - for the call record.

Step 6 of queue routing (reporting). Every answer already carries a reason in
words; this adds a `routing` block the queue script can stamp on the call:

    routing: {
        round, rounds,         # which widening round this answer is from
        skills: [names],       # what the queue asked for
        caller: [names],       # what the caller chose on the menu
        bar,                   # minimum stars in this round (0 = dropped)
        dropped, waived,       # requirement dropped by widening / ignored
                               # because nobody on the queue holds it
        held,                  # people held back for another caller (priority)
        priority               # this queue's priority
    }

Idempotent. Usage: patch_routing_summary.py /opt/queue-agent-service/queue_agent_service.py
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/opt/queue-agent-service/queue_agent_service.py"
src = open(PATH).read()
if '"routing": {' in src:
    print("already applied")
    sys.exit(0)
if "def apply_priority(" not in src:
    raise SystemExit("apply patch_queue_priority.py first")


def replace_once(old, new, what):
    global src
    n = src.count(old)
    if n != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, n))
    src = src.replace(old, new)


replace_once(
    '''def skill_label(required, rows):
''',
    '''def skill_names_list(ids, rows):
    """Names for these skill ids where any row knows them, else the ids."""
    names = {}
    for row in rows:
        detail = _as_json(row.get("user_detail")) or {}
        known = detail.get("skill_names")
        if isinstance(known, str):
            try:
                known = json.loads(known)
            except Exception:
                known = None
        if isinstance(known, dict):
            for key, value in known.items():
                if value and str(key) not in names:
                    names[str(key)] = str(value)
    return [names.get(str(skill), str(skill)) for skill in ids or []]


def skill_label(required, rows):
''',
    "names helper",
)

replace_once(
    '''    skill_note = ""
    counted_rows = rows
    if asks and bar <= 0:
''',
    '''    skill_note = ""
    counted_rows = rows
    waived = False
    if asks and bar <= 0:
''',
    "waived flag",
)
replace_once(
    '''        if not holders:
            skill_note = " (nobody on this queue holds %s%s, so the skill requirement was ignored)" % (label, bar_text)
''',
    '''        if not holders:
            waived = True
            skill_note = " (nobody on this queue holds %s%s, so the skill requirement was ignored)" % (label, bar_text)
''',
    "waived set",
)

replace_once(
    '''        "reason": explain(counted_rows, ordered, strategy, step_index, ring_count,
                          skipped_as_tried, now, wrap_default) + skill_note + rating_note,
    }
''',
    '''        "reason": explain(counted_rows, ordered, strategy, step_index, ring_count,
                          skipped_as_tried, now, wrap_default) + skill_note + rating_note,
        # For the call record: what was asked, at what bar, in which round.
        "routing": {
            "round": step_index + 1,
            "rounds": ring_count,
            "skills": skill_names_list(required, rows),
            "caller": skill_names_list(chosen, rows),
            "bar": int(bar) if asks else 0,
            "dropped": bool(asks and bar <= 0),
            "waived": bool(waived),
        },
    }
''',
    "routing block",
)

replace_once(
    '''            "changes_in_seconds": decision["changes_in_seconds"],
            "reason": decision["reason"],
        }
''',
    '''            "changes_in_seconds": decision["changes_in_seconds"],
            "reason": decision["reason"],
            "routing": dict(decision.get("routing") or {}, held=len(held), priority=priority),
        }
''',
    "payload",
)

open(PATH, "w").write(src)
print("applied")
