#!/usr/bin/env python3
"""CC-10, part 2 of 3. Tell the switch how many people are on duty.

WHY THE SWITCH CANNOT WORK THIS OUT ITSELF
  "Hold callers when no one is on duty" is not the same question as "is
  anybody free right now". The queue script already knows the second - an
  empty `agents` list is what sends it into the hold loop - and acting on that
  would be a serious regression: a queue with three people, all on calls,
  would start dumping its callers to voicemail. Being busy is not being
  absent.

  This service is the only thing that knows the difference. duty_state() has
  said so since it was written:

      "Being free is not the same as being on duty for this queue: somebody can
       be at their desk and deliberately not taking queue calls, which is why
       'busy' and 'signed out' are different answers."

WHAT THIS ADDS
  One integer on the answer the switch already receives, beside max_callers
  and queue_timeout which it already reads the same way:

      "on_duty": <how many people are signed in to this queue at all>

  Counted as "anybody whose duty_state is not off-duty, and who has not been
  suspended or removed". That deliberately COUNTS people who are on a call, on
  a break, wrapping up, being offered a call, held for the dialer, or whose
  browser has dropped inside the grace window. All of them are on duty; none of
  them is "no one is on duty". Only an empty count means the room is empty.

  Nothing existing is changed. wait_estimate() keeps its own, narrower count -
  it is estimating how fast the line moves, which is a different question, and
  changing it would disturb a working announcement.

  Part 3 (patch_lua_hold_when_no_agent.py) is what reads this. Applying this
  part alone adds a field nothing looks at, and changes no behaviour at all.

IDEMPOTENT
  Guarded by MARKER; both anchors asserted to appear exactly once.

USAGE
  patch_on_duty_count.py [path]           dry run
  patch_on_duty_count.py [path] --apply   writes, after a backup
  then: systemctl restart queue-agent-service   (NOT done here)
"""

import hashlib
import shutil
import sys
import time

TARGET_DEFAULT = "/opt/queue-agent-service/queue_agent_service.py"
MARKER = "MCM_ON_DUTY_COUNT"

FN_ANCHOR = '''def wait_estimate(rows, ringable_now, position, now, wrap_default=0, queue_key=None, for_queue=None):
'''

FN_REPLACEMENT = '''def agents_on_duty(rows, now, wrap_default=0, for_queue=None):
    """How many people are signed in to this queue at all. (''' + MARKER + ''')

    The switch needs this to honour "Hold callers when no one is on duty",
    which asks whether the room is EMPTY - not whether anybody is free. So a
    person on a call, on a break, wrapping up, being offered a call, held by
    the dialer, or briefly disconnected all count: every one of them is on
    duty. Only off-duty does not.

    Somebody suspended or removed keeps their seat so a restore is exact, but
    they are never rung, so they are not on duty either.

    Deliberately separate from the count inside wait_estimate(), which answers
    a different question - how fast the line moves - and is working.
    """
    count = 0
    for row in rows or ():
        if row.get("suspended_member"):
            continue
        if duty_state(row, now, wrap_default, for_queue) != OFF_DUTY:
            count += 1
    return count


def wait_estimate(rows, ringable_now, position, now, wrap_default=0, queue_key=None, for_queue=None):
'''

PAYLOAD_ANCHOR = '''            "max_callers": max_callers(queue),
'''

PAYLOAD_REPLACEMENT = '''            "max_callers": max_callers(queue),
            # ''' + MARKER + ''': how many people are signed in to this queue at
            # all, busy ones included. The script uses it for "Hold callers when
            # no one is on duty" and for nothing else; an empty `agents` list
            # above still means only "nobody is free this second".
            "on_duty": agents_on_duty(rows, now, queue_wrap_seconds(queue),
                                      queue_identifiers(queue_key, queue)),
'''


def main():
    argv = [a for a in sys.argv[1:] if not a.startswith("--")]
    target = argv[0] if argv else TARGET_DEFAULT
    apply = "--apply" in sys.argv

    with open(target) as fh:
        text = fh.read()

    print("target : %s" % target)
    print("md5 now: %s" % hashlib.md5(text.encode()).hexdigest())

    if MARKER in text:
        print("ALREADY APPLIED.")
        return 0

    for name, anchor in (("function", FN_ANCHOR), ("payload", PAYLOAD_ANCHOR)):
        n = text.count(anchor)
        if n != 1:
            print("REFUSING: the %s anchor matched %d times, expected 1" % (name, n))
            return 1

    # Everything the new function leans on must already exist, named exactly
    # this way, or it would fail at runtime on a live call rather than here.
    for needed in ("def duty_state(", "OFF_DUTY = ", "def queue_wrap_seconds(",
                   "def queue_identifiers("):
        if needed not in text:
            print("REFUSING: this build does not contain %r" % needed)
            return 1

    patched = text.replace(FN_ANCHOR, FN_REPLACEMENT, 1).replace(
        PAYLOAD_ANCHOR, PAYLOAD_REPLACEMENT, 1)

    if patched.count("def agents_on_duty(") != 1:
        print("REFUSING: the counter is not defined exactly once")
        return 1
    if patched.count('"on_duty": agents_on_duty(') != 1:
        print("REFUSING: on_duty must be put on the answer exactly once")
        return 1
    if patched.count("def wait_estimate(") != 1:
        print("REFUSING: wait_estimate is no longer defined exactly once")
        return 1
    # The existing, narrower on-duty count inside wait_estimate must be intact.
    if patched.count("if state in (AVAILABLE, WRAPPING_UP, ON_A_CALL, RESERVED):") != 1:
        print("REFUSING: the wait estimate's own count was disturbed")
        return 1

    try:
        compile(patched, target, "exec")
    except SyntaxError as e:
        print("REFUSING: the patched file does not parse: %s" % e)
        return 1

    grew = len(patched) - len(text)
    print("patch adds %d bytes; md5 after: %s"
          % (grew, hashlib.md5(patched.encode()).hexdigest()))

    if not apply:
        print("\ndry run only. re-run with --apply, then: systemctl restart queue-agent-service")
        return 0

    backup = "%s.bak-onduty-%s" % (target, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(target, backup)
    with open(target, "w") as fh:
        fh.write(patched)
    print("backed up to %s" % backup)
    print("installed. NOW: systemctl restart queue-agent-service")
    return 0


if __name__ == "__main__":
    sys.exit(main())
