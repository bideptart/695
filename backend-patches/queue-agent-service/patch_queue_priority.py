#!/usr/bin/env python3
"""Queue priority: a free person goes to the caller who should have them.

Step 5 of queue routing. Every waiting call polls this service on its own,
so two callers in different queues who share the same people used to race:
whoever polled first rang the free person. Now each queue has a priority
(settings.routing.priority, 1-10, default 5) and, before a person is offered
to a caller, the service checks the other callers waiting right now:

  * a caller from a HIGHER-priority queue who would ring that person keeps
    them - they are held back from this caller;
  * at the SAME priority, whoever has waited longer keeps them (first come,
    first served, across queues and within one).

"Would ring" is the other caller's own plan (their queue's roster, tiers,
strategy, skills, widening, tried list) evaluated now; only the people that
plan is about to ring are claimed (all of them for Ring All, the first one
otherwise). A caller nobody outranks, or whose people nobody else wants, is
untouched. A held-back caller is told to ask again in a moment, and the
reason says who the person was kept for.

A caller is only "waiting right now" while their script keeps polling
(last seen within PRIORITY_ALIVE_SECONDS); one whose phone is being rung, or
who hung up, stops counting on its own.

Idempotent. Usage: patch_queue_priority.py /opt/queue-agent-service/queue_agent_service.py
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/opt/queue-agent-service/queue_agent_service.py"
src = open(PATH).read()

if "def queue_priority(" in src:
    print("already applied")
    sys.exit(0)
if "caller_skills=" not in src:
    raise SystemExit("apply patch_caller_skill.py first")


def replace_once(old, new, what):
    global src
    n = src.count(old)
    if n != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, n))
    src = src.replace(old, new)


# 1. Settings reader + the planner shared by the handler and the priority check.
replace_once(
    '''def queue_escalation(queue):
''',
    '''PRIORITY_DEFAULT = 5
PRIORITY_ALIVE_SECONDS = float(os.environ.get("PRIORITY_ALIVE_SECONDS", "8"))
PRIORITY_RETRY_SECONDS = 3


def queue_priority(queue):
    """1 (lowest) to 10 (highest); 5 when the queue never said."""
    settings = queue.get("settings") if isinstance(queue, dict) else None
    if isinstance(settings, str):
        try:
            settings = json.loads(settings)
        except Exception:
            settings = None
    block = settings.get("routing") if isinstance(settings, dict) else None
    if not isinstance(block, dict):
        return PRIORITY_DEFAULT
    return max(1, min(10, _as_int(block.get("priority"), PRIORITY_DEFAULT)))


def plan_for(queue, rows, tiers, strategy, waited, tried, now, caller_skills=()):
    """Who this caller's queue would ring right now. One place, so the handler
    and the priority check cannot drift apart on what a queue's rules mean."""
    widen, step_seconds = queue_escalation(queue)
    required_skills, min_stars, evaluation = queue_routing(queue)
    return decide_ring(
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
        caller_skills=caller_skills,
    )


def claimed_by(entry, now):
    """The people another waiting caller is about to ring, by name."""
    queue_key = entry.get("queue")
    if not queue_key:
        return set()
    rows, tiers, queue = cached_queue_agents(queue_key, load_queue_roster, now)
    strategy = entry.get("strategy") or queue_ring_strategy(queue)
    waited = max(0.0, now - entry.get("first_seen", now))
    tried = tried_names(entry, entry.get("call_timeout", 0), now)
    plan = plan_for(queue, rows, tiers, strategy, waited, tried, now, entry.get("skills") or ())
    agents = plan.get("agents") or []
    if not agents:
        return set()
    if plan.get("rings_together"):
        return {str(r.get("name") or "") for r in agents}
    return {str(agents[0].get("name") or "")}


