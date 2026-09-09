#!/usr/bin/env python3
"""A person whose browser has dropped is not rung, but keeps their status.

Decision D-7, 9 Sep 2026. When the last web session for a person closes,
campaign-api no longer signs them out of every queue on the spot. It stamps
`disconnected_at` on their rows (and shows `state: Disconnected`), keeps the
status they had chosen - Available or On Break - and signs them out only
after a grace window if they have not come back. Until then the queue must
not ring a tab nobody is looking at, which is this service's side of it:

  * duty_state() answers DISCONNECTED for a row carrying a non-zero
    `disconnected_at`, after the live-call checks (a real call is still a
    real call) and before the break/available answers. is_ringable() asks
    duty_state() for AVAILABLE, so the row is skipped without any other
    change.
  * explain() counts them, so the log says "2 disconnected" instead of
    pretending nobody is on the queue.

Nothing else changes: history rows, pending duty and the missed-call rule
are untouched. Idempotent; every edit asserts its anchor first.

Usage: patch_disconnected_state.py /opt/queue-agent-service/queue_agent_service.py
"""
import sys

PATH = sys.argv[1] if len(sys.argv) > 1 else "/opt/queue-agent-service/queue_agent_service.py"
src = open(PATH).read()
if "DISCONNECTED = " in src:
    print("already applied")
    sys.exit(0)


def replace_once(old, new, what):
    global src
    n = src.count(old)
    if n != 1:
        raise SystemExit("anchor for %s matched %d times, expected 1" % (what, n))
    src = src.replace(old, new)


# 1. The new answer, beside the others.
replace_once(
    '''WRAPPING_UP = "wrapping-up"
OFF_DUTY = "off-duty"
''',
    '''WRAPPING_UP = "wrapping-up"
OFF_DUTY = "off-duty"
# Their browser dropped; status kept, not rung until they are back or the
# grace window signs them out (campaign-api stamps and clears the field).
DISCONNECTED = "disconnected"
''',
    "constants",
)

# 2. duty_state(): after the live-call checks, before break/available.
replace_once(
    '''    if agent_on_live_call(row):
        return ON_A_CALL
    if status in BREAK_STATUSES:
        return BUSY
''',
    '''    if agent_on_live_call(row):
        return ON_A_CALL
    if _as_int(row.get("disconnected_at")) > 0:
        return DISCONNECTED
    if status in BREAK_STATUSES:
        return BUSY
''',
    "duty_state",
)

# 3. explain(): say it out loud.
replace_once(
    '''    signed_out = states.count(OFF_DUTY)
    missed = sum(1 for r in rows if missed_too_many(r, now))
    parts = [text for text in (
        "%d finishing notes" % wrapping if wrapping else "",
        "%d on a call" % on_call if on_call else "",
        "%d on a break" % on_break if on_break else "",
        "%d signed out" % signed_out if signed_out else "",
''',
    '''    signed_out = states.count(OFF_DUTY)
    disconnected = states.count(DISCONNECTED)
    missed = sum(1 for r in rows if missed_too_many(r, now))
    parts = [text for text in (
        "%d finishing notes" % wrapping if wrapping else "",
        "%d on a call" % on_call if on_call else "",
        "%d on a break" % on_break if on_break else "",
        "%d disconnected" % disconnected if disconnected else "",
        "%d signed out" % signed_out if signed_out else "",
''',
    "explain",
)

open(PATH, "w").write(src)
print("applied")
