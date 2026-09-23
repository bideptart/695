#!/usr/bin/env python3
"""The dialplan turns the wait announcement on for a queue that asked for it.

Pairs with backend-patches/freeswitch/patch_lua_wait_estimate.py. The queue's
setting (settings.waiting.announce_wait_time) is already stored and already
fetched with the rest of the queue's behaviour; this reads it and sets
cc_announce_wait=1, alongside the existing position announcement. The two are
independent: a queue can have either, both or neither, and they share the one
interval so a caller is never told two things on two clocks.

Idempotent. Usage: patch_announce_wait.py /opt/fs-xml-api-1.2.5/queue_media.py
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/opt/fs-xml-api-1.2.5/queue_media.py"
src = open(PATH).read()
if "ANNOUNCE_WAIT_VARIABLE" in src:
    print("already applied")
    sys.exit(0)


def replace_once(old, new, what):
    global src
    n = src.count(old)
    if n != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, n))
    src = src.replace(old, new)


replace_once(
    'ANNOUNCE_INTERVAL_VARIABLE = "cc_announce_interval"\n',
    'ANNOUNCE_INTERVAL_VARIABLE = "cc_announce_interval"\n'
    '# "The estimated hold time is N minutes." The number comes from the agent\n'
    '# picker, which knows the line and the people on duty; all the dialplan says\n'
    '# is whether this queue wants it.\n'
    'ANNOUNCE_WAIT_VARIABLE = "cc_announce_wait"\n',
    "variable",
)

replace_once(
    '''def queue_announce_position(queue):
''',
    '''def queue_announce_wait(queue):
    """True when this queue's admin switched on "tell them roughly how long"."""
    if not isinstance(queue, dict):
        return False
    settings = queue.get("settings")
    waiting = settings.get("waiting") if isinstance(settings, dict) else None
    if not isinstance(waiting, dict):
        return False
    return waiting.get("announce_wait_time") is True


def queue_announce_position(queue):
''',
    "reader",
)

replace_once(
    '''    interval = queue_announce_interval(queue)
    if interval:
        actions.append({"application": "set", "data": "%s=1" % ANNOUNCE_POSITION_VARIABLE})
        actions.append({"application": "set", "data": "%s=%d" % (ANNOUNCE_INTERVAL_VARIABLE, interval)})
    return actions
''',
    '''    interval = queue_announce_interval(queue)
    if interval:
        actions.append({"application": "set", "data": "%s=1" % ANNOUNCE_POSITION_VARIABLE})
        actions.append({"application": "set", "data": "%s=%d" % (ANNOUNCE_INTERVAL_VARIABLE, interval)})
    # The wait announcement stands on its own: a queue can want it without
    # wanting the position, and then it still needs the shared interval.
    if queue_announce_wait(queue):
        actions.append({"application": "set", "data": "%s=1" % ANNOUNCE_WAIT_VARIABLE})
        if not interval:
            actions.append({"application": "set", "data": "%s=%d" % (
                ANNOUNCE_INTERVAL_VARIABLE, announce_interval_seconds(queue))})
    return actions
''',
    "actions",
)

# queue_announce_interval() returns 0 unless the position announcement is on,
# so the wait announcement needs the bounded interval on its own.
replace_once(
    '''def queue_announce_interval(queue):
''',
    '''def announce_interval_seconds(queue):
    """The interval the queue's repeating message uses, clamped, regardless of
    which announcements are switched on."""
    settings = queue.get("settings") if isinstance(queue, dict) else None
    media = settings.get("media") if isinstance(settings, dict) else None
    block = media.get("delay") if isinstance(media, dict) else None
    raw = block.get("interval_seconds") if isinstance(block, dict) else None
    try:
        seconds = int(raw)
    except (TypeError, ValueError):
        return ANNOUNCE_INTERVAL_DEFAULT
    if seconds <= 0:
        return ANNOUNCE_INTERVAL_DEFAULT
    return max(ANNOUNCE_INTERVAL_MIN, min(ANNOUNCE_INTERVAL_MAX, seconds))


def queue_announce_interval(queue):
''',
    "interval helper",
)

open(PATH, "w").write(src)
print("applied")
