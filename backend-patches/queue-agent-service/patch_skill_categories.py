#!/usr/bin/env python3
"""Skills in categories: "a language AND the know-how", each on its own clock.

Step 7 of queue routing. A queue used to hold one flat list of skills with
one ALL/ANY switch, which cannot say "Spanish or French, and Billing". The
website now stores the requirement as one row per category:

    settings.routing = {
        "requirements": [
            {"category_id": "...", "category_name": "Language",
             "skill_ids": ["<spanish>", "<french>"], "min_stars": 3,
             "match": "ANY", "weight": 2,
             "relax": {"after_seconds": 0, "to": "never"}},
            {"category_id": "...", "category_name": "Customer service",
             "skill_ids": ["<billing>"], "min_stars": 3, "match": "ANY", "weight": 1,
             "relax": {"after_seconds": 60, "to": "one_star_then_drop"}},
        ],
        "order": "best_first" | "fair",
        ... the old required_skills / min_stars / evaluation stay and are read
        when there is no requirements list ...
    }

Rules, in the order the code applies them:
  qualify  every row must be met (inside a row: any one skill, or all of
           them when the row says ALL) at that row's bar;
  score    per row, the person's best star among the row's skills (sum for
           ALL) times the row's weight, added up;  order = best_first sorts
           on it, order = fair leaves the ring strategy's order alone;
  relax    each row has its own clock: never / one star after N s / dropped
           after N s / one star after N s then dropped after 2N s; "ladder"
           (what the old flat list does) follows the ring's own widening;
  narrow   a skill the caller chose on the menu NARROWS the row it belongs
           to - "press 2 for Spanish" shrinks the language row to Spanish -
           and a skill outside every row is a row of its own, as before;
  waive    a row nobody on the queue holds is set aside on its own (the
           caller's narrowing gives way first); when the rows are each held
           but nobody holds all of them together, rows are set aside
           lightest weight first until somebody qualifies.

A queue without a requirements list behaves byte-for-byte as before: the
flat list becomes one "ladder" row. The routing record gains a `rows` list
(only when something was asked for), everything else in it is unchanged.

Idempotent. Usage: patch_skill_categories.py /opt/queue-agent-service/queue_agent_service.py
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/opt/queue-agent-service/queue_agent_service.py"
src = open(PATH).read()
if "def queue_requirements(" in src:
    print("already applied")
    sys.exit(0)
if "caller_waived" not in src:
    raise SystemExit("apply patch_partial_waive.py first")


def replace_once(old, new, what):
    global src
    n = src.count(old)
    if n != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, n))
    src = src.replace(old, new)


def replace_span(start, end, new, what):
    """Replace everything from `start` up to (not including) `end`."""
    global src
    if src.count(start) != 1 or src.count(end) != 1:
        raise SystemExit("span anchors for %s not unique (%d, %d)" % (what, src.count(start), src.count(end)))
    a = src.index(start)
    b = src.index(end)
    if b < a:
        raise SystemExit("span for %s runs backwards" % what)
    src = src[:a] + new + src[b:]


# 1. Helpers, next to the flat-list readers they generalise.
replace_once(
    '''PRIORITY_DEFAULT = 5
''',
    '''RELAX_MODES = ("ladder", "never", "one_star", "drop", "one_star_then_drop")
ORDER_MODES = ("best_first", "fair")


def queue_requirements(queue):
    """(rows, order) from settings.routing.requirements, one row per category.

    rows is None when the queue has no such list, so the flat required_skills
    (queue_routing) decides exactly as it did before. Each row:
        {category_id, category_name, skills[], min_stars 1-5, match ALL|ANY,
         weight 1-5, relax <RELAX_MODES>, after <seconds>}
    order is "best_first" (score decides) or "fair" (the ring strategy does)."""
    settings = queue.get("settings") if isinstance(queue, dict) else None
    if isinstance(settings, str):
        try:
            settings = json.loads(settings)
        except Exception:
            settings = None
    block = settings.get("routing") if isinstance(settings, dict) else None
    if not isinstance(block, dict):
        return None, "best_first"
    order = str(block.get("order") or "best_first").strip().lower()
    if order not in ORDER_MODES:
        order = "best_first"
    raw = block.get("requirements")
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except Exception:
            raw = None
    if not isinstance(raw, list):
        return None, order
    rows = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        ids = item.get("skill_ids")
        if ids is None:
            ids = item.get("skills")
        if isinstance(ids, str):
            ids = [ids]
        skills = []
        for value in ids or []:
            value = str(value or "").strip()
            if value and value not in skills:
                skills.append(value)
        if not skills:
            continue
        relax = item.get("relax") if isinstance(item.get("relax"), dict) else {}
        to = str(relax.get("to") or "never").strip().lower()
        if to not in RELAX_MODES:
            to = "never"
        rows.append({
            "category_id": str(item.get("category_id") or ""),
            "category_name": str(item.get("category_name") or ""),
            "skills": skills,
            "min_stars": max(1, min(5, _as_int(item.get("min_stars"), 1))),
            "match": "ALL" if str(item.get("match") or "ANY").strip().upper() == "ALL" else "ANY",
            "weight": max(1, min(5, _as_int(item.get("weight"), 1))),
            "relax": to,
            "after": max(0, _as_int(relax.get("after_seconds"), 0)),
        })
    return (rows if rows else None), order


def legacy_requirement_rows(required, min_stars, evaluation):
    """The flat list as one row that follows the ring's own widening ladder."""
    if not required:
        return []
    return [{
        "category_id": "", "category_name": "",
        "skills": list(required),
        "min_stars": max(1, min(5, int(min_stars or 1))),
        "match": "ALL" if evaluation == "ALL" else "ANY",
        "weight": 1, "relax": "ladder", "after": 0,
    }]


