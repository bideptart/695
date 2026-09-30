#!/usr/bin/env python3
"""Honour the queue's wrap-up rule (settings.after_call.wrapup_prompt), not
just its timer.

Target: /opt/queue-agent-service/queue_agent_service.py  (audit row 8.3)

What was wrong
--------------
The queue form saves one of five wrap-up rules on the queue
(OPTIONAL, MANDATORY, MANDATORY_TIMEOUT, MANDATORY_FORCED_TIMEOUT,
AGENT_REQUESTED - campaign-api src/schemas/queue.ts, website
call-queue/constant.ts). The agent's screen already reads it for the Close
button. This service - the thing that decides whether a person is free to be
rung - never read it: `duty_state()` said "wrapping up" for exactly
`wrap_up_time` seconds after `last_bridge_end`, whatever the rule.

What this does
--------------
* `wrapup-start` (posted by the event manager after every answered queue call)
  and `handled` (posted by the queue script itself) now snapshot the queue's
  rule onto the agent row as `wrap_mode`. `call-start` clears it, so a rule
  only ever applies to a wrap-up this service was actually told about.
* `duty_state()` / `seconds_until_free()` read that snapshot through one new
  helper, `wrap_window()`:
    - no rule saved, or an unknown value  -> today's behaviour, byte for byte
                                            (timer only)
    - OPTIONAL, MANDATORY_TIMEOUT,
      MANDATORY_FORCED_TIMEOUT             -> the timer, and the person is free
                                            early once they explicitly end the
                                            wrap-up
    - MANDATORY                            -> no timer: held until they explicitly
                                            end it, with a safety ceiling
                                            (WRAPUP_MANDATORY_CEILING_SECONDS,
                                            default 1200 s) so nobody is lost to
                                            a closed tab
    - AGENT_REQUESTED                      -> no wrap-up at all unless the person
                                            asked for one after this call began;
                                            then the timer runs from the request
* Two new bookkeeping actions on the same endpoint family:
    POST /api/callcenter/agents/wrapup-end     {extension, domain, queue_id}
    POST /api/callcenter/agents/wrapup-request {extension, domain, queue_id}
  Nothing calls them yet (see the report): until a caller exists the modes
  behave as: OPTIONAL/_TIMEOUT/_FORCED = today; MANDATORY = held up to the
  ceiling; AGENT_REQUESTED = no wrap-up.

Apply / check
-------------
    python3 patch_wrapup_modes.py --check [PATH]
    python3 patch_wrapup_modes.py [PATH]
Idempotent, asserts each anchor exactly once, backs up, py_compiles the result.
Restart queue-agent-service afterwards (systemd unit of that name).
"""
import io
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/queue-agent-service/queue_agent_service.py"
APPLIED_MARKER = "def wrap_window(row, now, wrap_default=0):"

# 1. The new row fields must come back from the database.
FIELDS_OLD = '''    "talk_time": 1, "ready_time": 1,
'''
FIELDS_NEW = '''    "talk_time": 1, "ready_time": 1,
    # The wrap-up rule snapshotted at wrap-up start, and the person's own
    # "I am done" / "I want wrap-up" stamps (patch_wrapup_modes.py).
    "wrap_mode": 1, "wrapup_ended_at": 1, "wrapup_requested_at": 1,
'''

