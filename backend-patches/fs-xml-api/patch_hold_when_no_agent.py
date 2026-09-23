#!/usr/bin/env python3
"""CC-10, part 1 of 3. Send "Hold callers when no one is on duty" to the switch.

THE CONTROL
  Admin > Phone system > Call queues > a queue > "Hold callers when no one is
  on duty", with a two-sided promise:

    On  - callers wait until somebody comes on duty, or until the timeout
          above sends them to the failover.
    Off - they go to the failover as soon as the last agent leaves.

  Stored, inverted, as settings.ring_strategy.leave_room_if_no_agent.

WHAT ACTS ON IT TODAY
  Nothing that can route a call. On 181 the only readers are
  /opt/fs-configuration-manager (builds callcenter.conf) and the Go build at
  /opt/fs-xml-api-1.2.5/fs-xml-api, which is not the process that runs. Both
  feed mod_callcenter, and on 181:

      fs_cli -x "module_exists mod_callcenter"   -> false
      fs_cli -x "callcenter_config queue list"   -> Command not found!

  callcenter-queue.lua, which is what actually runs the queue, has never read
  it. So every queue holds, in both switch positions. Hold is the safer of the
  two, so nobody has been harmed - but a support line with published hours
  cannot get the behaviour it is being offered.

THIS PATCH
  One channel variable out of the dialplan generator, in the same shape as
  cc_max_callers and cc_wrapup_time beside it:

      cc_hold_when_no_agent = 1   hold  (today's behaviour)
      cc_hold_when_no_agent = 0   leave for the failover

  Parts 2 and 3 give the Lua the number of people on duty (patch_on_duty_count.py,
  queue-agent-service) and the condition that uses both
  (patch_lua_hold_when_no_agent.py, callcenter-queue.lua). Applying this part
  alone changes nothing: the variable is set and nothing reads it.

THE POLARITY, WHICH IS A TRAP
  The stored key is the opposite of the screen's wording, and its default is
  the opposite of the live behaviour. Measured on 181, mycountrymobile_db.queues,
  19 Sep 2026:

      186 queues
       35  leave_room_if_no_agent = true   (screen shows Hold OFF)
        9  leave_room_if_no_agent = false  (screen shows Hold ON)
      142  the key is absent

  Every one of those 186 holds today. So an absent key is read here as HOLD -
  today's behaviour, and the safer answer - and only an explicit `true` sends
  callers away.

  That still means 35 queues change behaviour the first time this runs. That is
  not a bug in this patch: it is what those 35 admins' own screens say. Whether
  to let that happen at deploy, or to backfill them to hold first, is the
  owner's call and is written up in docs/BUILD-SWITCH-FIXES.md with the
  one-line backfill.

IDEMPOTENT
  Guarded by MARKER; both anchors asserted to appear exactly once.

USAGE
  patch_hold_when_no_agent.py [path]           dry run
  patch_hold_when_no_agent.py [path] --apply   writes, after a backup
  then: systemctl restart fs-xml-api   (NOT done here)
"""

import hashlib
import shutil
import sys
import time

TARGET_DEFAULT = "/opt/fs-xml-api-1.2.5/queue_media.py"
MARKER = "MCM_HOLD_NO_AGENT"

VAR_ANCHOR = '''STRATEGY_VARIABLE = "cc_ring_strategy"
WRAPUP_VARIABLE = "cc_wrapup_time"
MAX_CALLERS_VARIABLE = "cc_max_callers"
'''

VAR_REPLACEMENT = '''STRATEGY_VARIABLE = "cc_ring_strategy"
WRAPUP_VARIABLE = "cc_wrapup_time"
MAX_CALLERS_VARIABLE = "cc_max_callers"
# ''' + MARKER + ''': "Hold callers when no one is on duty".
# 1 = hold (what every queue does today, in both switch positions); 0 = send
# them to this queue's failover as soon as the last person goes off duty.
# Always sent, so the script never has to guess which way an absent variable
# means - and so a queue that is switched back reverts on the next call.
HOLD_NO_AGENT_VARIABLE = "cc_hold_when_no_agent"
'''