def narrow_rows(spec, chosen, default_bar):
    """The caller's own choice narrows the row its skill sits in: "press 2 for
    Spanish" shrinks a Spanish-or-French row to Spanish. A chosen skill that
    belongs to no row is a row of its own, checked at default_bar, widening
    with the ring - which is what a caller's choice always did."""
    out = []
    used = set()
    for row in spec:
        row = dict(row)
        row["original"] = list(row["skills"])
        inside = [s for s in chosen if s in row["skills"]]
        if inside:
            row["skills"] = inside
            row["narrowed"] = True
            used.update(inside)
        out.append(row)
    for skill in chosen:
        if skill in used:
            continue
        used.add(skill)
        out.append({
            "category_id": "", "category_name": "",
            "skills": [skill], "original": [skill],
            "min_stars": max(1, int(default_bar or 1)),
            "match": "ANY", "weight": 1, "relax": "ladder", "after": 0,
            "caller": True,
        })
    return out


def row_bar(row, step_index, waited, widen):
    """The lowest rating this row asks for right now; 0 when it has relaxed away."""
    relax = row.get("relax") or "ladder"
    floor = int(row.get("min_stars") or 1)
    if relax == "ladder":
        if not widen:
            return floor
        stages = skill_stages(floor)
        return stages[min(step_index, len(stages) - 1)]
    if relax == "never":
        return floor
    after = int(row.get("after") or 0)
    if waited < after:
        return floor
    if relax == "one_star":
        return 1
    if relax == "drop":
        return 0
    if relax == "one_star_then_drop":
        return 1 if waited < 2 * after else 0
    return floor


def row_next_change(row, waited):
    """Seconds until this row's own clock next changes its bar, if it has one."""
    relax = row.get("relax") or "ladder"
    after = int(row.get("after") or 0)
    if relax not in ("one_star", "drop", "one_star_then_drop") or after <= 0:
        return []
    if waited < after:
        return [after - waited]
    if relax == "one_star_then_drop" and waited < 2 * after:
        return [2 * after - waited]
    return []


