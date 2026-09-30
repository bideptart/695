#!/usr/bin/env python3
"""A queue can ask for skills, and the best-rated free person rings first.

Step 2 of queue routing. Step 1 gave every person a skill rating (1-5 stars,
set on their profile) and copied it onto their queue rows as
user_detail.skills (skill ids), user_detail.skill_stars {id: stars} and
user_detail.skill_names {id: name}. This reads the queue's own routing block:

    settings.routing = {
        "required_skills": ["<skill id>", ...],   # empty = no requirement
        "min_stars": 1..5,                        # lowest rating that counts
        "evaluation": "ALL" | "ANY",              # every skill, or any one
    }

- No routing block, or no required skills: exactly today's behaviour.
- With a requirement: only people who hold it (at or above min_stars) are
  offered, best rated first; the ring strategy breaks ties. Somebody holding
  the skill but busy is waited for - the requirement is not dropped just
  because the specialist is on a call (that is step 3, timed widening).
- Nobody on the whole queue holds the skill: a staffing mistake, not a
  reason to leave the caller ringing nobody. The requirement is ignored and
  the reason says so, in words.

Idempotent. Usage: patch_required_skills.py /opt/queue-agent-service/queue_agent_service.py
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/opt/queue-agent-service/queue_agent_service.py"
src = open(PATH).read()

if "def queue_routing(" in src:
    print("already applied")
    sys.exit(0)


def replace_once(old, new, what):
    global src
    n = src.count(old)
    if n != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, n))
    src = src.replace(old, new)


# 1. Helpers, placed with the other queue-setting readers.
replace_once(
    '''def queue_escalation(queue):
''',
    '''ROUTING_EVALUATIONS = ("ALL", "ANY")


def queue_routing(queue):
    """(required skill ids, minimum stars, evaluation) as the queue's admin chose.

    An empty list means the queue asks for nothing and rings exactly as before.
    Stars are clamped to 1-5; anything unrecognised as the evaluation means ALL,
    the stricter reading, because a queue that named two skills meant both."""
    settings = queue.get("settings") if isinstance(queue, dict) else None
    if isinstance(settings, str):
        try:
            settings = json.loads(settings)
        except Exception:
            settings = None
    block = settings.get("routing") if isinstance(settings, dict) else None
    if not isinstance(block, dict):
        return [], 0, "ALL"
    raw = block.get("required_skills")
    if isinstance(raw, str):
        raw = [raw]
    required = []
    for value in raw or []:
        value = str(value or "").strip()
        if value and value not in required:
            required.append(value)
    if not required:
        return [], 0, "ALL"
    stars = max(1, min(5, _as_int(block.get("min_stars"), 1)))
    evaluation = str(block.get("evaluation") or "ALL").strip().upper()
    if evaluation not in ROUTING_EVALUATIONS:
        evaluation = "ALL"
    return required, stars, evaluation


def skill_stars_of(row):
    """{skill id: stars} for one person, from the copy on their queue row."""
    detail = _as_json(row.get("user_detail")) or {}
    stars = detail.get("skill_stars")
    if isinstance(stars, str):
        try:
            stars = json.loads(stars)
        except Exception:
            stars = None
    if not isinstance(stars, dict):
        return {}
    out = {}
    for key, value in stars.items():
        n = _as_int(value, 0)
        if n > 0:
            out[str(key)] = n
    return out


def holds_skills(row, required, min_stars, evaluation):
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


def skill_label(required, rows):
    """The skills by name where any row knows the name, else by id, so the log
    line reads 'Accounting' rather than a 24-character id when it can."""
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
    return ", ".join(names.get(skill, skill) for skill in required)


def queue_escalation(queue):
''',
    "routing helpers",
)

# 2. The planner takes the requirement.
replace_once(
    '''def decide_ring(rows, tiers, strategy, waited_seconds, already_tried=(),
                now=None, step_seconds=None, wrap_default=0, widen=True,
                ratings=None, min_rating=0):
''',
    '''def decide_ring(rows, tiers, strategy, waited_seconds, already_tried=(),
                now=None, step_seconds=None, wrap_default=0, widen=True,
                ratings=None, min_rating=0,
                required_skills=(), min_stars=0, evaluation="ALL"):
''',
    "decide_ring signature",
)

replace_once(
    '''    ringable = []
    for row in rows:
        level = (tiers.get(row.get("name")) or {}).get("level", 0)
        if level > open_level:
            continue
        if is_ringable(row, now, wrap_default):
            ringable.append(row)

''',
    '''    ringable = []
    for row in rows:
        level = (tiers.get(row.get("name")) or {}).get("level", 0)
        if level > open_level:
            continue
        if is_ringable(row, now, wrap_default):
            ringable.append(row)

    # The queue may ask for skills. Only people who hold them are offered, and
    # the best rated go first. Somebody who holds the skill but is busy is
    # waited for; the requirement is only ignored when NOBODY on the queue
    # holds it, which is a staffing mistake and not a reason to ring nobody.
    skill_note = ""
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
    "skill filter",
)

replace_once(
    '''    ordered = order_agents(ringable, strategy, tiers, now)

''',
    '''    ordered = order_agents(ringable, strategy, tiers, now)
    if required and counted_rows is not rows:
        # Best rated first. The sort is stable, so the ring strategy's own
        # order still decides between two people rated the same.
        ordered.sort(key=lambda r: -skill_score(r, required, evaluation))

''',
    "best-rated ordering",
)

replace_once(
    '''    for row in rows:
        remaining = seconds_until_free(row, now, wrap_default)
        if remaining:
            candidates.append(int(remaining))
''',
    '''    for row in counted_rows:
        remaining = seconds_until_free(row, now, wrap_default)
        if remaining:
            candidates.append(int(remaining))
''',
    "changes_in candidates",
)

replace_once(
    '''        "reason": explain(rows, ordered, strategy, step_index, len(levels),
                          skipped_as_tried, now, wrap_default) + rating_note,
''',
    '''        "reason": explain(counted_rows, ordered, strategy, step_index, len(levels),
                          skipped_as_tried, now, wrap_default) + skill_note + rating_note,
''',
    "reason",
)

# 3. The request handler passes the queue's routing block in.
replace_once(
    '''        widen, step_seconds = queue_escalation(queue)
        tried = tried_names(entry, call_timeout, started)
        decision = decide_ring(
            rows, tiers, strategy, waited,
            already_tried=tried,
            now=now,
            step_seconds=step_seconds,
            wrap_default=queue_wrap_seconds(queue),
            widen=widen,
            ratings=member_ratings(queue),
            min_rating=queue_min_rating(queue),
        )
''',
    '''        widen, step_seconds = queue_escalation(queue)
        required_skills, min_stars, evaluation = queue_routing(queue)
        tried = tried_names(entry, call_timeout, started)
        decision = decide_ring(
            rows, tiers, strategy, waited,
            already_tried=tried,
            now=now,
            step_seconds=step_seconds,
            wrap_default=queue_wrap_seconds(queue),
            widen=widen,
            ratings=member_ratings(queue),
            min_rating=queue_min_rating(queue),
            required_skills=required_skills,
            min_stars=min_stars,
            evaluation=evaluation,
        )
''',
    "handler",
)

open(PATH, "w").write(src)
print("applied")