# 2. The rule reader and the one function that says whether somebody is
#    still wrapping up.
WRAP_FOR_OLD = '''def wrap_seconds_for(row, wrap_default=0):
    return _as_int(row.get("wrap_up_time")) or _as_int(wrap_default)
'''
WRAP_FOR_NEW = '''def wrap_seconds_for(row, wrap_default=0):
    return _as_int(row.get("wrap_up_time")) or _as_int(wrap_default)


# The five wrap-up rules a queue can save (settings.after_call.wrapup_prompt),
# spelt the way the form and campaign-api spell them.
WRAPUP_MODES = ("OPTIONAL", "MANDATORY", "MANDATORY_TIMEOUT",
                "MANDATORY_FORCED_TIMEOUT", "AGENT_REQUESTED")
# MANDATORY has no timer by design. This is the safety net under it: a person
# whose browser never said "done" (closed tab, lost connection) is not kept
# out of every queue for the rest of the day. At least the queue's own timer.
WRAPUP_MANDATORY_CEILING_SECONDS = int(os.environ.get("WRAPUP_MANDATORY_CEILING_SECONDS", "1200") or 1200)


def queue_wrap_mode(queue):
    """The wrap-up rule saved on this queue, or "" when none (or an unknown
    value) is saved - and "" means exactly what happened before rules existed."""
    if not isinstance(queue, dict):
        return ""
    settings = queue.get("settings") if isinstance(queue.get("settings"), dict) else {}
    after = settings.get("after_call") if isinstance(settings.get("after_call"), dict) else {}
    mode = str(after.get("wrapup_prompt") or "").strip().upper()
    return mode if mode in WRAPUP_MODES else ""


def wrap_window(row, now, wrap_default=0):
    """Is this person still writing up their last call, and for how much longer?

    Returns (wrapping, remaining_seconds). remaining is None when there is no
    clock to read - MANDATORY has none - and 0 or more otherwise.

    The rule is read from the row (`wrap_mode`), where wrapup-start / handled
    put it for this call. No rule on the row is the pre-rule behaviour: the
    timer alone, so every queue that never chose a rule is untouched.
    """
    wrap = wrap_seconds_for(row, wrap_default)
    last_end = _as_int(row.get("last_bridge_end"))
    if last_end <= 0:
        return False, None
    mode = str(row.get("wrap_mode") or "").strip().upper()
    if mode not in WRAPUP_MODES:
        if wrap > 0 and now < last_end + wrap:
            return True, last_end + wrap - now
        return False, None
    # The person said they were done with this call's wrap-up.
    if _as_int(row.get("wrapup_ended_at")) >= last_end:
        return False, None
    start = last_end
    if mode == "AGENT_REQUESTED":
        # Only a wrap-up they asked for, and asked for on this call (after it
        # began: a request stamped before the call is a previous call's).
        requested = _as_int(row.get("wrapup_requested_at"))
        began = _as_int(row.get("last_bridge_start"))
        if requested <= 0 or requested < began:
            return False, None
        start = max(requested, last_end)
    if mode == "MANDATORY":
        ceiling = max(wrap, WRAPUP_MANDATORY_CEILING_SECONDS)
        if now < start + ceiling:
            return True, None
        return False, None
    if wrap > 0 and now < start + wrap:
        return True, start + wrap - now
    return False, None
'''

# 3. duty_state() asks wrap_window() instead of doing the sum itself.
DUTY_OLD = '''    if status in AVAILABLE_STATUSES:
        wrap = wrap_seconds_for(row, wrap_default)
        last_end = _as_int(row.get("last_bridge_end"))
        if wrap > 0 and last_end > 0 and now < last_end + wrap:
            return WRAPPING_UP
        return AVAILABLE
    return OFF_DUTY
'''
DUTY_NEW = '''    if status in AVAILABLE_STATUSES:
        wrapping, _ = wrap_window(row, now, wrap_default)
        if wrapping:
            return WRAPPING_UP
        return AVAILABLE
    return OFF_DUTY
'''

# 4. seconds_until_free() too; None when the rule has no clock.
FREE_OLD = '''    if duty_state(row, now, wrap_default) != WRAPPING_UP:
        return None
    remaining = _as_int(row.get("last_bridge_end")) + wrap_seconds_for(row, wrap_default) - now
    return remaining if remaining > 0 else 0
'''
FREE_NEW = '''    if duty_state(row, now, wrap_default) != WRAPPING_UP:
        return None
    _, remaining = wrap_window(row, now, wrap_default)
    if remaining is None:
        return None
    return remaining if remaining > 0 else 0
'''

# 5. The two new bookkeeping actions are routed like the others.
ACTIONS_OLD = '''AGENT_ACTIONS = (
    "state", "status", "call-end", "call-start", "call-complete",
    "wrapup-start", "no-answer", "handled",
)
'''
ACTIONS_NEW = '''AGENT_ACTIONS = (
    "state", "status", "call-end", "call-start", "call-complete",
    "wrapup-start", "no-answer", "handled",
    # The person's own say in their wrap-up (patch_wrapup_modes.py).
    "wrapup-end", "wrapup-request",
)


def wrap_mode_for(queue_id):
    """The wrap-up rule of the queue a report names, or "" (unset, unknown,
    or unreadable - all of which mean the timer alone, as before)."""
    if not queue_id:
        return ""
    try:
        return queue_wrap_mode(load_queue(queue_id))
    except Exception as e:
        log("warn", "wrap-up rule not read, using the timer alone", queue=queue_id, error=str(e))
        return ""
'''