FN_ANCHOR = '''def queue_hours(queue):
'''

FN_REPLACEMENT = '''def queue_holds_without_agent(queue):
    """Does this queue hold a caller when nobody is on duty? (''' + MARKER + ''')

    The stored key is `settings.ring_strategy.leave_room_if_no_agent` and it is
    the INVERSE of the screen's question, which is why this function exists
    rather than the value being read inline and mis-read at the other end.

    Anything other than an explicit True holds - absent, null, an unexpected
    shape, an unreadable queue. That is what every queue does today, and it is
    the safer of the two answers: a caller kept waiting can still be answered,
    a caller sent to voicemail cannot be un-sent.
    """
    if not isinstance(queue, dict):
        return True
    settings = queue.get("settings")
    if not isinstance(settings, dict):
        return True
    strategy = settings.get("ring_strategy")
    if not isinstance(strategy, dict):
        return True
    leave = strategy.get("leave_room_if_no_agent")
    # Stored as a real boolean by the form; older records and some API paths
    # write the string. Only an unambiguous "leave" leaves.
    if leave is True:
        return False
    if isinstance(leave, str) and leave.strip().lower() in ("true", "1", "yes"):
        return False
    return True


def queue_hours(queue):
'''

USE_ANCHOR = '''    callers = queue_max_callers(queue)
    if callers:
        actions.append({"application": "set", "data": "%s=%d" % (MAX_CALLERS_VARIABLE, callers)})
'''

USE_REPLACEMENT = '''    callers = queue_max_callers(queue)
    if callers:
        actions.append({"application": "set", "data": "%s=%d" % (MAX_CALLERS_VARIABLE, callers)})
    # ''' + MARKER + ''': sent on every queue call, both ways round. An absent
    # variable would be indistinguishable from "this dialplan predates the
    # setting", and the script would have to guess.
    actions.append({"application": "set", "data": "%s=%d" % (
        HOLD_NO_AGENT_VARIABLE, 1 if queue_holds_without_agent(queue) else 0)})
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

    for name, anchor in (("variables", VAR_ANCHOR),
                         ("function", FN_ANCHOR),
                         ("behaviour actions", USE_ANCHOR)):
        n = text.count(anchor)
        if n != 1:
            print("REFUSING: the %s anchor matched %d times, expected 1" % (name, n))
            return 1

    patched = text
    patched = patched.replace(VAR_ANCHOR, VAR_REPLACEMENT, 1)
    patched = patched.replace(FN_ANCHOR, FN_REPLACEMENT, 1)
    patched = patched.replace(USE_ANCHOR, USE_REPLACEMENT, 1)

    if patched.count("def queue_holds_without_agent(") != 1:
        print("REFUSING: the reader is not defined exactly once")
        return 1
    if patched.count("HOLD_NO_AGENT_VARIABLE") != 2:
        print("REFUSING: expected the variable named twice (defined, used), found %d"
              % patched.count("HOLD_NO_AGENT_VARIABLE"))
        return 1
    if patched.count("def queue_hours(") != 1:
        print("REFUSING: queue_hours is no longer defined exactly once")
        return 1
    if patched.count("MAX_CALLERS_VARIABLE, callers") != text.count("MAX_CALLERS_VARIABLE, callers"):
        print("REFUSING: the max-callers cap was disturbed")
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
        print("\ndry run only. re-run with --apply, then: systemctl restart fs-xml-api")
        return 0

    backup = "%s.bak-holdnoagent-%s" % (target, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(target, backup)
    with open(target, "w") as fh:
        fh.write(patched)
    print("backed up to %s" % backup)
    print("installed. NOW: systemctl restart fs-xml-api")
    return 0


if __name__ == "__main__":
    sys.exit(main())
