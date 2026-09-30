#!/usr/bin/env python3
"""Widening lowers the skill bar as it adds tiers.

Step 3 of queue routing. Step 2 made a queue ask for skills and ring the
best-rated free holder first, waiting for a busy holder rather than
dropping the requirement. With "Widen the ring" switched on, the queue now
widens in lockstep on both axes every `widen_after_seconds`:

    ring 1   tier 1              skills at min_stars or better
    ring 2   tiers 1-2           skills at 1 star or better  (skipped when min_stars is 1)
    ring 3   tiers 1-3           no skill requirement
    ...      further tiers       no skill requirement

People are added, never swapped out. The number of rings is whichever axis
is longer, so a queue with three tiers and no skills widens exactly as it
did before this patch, and a queue with skills but one tier reaches
everybody in two or three rings.

With widening OFF the requirement holds for the whole wait (step 2
behaviour). Nobody on the queue holding the skill at the current bar still
means the bar is ignored for that ring, with the reason saying so.

Idempotent. Usage: patch_widen_skills.py /opt/queue-agent-service/queue_agent_service.py
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/opt/queue-agent-service/queue_agent_service.py"
src = open(PATH).read()

if "def skill_stages(" in src:
    print("already applied")
    sys.exit(0)
if "def queue_routing(" not in src:
    raise SystemExit("apply patch_required_skills.py first")


def replace_once(old, new, what):
    global src
    n = src.count(old)
    if n != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, n))
    src = src.replace(old, new)


replace_once(
    '''def skill_label(required, rows):
''',
    '''def skill_stages(min_stars):
    """The bars the ring passes through as it widens: the queue's own minimum,
    then one star (only when the minimum was higher), then no requirement (0)."""
    stages = [max(1, min(5, int(min_stars or 1)))]
    if stages[0] > 1:
        stages.append(1)
    stages.append(0)
    return stages


def skill_label(required, rows):
''',
    "skill_stages",
)

# The ring count and the current bar now come from both axes.
replace_once(
    '''    levels = sorted({(tiers.get(r.get("name")) or {}).get("level", 0) for r in rows})
    if not levels:
        levels = [0]
    if not widen:
        # Widening is off for this queue: every tier is open from the start.
        step_index = len(levels) - 1
    elif step_seconds > 0:
        step_index = int(max(0, waited_seconds) // step_seconds)
    else:
        step_index = 0
    step_index = min(step_index, len(levels) - 1)
    open_level = levels[step_index]
''',
    '''    levels = sorted({(tiers.get(r.get("name")) or {}).get("level", 0) for r in rows})
    if not levels:
        levels = [0]
    required = list(required_skills or [])
    # With widening on, the skill bar drops one notch per ring while the next
    # tier is added; both axes advance together, so the ladder is as long as
    # the longer of the two. With widening off the bar never moves.
    stages = skill_stages(min_stars) if (required and widen) else [min_stars if required else 0]
    ring_count = max(len(levels), len(stages))
    if not widen:
        # Widening is off for this queue: every tier is open from the start.
        step_index = len(levels) - 1
    elif step_seconds > 0:
        step_index = int(max(0, waited_seconds) // step_seconds)
    else:
        step_index = 0
    step_index = min(step_index, ring_count - 1)
    open_level = levels[min(step_index, len(levels) - 1)]
    bar = stages[min(step_index, len(stages) - 1)]
''',
    "ladder",
)

replace_once(
    '''    skill_note = ""
    counted_rows = rows
    required = list(required_skills or [])
    if required:
        holders = [r for r in rows if holds_skills(r, required, min_stars, evaluation)]
        label = skill_label(required, rows)
        bar = " at %d+ stars" % min_stars if min_stars > 1 else ""
        joiner = " or " if evaluation == "ANY" and len(required) > 1 else " and "
        label = joiner.join(label.split(", ")) if len(required) > 1 else label
        if not holders:
            skill_note = " (nobody on this queue holds %s%s, so the skill requirement was ignored)" % (label, bar)
        else:
            counted_rows = holders
            qualified = [r for r in ringable if holds_skills(r, required, min_stars, evaluation)]
            held_back = len(ringable) - len(qualified)
            ringable = qualified
            skill_note = " (needs %s%s%s)" % (
                label, bar,
                "; %d without it held back" % held_back if held_back else "")
''',
    '''    skill_note = ""
    counted_rows = rows
    if required and bar <= 0:
        # This ring has widened past the skill requirement.
        skill_note = " (skill requirement dropped for this round)"
    elif required:
        holders = [r for r in rows if holds_skills(r, required, bar, evaluation)]
        label = skill_label(required, rows)
        bar_text = " at %d+ stars" % bar if bar > 1 else ""
        joiner = " or " if evaluation == "ANY" and len(required) > 1 else " and "
        label = joiner.join(label.split(", ")) if len(required) > 1 else label
        if not holders:
            skill_note = " (nobody on this queue holds %s%s, so the skill requirement was ignored)" % (label, bar_text)
        else:
            counted_rows = holders
            qualified = [r for r in ringable if holds_skills(r, required, bar, evaluation)]
            held_back = len(ringable) - len(qualified)
            ringable = qualified
            skill_note = " (needs %s%s%s)" % (
                label, bar_text,
                "; %d without it held back" % held_back if held_back else "")
''',
    "skill filter at the current bar",
)

replace_once(
    '''    candidates = []
    if widen and step_seconds > 0 and step_index < len(levels) - 1:
        candidates.append(int((step_index + 1) * step_seconds - waited_seconds))
''',
    '''    candidates = []
    if widen and step_seconds > 0 and step_index < ring_count - 1:
        candidates.append(int((step_index + 1) * step_seconds - waited_seconds))
''',
    "next ring timer",
)

replace_once(
    '''        "step": step_index + 1,
        "steps": len(levels),
        "changes_in_seconds": changes_in,
        "reason": explain(counted_rows, ordered, strategy, step_index, len(levels),
                          skipped_as_tried, now, wrap_default) + skill_note + rating_note,
''',
    '''        "step": step_index + 1,
        "steps": ring_count,
        "changes_in_seconds": changes_in,
        "reason": explain(counted_rows, ordered, strategy, step_index, ring_count,
                          skipped_as_tried, now, wrap_default) + skill_note + rating_note,
''',
    "payload",
)

open(PATH, "w").write(src)
print("applied")