def row_holds(stars, row, bar=None):
    """Whether these stars meet one row at its bar (any one skill, or all)."""
    bar = row["bar"] if bar is None else bar
    if bar <= 0:
        return True
    hits = [stars.get(skill, 0) >= bar for skill in row["skills"]]
    return all(hits) if row.get("match") == "ALL" else any(hits)


def row_score(stars, row):
    """The person's best star in the row (sum for ALL) times the row's weight."""
    values = [stars.get(skill, 0) for skill in row["skills"]]
    base = sum(values) if row.get("match") == "ALL" else max(values or [0])
    return base * int(row.get("weight") or 1)


def requirement_score(stars, spec):
    return sum(row_score(stars, row) for row in spec if row.get("bar", 0) > 0)


def requirement_text(row, rows, bar=None):
    """"Spanish or French at 3+ stars", the way the reason line says it."""
    names = skill_names_list(row["skills"], rows)
    text = (" and " if row.get("match") == "ALL" else " or ").join(names)
    if row.get("caller"):
        text = "%s which the caller asked for" % text
    elif row.get("narrowed"):
        text = "%s (the caller's choice)" % text
    bar = row.get("bar", 0) if bar is None else bar
    if bar > 1:
        text += " at %d+ stars" % bar
    return text


def apply_requirements(spec, rows, ringable, caller_skills=()):
    """Keep only the people who meet every row in force, set aside what nobody
    on the queue can meet, and say so. Marks each row's state (held, relaxed,
    dropped, waived) in place. Returns
    (counted_rows, ringable, note, waived, caller_waived, in_force)."""
    roster = [skill_stars_of(r) for r in rows]
    waived = False
    caller_waived = False

    def satisfies_all(stars):
        return all(row_holds(stars, row) for row in spec if row["bar"] > 0)

    def give_way(row):
        row["state"] = "waived"
        row["bar"] = 0

    for row in spec:
        row["state"] = ""
        if row["bar"] <= 0:
            row["state"] = "dropped"
            continue
        if any(row_holds(stars, row) for stars in roster):
            row["state"] = "relaxed" if row["bar"] < row["min_stars"] else "held"
            continue
        # Nobody on the queue holds this row at its bar. The caller's own
        # narrowing gives way first: the queue still gets its language row,
        # just not the language the caller pressed.
        if row.get("narrowed"):
            widened = dict(row, skills=row["original"])
            if any(row_holds(stars, widened) for stars in roster):
                row["skills"] = list(row["original"])
                row["narrowed"] = False
                row["caller_waived"] = True
                caller_waived = True
                row["state"] = "relaxed" if row["bar"] < row["min_stars"] else "held"
                continue
        if row.get("caller"):
            row["caller_waived"] = True
            caller_waived = True
        else:
            waived = True
        give_way(row)

    # Each row may be held by somebody and still nobody holds all of them
    # together. Undo the caller's narrowing first, then set rows aside
    # lightest weight first (the later row on a tie) until somebody qualifies.
    if spec and not any(satisfies_all(stars) for stars in roster):
        for row in spec:
            if row.get("narrowed"):
                row["skills"] = list(row["original"])
                row["narrowed"] = False
                row["caller_waived"] = True
                caller_waived = True
        if not any(satisfies_all(stars) for stars in roster):
            order = sorted([r for r in spec if r["bar"] > 0],
                           key=lambda r: (int(r.get("weight") or 1), -spec.index(r)))
            for row in order:
                if row.get("caller"):
                    row["caller_waived"] = True
                    caller_waived = True
                else:
                    waived = True
                give_way(row)
                if any(satisfies_all(stars) for stars in roster):
                    break

    # A caller's choice that was the only thing asked for and that nobody
    # holds is the whole requirement being waived, not a narrowing set aside.
    if caller_waived and not any(not r.get("caller") for r in spec):
        waived, caller_waived = True, False

    in_force = [row for row in spec if row["bar"] > 0]
    set_aside = [row for row in spec if row["state"] == "waived" and not row.get("caller")]
    dropped = [row for row in spec if row["state"] == "dropped"]
    picked = [s for s in caller_skills or () if any(
        row.get("caller_waived") and s in (row["original"] if row.get("caller") else row["original"])
        for row in spec)]
    picked_text = ", ".join(skill_names_list(picked, rows)) if picked else ""

    if not in_force:
        gave_way = [row for row in spec if row["state"] == "waived"]
        if gave_way:
            label = ", and ".join(requirement_text(row, rows, row["relax_bar"]) for row in gave_way)
            note = " (nobody on this queue holds %s, so the skill requirement was ignored)" % label
        else:
            note = " (skill requirement dropped for this round)"
        return rows, ringable, note, waived, caller_waived, in_force

    counted = [r for r, stars in zip(rows, roster) if satisfies_all(stars)]
    kept = [r for r in ringable if satisfies_all(skill_stars_of(r))]
    held_back = len(ringable) - len(kept)
    label = ", and ".join(requirement_text(row, rows) for row in in_force)
    extras = ""
    for row in set_aside:
        extras += "; nobody here holds %s, so it was set aside" % requirement_text(row, rows, row["relax_bar"])
    for row in dropped:
        extras += "; %s dropped for now" % requirement_text(row, rows, 0)
    if caller_waived and picked_text:
        extras += "; nobody here holds %s, which the caller asked for" % picked_text
    if held_back:
        extras += "; %d without it held back" % held_back
    note = " (needs %s%s)" % (label, extras)
    return counted, kept, note, waived, caller_waived, in_force