def apply_priority(chosen, call_uuid, priority, first_seen, now):
    """Take out of `chosen` anybody a caller who outranks this one is about to
    ring. Returns (kept, held) where held is [(name, why)]."""
    if not chosen:
        return chosen, []
    with _calls_lock:
        others = [(k, dict(v)) for k, v in _calls.items()
                  if k != call_uuid and v.get("queue")
                  and now - v.get("last_seen", 0) <= PRIORITY_ALIVE_SECONDS]
    if not others:
        return chosen, []
    held = []
    kept = list(chosen)
    for other_uuid, other in others:
        other_priority = _as_int(other.get("priority"), PRIORITY_DEFAULT)
        if other_priority > priority:
            why = "a higher-priority caller in %s" % (other.get("queue_name") or "another queue")
        elif other_priority == priority and other.get("first_seen", now) < first_seen - 1:
            why = "a caller who has waited longer in %s" % (other.get("queue_name") or "another queue")
        else:
            continue
        mine = {str(r.get("name") or "") for r in kept}
        if not mine:
            break
        try:
            claimed = claimed_by(other, now) & mine
        except Exception as e:
            log("warn", "priority check skipped", other=other_uuid, error=str(e))
            continue
        if not claimed:
            continue
        for name in list(claimed):
            held.append((name, why))
        kept = [r for r in kept if str(r.get("name") or "") not in claimed]
    return kept, held


def queue_escalation(queue):
''',
    "priority helpers",
)

# 2. The handler remembers what each waiting caller needs, plans through the
#    shared planner, and applies the priority check.
replace_once(
    '''        widen, step_seconds = queue_escalation(queue)
        required_skills, min_stars, evaluation = queue_routing(queue)
        # What the caller chose on the menu (cc_selected_skill), if anything.
        caller_skills = [s.strip() for s in (query.get("skill") or [""])[0].split(",") if s.strip()]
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
            caller_skills=caller_skills,
        )
        chosen = decision["agents"]
''',
    '''        # What the caller chose on the menu (cc_selected_skill), if anything.
        caller_skills = [s.strip() for s in (query.get("skill") or [""])[0].split(",") if s.strip()]
        priority = queue_priority(queue)
        # What the priority check needs to know about this caller while they
        # keep polling: which queue, at what priority, and how they would ring.
        if call_uuid and call_uuid != "unknown":
            with _calls_lock:
                entry.update({
                    "queue": queue_key, "queue_name": str((queue or {}).get("name") or queue_key),
                    "priority": priority, "strategy": strategy, "call_timeout": call_timeout,
                    "skills": list(caller_skills), "last_seen": now,
                })
        tried = tried_names(entry, call_timeout, started)
        decision = plan_for(queue, rows, tiers, strategy, waited, tried, now, caller_skills)
        chosen = decision["agents"]

        # Somebody a higher-priority (or longer-waiting) caller is about to
        # ring is kept for them; this caller is told to ask again shortly.
        chosen, held = apply_priority(chosen, call_uuid, priority, entry.get("first_seen", now), now)
        if held:
            decision["agents"] = chosen
            note = "; ".join("%s held for %s" % (name.split("@")[0], why) for name, why in held[:3])
            decision["reason"] = (decision["reason"] + " (" + note + ")") if chosen else ("Waiting: " + note + ".")
            nxt = decision.get("changes_in_seconds")
            decision["changes_in_seconds"] = PRIORITY_RETRY_SECONDS if not nxt else min(nxt, PRIORITY_RETRY_SECONDS)
''',
    "handler",
)

replace_once(
    '''        log("info", "queue lookup",
            queue=queue_key, strategy=payload["strategy"], call_uuid=call_uuid,
            caller_skill=",".join(caller_skills) if caller_skills else "",
''',
    '''        log("info", "queue lookup",
            queue=queue_key, strategy=payload["strategy"], call_uuid=call_uuid,
            caller_skill=",".join(caller_skills) if caller_skills else "",
            priority=priority, held=len(held),
''',
    "log",
)

open(PATH, "w").write(src)
print("applied")
