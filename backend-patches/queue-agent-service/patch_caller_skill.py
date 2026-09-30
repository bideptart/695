#!/usr/bin/env python3
"""A caller's own choice (a menu key) adds a skill to the call.

Step 4 of queue routing. A menu key can say "the caller needs Spanish": the
dialplan sets cc_selected_skill on the call, callcenter-queue.lua passes it as
`skill=<id>` on the agents request, and this service treats it as one more
required skill for THIS call only - on top of whatever the queue itself asks
for, at the same bar, widening with it. Somebody must hold the queue's skills
(ALL or ANY, as the queue says) AND the caller's skill.

No `skill=` on the request: exactly step 3 behaviour.

Idempotent. Usage: patch_caller_skill.py /opt/queue-agent-service/queue_agent_service.py
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/opt/queue-agent-service/queue_agent_service.py"
src = open(PATH).read()

if "caller_skills=" in src:
    print("already applied")
    sys.exit(0)
if "def skill_stages(" not in src:
    raise SystemExit("apply patch_widen_skills.py first")


def replace_once(old, new, what):
    global src
    n = src.count(old)
    if n != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, n))
    src = src.replace(old, new)


# holds_skills / skill_score learn about the caller's extra skills.
replace_once(
    '''def holds_skills(row, required, min_stars, evaluation):
    """Whether this person can take a call that needs these skills."""
    if not required:
        return True
    stars = skill_stars_of(row)
    hits = [stars.get(skill, 0) >= min_stars for skill in required]
    return any(hits) if evaluation == "ANY" else all(hits)


def skill_score(row, required, evaluation):
    """How well this person fits: the sum of their stars across the skills asked
    for (ANY: the best single one). Higher rings first."""
    if not required:
        return 0
    stars = skill_stars_of(row)
    values = [stars.get(skill, 0) for skill in required]
    return max(values) if evaluation == "ANY" else sum(values)
''',
    '''def holds_skills(row, required, min_stars, evaluation, caller_skills=()):
    """Whether this person can take a call that needs these skills. The
    queue's own skills count as the queue says (all, or any one); a skill the
    caller chose on the menu is always required on top."""
    if not required and not caller_skills:
        return True
    stars = skill_stars_of(row)
    if any(stars.get(skill, 0) < min_stars for skill in caller_skills or ()):
        return False
    if not required:
        return True
    hits = [stars.get(skill, 0) >= min_stars for skill in required]
    return any(hits) if evaluation == "ANY" else all(hits)


def skill_score(row, required, evaluation, caller_skills=()):
    """How well this person fits: the sum of their stars across the skills asked
    for (ANY: the best single one), plus their stars on what the caller chose.
    Higher rings first."""
    if not required and not caller_skills:
        return 0
    stars = skill_stars_of(row)
    extra = sum(stars.get(skill, 0) for skill in caller_skills or ())
    if not required:
        return extra
    values = [stars.get(skill, 0) for skill in required]
    return (max(values) if evaluation == "ANY" else sum(values)) + extra
''',
    "helpers",
)

replace_once(
    '''                required_skills=(), min_stars=0, evaluation="ALL"):
''',
    '''                required_skills=(), min_stars=0, evaluation="ALL",
                caller_skills=()):
''',
    "decide_ring signature",
)

replace_once(
    '''    required = list(required_skills or [])
    # With widening on, the skill bar drops one notch per ring while the next
    # tier is added; both axes advance together, so the ladder is as long as
    # the longer of the two. With widening off the bar never moves.
    stages = skill_stages(min_stars) if (required and widen) else [min_stars if required else 0]
''',
    '''    required = list(required_skills or [])
    chosen = [s for s in (caller_skills or ()) if s]
    # The caller's own choice counts as a requirement of this call. It is
    # not one of the queue's skills (ALL/ANY applies to those), so it rides
    # alongside and is checked on its own.
    asks = bool(required or chosen)
    if asks and min_stars < 1:
        min_stars = 1
    # With widening on, the skill bar drops one notch per ring while the next
    # tier is added; both axes advance together, so the ladder is as long as
    # the longer of the two. With widening off the bar never moves.
    stages = skill_stages(min_stars) if (asks and widen) else [min_stars if asks else 0]
''',
    "stages",
)

replace_once(
    '''    if required and bar <= 0:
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
''',
    '''    if asks and bar <= 0:
        # This ring has widened past the skill requirement.
        skill_note = " (skill requirement dropped for this round)"
    elif asks:
        holders = [r for r in rows if holds_skills(r, required, bar, evaluation, chosen)]
        label = skill_label(required, rows) if required else ""
        bar_text = " at %d+ stars" % bar if bar > 1 else ""
        joiner = " or " if evaluation == "ANY" and len(required) > 1 else " and "
        label = joiner.join(label.split(", ")) if len(required) > 1 else label
        if chosen:
            picked = skill_label(chosen, rows)
            label = ("%s, and %s which the caller asked for" % (label, picked)) if label else ("%s, which the caller asked for" % picked)
        if not holders:
            skill_note = " (nobody on this queue holds %s%s, so the skill requirement was ignored)" % (label, bar_text)
        else:
            counted_rows = holders
            qualified = [r for r in ringable if holds_skills(r, required, bar, evaluation, chosen)]
''',
    "filter",
)

replace_once(
    '''    if required and counted_rows is not rows:
        # Best rated first. The sort is stable, so the ring strategy's own
        # order still decides between two people rated the same.
        ordered.sort(key=lambda r: -skill_score(r, required, evaluation))
''',
    '''    if asks and counted_rows is not rows:
        # Best rated first. The sort is stable, so the ring strategy's own
        # order still decides between two people rated the same.
        ordered.sort(key=lambda r: -skill_score(r, required, evaluation, chosen))
''',
    "ordering",
)

# The request handler reads skill=<id>[,<id>] off the switch's request.
replace_once(
    '''        required_skills, min_stars, evaluation = queue_routing(queue)
        tried = tried_names(entry, call_timeout, started)
''',
    '''        required_skills, min_stars, evaluation = queue_routing(queue)
        # What the caller chose on the menu (cc_selected_skill), if anything.
        caller_skills = [s.strip() for s in (query.get("skill") or [""])[0].split(",") if s.strip()]
        tried = tried_names(entry, call_timeout, started)
''',
    "handler read",
)
replace_once(
    '''            required_skills=required_skills,
            min_stars=min_stars,
            evaluation=evaluation,
        )
''',
    '''            required_skills=required_skills,
            min_stars=min_stars,
            evaluation=evaluation,
            caller_skills=caller_skills,
        )
''',
    "handler pass",
)
replace_once(
    '''        log("info", "queue lookup",
            queue=queue_key, strategy=payload["strategy"], call_uuid=call_uuid,
''',
    '''        log("info", "queue lookup",
            queue=queue_key, strategy=payload["strategy"], call_uuid=call_uuid,
            caller_skill=",".join(caller_skills) if caller_skills else "",
''',
    "log",
)

open(PATH, "w").write(src)
print("applied")