PRIORITY_DEFAULT = 5
''',
    "helpers",
)

# 2. plan_for reads the rows and the order off the queue.
replace_once(
    '''    widen, step_seconds = queue_escalation(queue)
    required_skills, min_stars, evaluation = queue_routing(queue)
    return decide_ring(
''',
    '''    widen, step_seconds = queue_escalation(queue)
    required_skills, min_stars, evaluation = queue_routing(queue)
    requirements, order = queue_requirements(queue)
    return decide_ring(
''',
    "plan_for reads",
)
replace_once(
    '''        evaluation=evaluation,
        caller_skills=caller_skills,
    )
''',
    '''        evaluation=evaluation,
        caller_skills=caller_skills,
        requirements=requirements,
        order=order,
    )
''',
    "plan_for passes",
)

# 3. decide_ring takes the rows.
replace_once(
    '''                caller_skills=()):
    """Who this caller should ring right now, and why.
''',
    '''                caller_skills=(), requirements=None, order="best_first"):
    """Who this caller should ring right now, and why.
''',
    "decide_ring signature",
)

replace_span(
    '''    required = list(required_skills or [])
    chosen = [s for s in (caller_skills or ()) if s]
''',
    '''    # The first ring may ask for a minimum rating.''',
    '''    required = list(required_skills or [])
    chosen = [s for s in (caller_skills or ()) if s]
    # What the queue asks for: one row per category, or one "ladder" row
    # made from the flat list. The caller's menu choice narrows the row its
    # skill belongs to; a skill outside every row is a row of its own.
    if requirements is None:
        spec = legacy_requirement_rows(required, min_stars, evaluation)
        default_bar = max(1, min_stars)
    else:
        spec = [dict(row) for row in requirements]
        default_bar = 1
    spec = narrow_rows(spec, chosen, default_bar)
    asks = bool(spec)
    if asks and min_stars < 1:
        min_stars = 1
    # "Ladder" rows drop one notch per ring in lockstep with the tiers, so
    # the ring count is the longer of the two axes; rows with a clock of
    # their own relax on the seconds waited and add no rings. With widening
    # off, ladder rows never move.
    ladder_rows = [row for row in spec if row["relax"] == "ladder"]
    ladder_length = 1
    if widen and ladder_rows:
        ladder_length = max(len(skill_stages(row["min_stars"])) for row in ladder_rows)
    ring_count = max(len(levels), ladder_length)
    if not widen:
        # Widening is off for this queue: every tier is open from the start.
        step_index = len(levels) - 1
    elif step_seconds > 0:
        step_index = int(max(0, waited_seconds) // step_seconds)
    else:
        step_index = 0
    step_index = min(step_index, ring_count - 1)
    open_level = levels[min(step_index, len(levels) - 1)]
    for row in spec:
        row["bar"] = row_bar(row, step_index, waited_seconds, widen)
        row["relax_bar"] = row["bar"]
    # The lowest bar still asked for this round; 0 once every row has relaxed away.
    live_bars = [row["bar"] for row in spec if row["bar"] > 0]
    bar = min(live_bars) if live_bars else 0

    ringable = []
    for row in rows:
        level = (tiers.get(row.get("name")) or {}).get("level", 0)
        if level > open_level:
            continue
        if is_ringable(row, now, wrap_default):
            ringable.append(row)

    # Only people who meet every row in force are offered, best fit first.
    # Somebody who qualifies but is busy is waited for; a row is set aside
    # only when NOBODY on the queue holds it, which is a staffing mistake and
    # not a reason to ring nobody.
    skill_note = ""
    counted_rows = rows
    waived = False
    caller_waived = False
    in_force = []
    if asks:
        counted_rows, ringable, skill_note, waived, caller_waived, in_force = apply_requirements(
            spec, rows, ringable, caller_skills)

''',
    "requirement evaluation",
)

