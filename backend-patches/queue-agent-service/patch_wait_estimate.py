#!/usr/bin/env python3
"""The picker says how long this caller is likely to wait.

"Tell them roughly how long" has been a queue setting with nothing behind it.
The estimate has to come from the service that knows the queue: how many
callers are already waiting, how many people are on duty, and how long their
calls actually take.

    position                 callers already waiting for this queue, plus one
    estimated_wait_seconds   position x average handle time / people on duty

Average handle time is the queue's own: total talk time divided by calls
answered across its agents, from the counters the agent rows already keep. A
queue with no history uses three minutes, which is the industry's own default
and is stated here rather than hidden. Somebody free right now means zero. No
one on duty at all means null - the switch then says nothing, because "we
cannot say" is honest and a made-up number is not.

Idempotent. Usage: patch_wait_estimate.py /opt/queue-agent-service/queue_agent_service.py
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/opt/queue-agent-service/queue_agent_service.py"
src = open(PATH).read()
if "estimated_wait_seconds" in src:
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
    '''def claimed_by(entry, now):
''',
    '''DEFAULT_HANDLE_SECONDS = 180
MAX_ESTIMATE_SECONDS = 3600


def average_handle_seconds(rows):
    """How long this queue's calls actually take, from the agents' own counters.
    Falls back to three minutes when the queue has never answered anything."""
    talk = sum(max(0, _as_int(r.get("talk_time"))) for r in rows)
    answered = sum(max(0, _as_int(r.get("calls_answered"))) for r in rows)
    if answered <= 0 or talk <= 0:
        return DEFAULT_HANDLE_SECONDS
    return max(15, min(3600, int(round(talk / float(answered)))))


def callers_ahead(queue_key, call_uuid, first_seen, now):
    """How many callers are already waiting on this queue - the ones still
    polling, which is the same liveness the priority check uses."""
    with _calls_lock:
        return sum(1 for k, v in _calls.items()
                   if k != call_uuid and v.get("queue") == queue_key
                   and now - v.get("last_seen", 0) <= PRIORITY_ALIVE_SECONDS
                   and v.get("first_seen", now) < first_seen)


def wait_estimate(rows, ringable_now, position, now, wrap_default=0):
    """(position, estimated seconds) for this caller. None when it cannot be
    said honestly."""
    if ringable_now:
        return position, 0
    on_duty = 0
    for row in rows:
        state = duty_state(row, now, wrap_default)
        if state in (AVAILABLE, WRAPPING_UP, ON_A_CALL):
            on_duty += 1
    if on_duty <= 0:
        return position, None
    estimate = int(round(position * average_handle_seconds(rows) / float(on_duty)))
    return position, max(0, min(MAX_ESTIMATE_SECONDS, estimate))


def claimed_by(entry, now):
''',
    "estimate helpers",
)

replace_once(
    '''        exit_to = queue_exit(queue)

        payload = {
''',
    '''        exit_to = queue_exit(queue)

        # How long this caller is likely to wait, for the switch to announce.
        position, estimated = wait_estimate(
            rows, bool(chosen),
            callers_ahead(queue_key, call_uuid, entry.get("first_seen", now), now) + 1,
            now, queue_wrap_seconds(queue))

        payload = {
''',
    "compute",
)

replace_once(
    '''            "reason": decision["reason"],
            "routing": dict(decision.get("routing") or {}, held=len(held), priority=priority),
''',
    '''            "reason": decision["reason"],
            "position": position,
            "estimated_wait_seconds": estimated,
            "routing": dict(decision.get("routing") or {}, held=len(held), priority=priority),
''',
    "payload",
)

open(PATH, "w").write(src)
print("applied")