# 6. The handler: snapshot the rule, clear it on the next answer, and record
#    the person's own stamps.
HANDLER_OLD = '''        elif action == "call-start":
            assignments["last_bridge_start"] = now
            # Answering clears the run of missed calls. Without this, a person who
            # stepped away for one afternoon would be passed over for good.
            assignments["no_answer_count"] = 0
            increments["calls_answered"] = 1
'''
HANDLER_NEW = '''        elif action == "call-start":
            assignments["last_bridge_start"] = now
            # Answering clears the run of missed calls. Without this, a person who
            # stepped away for one afternoon would be passed over for good.
            assignments["no_answer_count"] = 0
            increments["calls_answered"] = 1
            # A new call: whatever rule the last wrap-up ran under is over.
            assignments["wrap_mode"] = ""
        elif action == "wrapup-end":
            # The person says they are done writing up this call.
            assignments["wrapup_ended_at"] = now
        elif action == "wrapup-request":
            # The person asks for wrap-up time (AGENT_REQUESTED queues).
            assignments["wrapup_requested_at"] = now
'''
WRAPSTART_OLD = '''        elif action == "wrapup-start":
            wrap = _as_int(body.get("wrapup_duration"))
            assignments["last_bridge_end"] = now
            if wrap > 0:
                assignments["wrap_up_time"] = wrap
'''
WRAPSTART_NEW = '''        elif action == "wrapup-start":
            wrap = _as_int(body.get("wrapup_duration"))
            assignments["last_bridge_end"] = now
            if wrap > 0:
                assignments["wrap_up_time"] = wrap
            # The rule this wrap-up runs under, read now so a queue edit made
            # mid-wrap-up cannot change the rules on a person part-way through.
            assignments["wrap_mode"] = wrap_mode_for(queue_id)
'''
HANDLED_OLD = '''            talk = _as_int(body.get("talk_time_seconds"))
            if talk > 0:
                increments["talk_time"] = talk
            remember_last_agent(domain, queue_id, body.get("caller_number"), name, now)
'''
HANDLED_NEW = '''            talk = _as_int(body.get("talk_time_seconds"))
            if talk > 0:
                increments["talk_time"] = talk
            # The switch reports this before the event manager's wrapup-start
            # arrives; both carry the same rule, so the row has it either way.
            assignments["wrap_mode"] = wrap_mode_for(queue_id)
            remember_last_agent(domain, queue_id, body.get("caller_number"), name, now)
'''

REPLACEMENTS = [
    ("AGENT_FIELDS", FIELDS_OLD, FIELDS_NEW),
    ("wrap_seconds_for", WRAP_FOR_OLD, WRAP_FOR_NEW),
    ("duty_state wrap block", DUTY_OLD, DUTY_NEW),
    ("seconds_until_free", FREE_OLD, FREE_NEW),
    ("AGENT_ACTIONS", ACTIONS_OLD, ACTIONS_NEW),
    ("call-start branch", HANDLER_OLD, HANDLER_NEW),
    ("wrapup-start branch", WRAPSTART_OLD, WRAPSTART_NEW),
    ("handled branch", HANDLED_OLD, HANDLED_NEW),
]


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    target = args[0] if args else DEFAULT_TARGET
    if not os.path.isfile(target):
        raise SystemExit("ABORT: not found: %s" % target)
    with io.open(target, "r", encoding="utf-8") as fh:
        src = fh.read()
    if APPLIED_MARKER in src:
        print("already applied, no-op")
        return
    for what, old, _ in REPLACEMENTS:
        n = src.count(old)
        if n != 1:
            raise SystemExit("ABORT: anchor for %s matched %d times, expected 1" % (what, n))
    out = src
    for _, old, new in REPLACEMENTS:
        out = out.replace(old, new, 1)
    if out.count(APPLIED_MARKER) != 1 or out.count('"wrapup-end", "wrapup-request",') != 1:
        raise SystemExit("ABORT: result did not contain the expected markers")
    if check_only:
        print("check ok: all %d anchors matched once, patch would apply" % len(REPLACEMENTS))
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-wrapup-modes-%s" % (target, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\n%s" % exc)
    print("applied. backup: %s" % backup)
    print("restart queue-agent-service, then test a queue saved with a wrap-up rule.")


if __name__ == "__main__":
    main()