replace_once(
    '''    if asks and counted_rows is not rows:
        # Best rated first. The sort is stable, so the ring strategy's own
        # order still decides between two people rated the same.
        ordered.sort(key=lambda r: -skill_score(r, required, evaluation, chosen))
''',
    '''    if in_force and order != "fair":
        # Best fit first. The sort is stable, so the ring strategy's own
        # order still decides between two people who score the same. "fair"
        # leaves the strategy's order alone: the rows only decide who qualifies.
        ordered.sort(key=lambda r: -requirement_score(skill_stars_of(r), spec))
''',
    "ordering",
)

replace_once(
    '''    candidates = []
    if widen and step_seconds > 0 and step_index < ring_count - 1:
        candidates.append(int((step_index + 1) * step_seconds - waited_seconds))
''',
    '''    candidates = []
    if widen and step_seconds > 0 and step_index < ring_count - 1:
        candidates.append(int((step_index + 1) * step_seconds - waited_seconds))
    for row in spec:
        for remaining in row_next_change(row, waited_seconds):
            candidates.append(int(remaining))
''',
    "next change",
)

replace_once(
    '''        "routing": {
            "round": step_index + 1,
            "rounds": ring_count,
            "skills": skill_names_list(required, rows),
            "caller": skill_names_list(list(caller_skills or []), rows),
            "bar": int(bar) if asks else 0,
            "dropped": bool(asks and bar <= 0),
            "waived": bool(waived),
            "caller_waived": bool(caller_waived),
        },
''',
    '''        "routing": dict({
            "round": step_index + 1,
            "rounds": ring_count,
            "skills": skill_names_list(
                [s for row in spec if not row.get("caller") for s in row["original"]], rows),
            "caller": skill_names_list(list(caller_skills or []), rows),
            "bar": int(bar) if asks else 0,
            "dropped": bool(asks and bar <= 0),
            "waived": bool(waived),
            "caller_waived": bool(caller_waived),
        }, **({"rows": [{
            "category": row.get("category_name") or "",
            "skills": skill_names_list(row["original"], rows),
            "bar": int(row["relax_bar"]),
            "state": row.get("state") or "",
            "caller": bool(row.get("caller")),
        } for row in spec]} if asks else {})),
''',
    "routing record",
)

open(PATH, "w").write(src)
print("applied")
