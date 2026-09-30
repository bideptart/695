#!/usr/bin/env python3
"""
One member of a queue silently stops being offered calls, for ever.

Observed 5 Sep 2026 on Inbound - TopDown with the Random strategy: the service
logged `in_queue: 3, offered: 2` on every lookup of one call. Test User2 (6031)
was in the queue and was never offered it; the caller bounced between the other
two, who were then rung again and again because they were the only two left.

Why:

  * A browser sets the member's `state` to "Receiving" while their phone is
    ringing. "receiving" is in ON_CALL_STATES, so `duty_state` reports
    ON_A_CALL and `is_ringable` skips them. That part is correct - you do not
    ring a phone that is already ringing.

  * Nothing ever clears it. The `no-answer` action bumps `no_answer_count`
    and `last_offered_call` and leaves `state` exactly as it was. Worse, the
    switch only reports a no-answer when the bridge ends as NO_ANSWER; the
    rings in the failing call ended as NO_USER_RESPONSE, so nothing was
    reported at all. And a browser that is closed, refreshed, or loses its
    connection mid-ring never writes the value that would clear it either.

  * So a single interrupted ring leaves that person marked "ringing" until
    something else happens to rewrite the field. Until then every call in
    every queue skips them, and no screen anywhere says why.

The fix: a ringing state is transient by definition, so a stale one is
ignored. A ring cannot outlast the queue that started it, so a "Receiving"
older than RING_STATE_MAX_SECONDS is treated as finished.

Deliberately narrow. Only the ringing state expires. "in a queue call",
"busy" and "on a call" mean a call is actually up, which can legitimately last
an hour, and those keep blocking exactly as before. Somebody genuinely on a
call is caught by `agent_on_live_call()` immediately below the change, which
asks the switch rather than trusting a browser - so the worst case here is one
extra offer to a phone that is already ringing, against the present behaviour
of dropping somebody out of their queue permanently.
"""

import hashlib
import shutil
import sys
import time

TARGET = "/opt/queue-agent-service/queue_agent_service.py"
EXPECTED_MD5 = "8c8e17e8cc445dec5b27a423f83515df"

OLD_CONST = '''ON_CALL_STATES = ("in a queue call", "receiving", "busy", "on a call", "on-a-call")
'''

NEW_CONST = '''ON_CALL_STATES = ("in a queue call", "receiving", "busy", "on a call", "on-a-call")

# The states that mean "this phone is ringing right now" rather than "this
# person is on a call". They are written by a browser at the start of a ring
# and are only ever cleared by that same browser, so an interrupted ring - a
# closed tab, a refresh, a dropped connection, or simply a ring that ended as
# NO_USER_RESPONSE and was never reported - leaves one behind for good.
RINGING_STATES = ("receiving",)

# How long a ringing state is believed. A ring cannot outlast the queue that
# started it; past this it is leftover and must not keep somebody out of their
# own queue.
RING_STATE_MAX_SECONDS = float(os.environ.get("RING_STATE_MAX_SECONDS", "90"))
'''

OLD_DUTY = '''    if status in LOGGED_OUT_STATUSES or state in LOGGED_OUT_STATUSES:
        return OFF_DUTY
    if status in ON_CALL_STATUSES or state in ON_CALL_STATES:
        return ON_A_CALL
'''

NEW_DUTY = '''    if status in LOGGED_OUT_STATUSES or state in LOGGED_OUT_STATUSES:
        return OFF_DUTY
    if status in ON_CALL_STATUSES:
        return ON_A_CALL
    if state in ON_CALL_STATES:
        # A ringing state is transient and is cleared by the browser that set
        # it. When that never happens - the ring ended as NO_USER_RESPONSE and
        # was never reported, the tab was closed, the connection dropped - the
        # person is marked "ringing" for ever and every queue skips them
        # silently. A stale one is therefore ignored.
        #
        # Only the ringing states expire. "in a queue call" and "busy" mean a
        # call is genuinely up and may last an hour, so they still block; and
        # anybody actually on a channel is caught by agent_on_live_call()
        # below, which asks the switch instead of trusting a browser.
        if state not in RINGING_STATES or not ring_state_is_stale(row, now):
            return ON_A_CALL
'''

OLD_HELPER = '''def duty_state(row, now, wrap_default=0):
'''

NEW_HELPER = '''def ring_state_is_stale(row, now):
    """True when a "phone is ringing" state is too old to still be true.

    `last_status_change` is stamped by every write to the record, so for
    somebody who is being left alone it is the moment the ringing state was
    set. A record that carries no timestamp at all cannot be shown to be
    current, and treating that as "still ringing" is what locks a person out,
    so it counts as stale.
    """
    changed = _as_int(row.get("last_status_change"))
    if changed <= 0:
        return True
    return (now - changed) > RING_STATE_MAX_SECONDS


def duty_state(row, now, wrap_default=0):
'''

REPLACEMENTS = [
    ("constants", OLD_CONST, NEW_CONST),
    ("helper", OLD_HELPER, NEW_HELPER),
    ("duty_state", OLD_DUTY, NEW_DUTY),
]


def main():
    apply = "--apply" in sys.argv

    with open(TARGET, "r") as fh:
        text = fh.read()

    actual = hashlib.md5(text.encode()).hexdigest()
    if actual != EXPECTED_MD5:
        print("REFUSING: %s is not the file this patch was written against." % TARGET)
        print("  expected md5 %s" % EXPECTED_MD5)
        print("  found    md5 %s" % actual)
        return 1

    patched = text
    for name, old, new in REPLACEMENTS:
        if patched.count(old) != 1:
            print("REFUSING: the %s block was found %d times, expected exactly 1"
                  % (name, patched.count(old)))
            return 1
        patched = patched.replace(old, new)

    # The fault, restated as assertions.
    if "RINGING_STATES = (\"receiving\",)" not in patched:
        print("REFUSING: the ringing-state list is missing")
        return 1
    if patched.count("def ring_state_is_stale") != 1:
        print("REFUSING: the staleness helper is missing")
        return 1
    # A real call must still block. If this ever matches, the narrow fix has
    # been widened into "ignore anybody who says they are on a call".
    if "if state in ON_CALL_STATES:" not in patched:
        print("REFUSING: the on-a-call check was removed rather than narrowed")
        return 1
    if "state not in RINGING_STATES" not in patched:
        print("REFUSING: expiry is not limited to the ringing states")
        return 1
    # The switch's own busy check is the backstop and must survive.
    if patched.count("if agent_on_live_call(row):") != 1:
        print("REFUSING: the live-channel backstop is missing")
        return 1

    try:
        compile(patched, TARGET, "exec")
        print("python syntax check: OK")
    except SyntaxError as e:
        print("SYNTAX CHECK FAILED: %s" % e)
        return 1

    out = "/root/mcm-patches-20260905/queue_agent_service.patched.py"
    with open(out, "w") as fh:
        fh.write(patched)
    print("wrote %s (%d bytes, md5 %s)"
          % (out, len(patched), hashlib.md5(patched.encode()).hexdigest()))

    if not apply:
        print("\ndry run only. re-run with --apply to install (then restart the service).")
        return 0

    backup = "%s.bak-ringing-state-%s" % (TARGET, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(TARGET, backup)
    shutil.copy2(out, TARGET)
    print("backed up to %s" % backup)
    print("installed %s" % TARGET)
    print("now: systemctl restart queue-agent-service")
    return 0


if __name__ == "__main__":
    sys.exit(main())
