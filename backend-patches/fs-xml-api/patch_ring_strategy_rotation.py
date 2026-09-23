#!/usr/bin/env python3
"""CC-8. A ring group's five ring strategies were two behaviours.

WHAT AN ADMIN CHOOSES
  Admin > Phone system > Groups > Ring Strategy offers five options, each with
  its own paragraph of explanation on screen:

      Ring All        everyone at once
      Linear          one after another, in the saved order
      Round Robin     "cycling through each agent in turn ... a fair
                      distribution of calls among the team members"
      Longest Idle    whoever has been free longest
      Random          (offered in the dropdown with no description at all)

WHAT THE SWITCH DID
  181:/opt/fs-xml-api-1.2.5/dialplan_service.py, department_bridge_target():

      separator = "," if strategy in ("", "ring_all", "simultaneous") else "|"
      return separator.join(per_member)

  The member list is used in the order the group was saved, every time. So:

      Ring All      correct
      Linear        correct - the saved order IS the point of linear
      Round Robin   rings the same person first on every call. Not a weaker
                    version of round robin; the exact opposite of it
      Random        never random
      Longest Idle  no idle input exists on this path at all

  Measured on 181 across all 82 tenant databases (19 Sep 2026):

      ring_all     24 groups     correct today
      linear        5 groups     correct today
      random        5 groups     WRONG - fixed here
      round_robin   2 groups     WRONG - fixed here
      longest_idle  2 groups     WRONG - NOT fixed here, see below

  38 ring groups; 9 of them were getting a behaviour nobody chose.

WHAT CHANGES
  The separator is untouched, so who rings together and who rings in turn is
  exactly as it was. Only the ORDER of the members in the bridge string moves,
  and only for the two strategies that were provably not doing what their own
  name says:

      round_robin   start the ring at a different member each call, rotating
      random        shuffle the members for this call

  Everything else - ring_all, linear, longest_idle, an empty strategy, an
  unknown strategy - takes the identical path it takes today and produces a
  byte-identical bridge string.

WHY A COUNTER IN THIS PROCESS AND NOT IN THE DATABASE
  This function is asked for a bridge string while a call is ringing. A write
  to MySQL or Mongo on that path buys durability with the caller's setup time,
  which is the wrong trade: the cost of losing the counter is that one call
  rings the first member again after a restart, and fs-xml-api restarts rarely.
  The counter is per group, keyed by the group's uuid, and is held under a lock
  because the dialplan service answers lookups from a fixed thread pool
  (main(): ThreadPoolExecutor, DIALPLAN_WORKERS).

WHAT THIS DOES NOT FIX, AND SAYS SO
  longest_idle still rings in the saved order. Nothing on the ring-group path
  knows how long anybody has been idle - that knowledge lives in the agent
  picker on 127.0.0.1:9006, which has it for QUEUES only. Making ring groups
  ask the picker for an order is a separate, larger item (CC-8b, size M, in
  docs/BUILD-SWITCH-FIXES.md). Until it is built, the option is labelled on
  screen as not in effect, so the dropdown stops promising it.

IDEMPOTENT
  Guarded by MARKER. A second run finds it and exits 0 having changed nothing.
  Both anchors are asserted to appear exactly once before anything is written.

USAGE
  patch_ring_strategy_rotation.py [path]            dry run, prints the diff size
  patch_ring_strategy_rotation.py [path] --apply    writes, after a backup

  Default path is the live file on 181. Run it against a LOCAL COPY first.
  The service must then be restarted for the change to run:
      systemctl restart fs-xml-api
  Restarting is deliberately not done here.
"""

import hashlib
import shutil
import sys
import time

TARGET_DEFAULT = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
MARKER = "MCM_RING_ROTATION"

# --- anchor 1: the import block -------------------------------------------
IMPORT_ANCHOR = "import socket\nimport time\nimport threading\n"
IMPORT_REPLACEMENT = (
    "import socket\n"
    "import time\n"
    "import threading\n"
    "import random  # " + MARKER + ": the Random ring strategy, which was not random\n"
)

# --- anchor 2: the function itself ----------------------------------------
FN_ANCHOR = '''def department_bridge_target(extensions, domain, strategy, company_uuid=None):
    """The bridge string that rings a group's members.

    Each member is reached on both their browser phone and their desk phone at
    once, which is what a single extension already does. How the MEMBERS are
    ordered against each other is the group's ring strategy: "ring_all" rings
    everybody together (","), and every other strategy the screen offers rings
    them one after another ("|"), which is the closest this switch can get to
    "longest idle" or "round robin" without a queue behind it.
    """
    if not extensions:
        return ""
    per_member = [f"[suppress_cng=true]user/{ext}_web@{domain},{desk_legs(company_uuid, ext, domain)}" for ext in extensions]
    separator = "," if strategy in ("", "ring_all", "simultaneous") else "|"
    return separator.join(per_member)
'''

FN_REPLACEMENT = '''# ''' + MARKER + ''': round robin has to remember something, or it is not round robin.
#
# One counter per group, kept in this process. Losing it to a restart costs one
# call's worth of fairness; writing it to a database would cost every ringing
# caller a write on the setup path, which is a far worse trade. The lock is
# needed because lookups are answered from a fixed thread pool (see main()).
_ROTATION_LOCK = threading.Lock()
_rotation_counter = {}


def _rotation_start(group_key, size):
    """Which member starts this call's ring, for a group that rotates.

    Returns 0 - today's behaviour, the first member - whenever there is nothing
    to rotate (one member) or nothing to rotate against (no group id). A roster
    that has shrunk since the last call is handled by the modulo, so removing
    people can never index past the end of the list.
    """
    if size <= 1 or not group_key:
        return 0
    with _ROTATION_LOCK:
        current = _rotation_counter.get(group_key, 0)
        _rotation_counter[group_key] = (current + 1) % size
    return current % size


def department_bridge_target(extensions, domain, strategy, company_uuid=None, group_key=None):
    """The bridge string that rings a group's members.

    Each member is reached on both their browser phone and their desk phone at
    once, which is what a single extension already does. How the MEMBERS are
    ordered against each other is the group's ring strategy:

      ring_all / simultaneous   joined with "," - everybody rings together
      round_robin               joined with "|", starting one member further
                                along than the last call, so the work goes
                                round the team instead of always landing on
                                whoever happens to be first in the list
      random                    joined with "|", shuffled for this call
      linear                    joined with "|", in the order the group was
                                saved - which is what linear means
      longest_idle              joined with "|", in the saved order. NOT the
                                behaviour the screen describes: nothing on this
                                path knows who has been idle longest. The agent
                                picker on :9006 does, for queues, and teaching
                                ring groups to ask it is CC-8b. The option is
                                labelled on screen as not in effect until then.

    Anything unrecognised rings in the saved order, exactly as before.
    """
    if not extensions:
        return ""
    order = list(extensions)
    simultaneous = strategy in ("", "ring_all", "simultaneous")
    if not simultaneous and len(order) > 1:
        if strategy == "round_robin":
            start = _rotation_start(group_key, len(order))
            order = order[start:] + order[:start]
        elif strategy == "random":
            random.shuffle(order)
    per_member = [f"[suppress_cng=true]user/{ext}_web@{domain},{desk_legs(company_uuid, ext, domain)}" for ext in order]
    separator = "," if simultaneous else "|"
    return separator.join(per_member)
'''

# --- anchor 3: the one call site, which must now pass the group's uuid ----
CALL_ANCHOR = (
    '        target = department_bridge_target(members, domain, '
    'group.get("strategy") or "ring_all", company_uuid)\n'
)
CALL_REPLACEMENT = (
    '        # ' + MARKER + ': route_value is the group\'s uuid, and is what the\n'
    '        # rotation counter is kept per. Without it round robin has nothing to\n'
    '        # rotate against and falls back to the saved order.\n'
    '        target = department_bridge_target(members, domain, '
    'group.get("strategy") or "ring_all", company_uuid, group_key=route_value)\n'
)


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

    for name, anchor in (("import", IMPORT_ANCHOR),
                         ("function", FN_ANCHOR),
                         ("call site", CALL_ANCHOR)):
        n = text.count(anchor)
        if n != 1:
            print("REFUSING: the %s anchor matched %d times, expected 1" % (name, n))
            return 1

    patched = text
    patched = patched.replace(IMPORT_ANCHOR, IMPORT_REPLACEMENT, 1)
    patched = patched.replace(FN_ANCHOR, FN_REPLACEMENT, 1)
    patched = patched.replace(CALL_ANCHOR, CALL_REPLACEMENT, 1)

    # The fault, restated as assertions. Each of these was a way this patch
    # could look applied and be wrong.
    if patched.count("def department_bridge_target(") != 1:
        print("REFUSING: department_bridge_target is no longer defined exactly once")
        return 1
    if patched.count("department_bridge_target(members, domain") != 1:
        print("REFUSING: the call site is no longer exactly one")
        return 1
    if patched.count('separator = "," if simultaneous else "|"') != 1:
        print("REFUSING: the separator line did not survive")
        return 1
    if 'strategy in ("", "ring_all", "simultaneous")' not in patched:
        print("REFUSING: the ring_all test was lost - every group would ring in turn")
        return 1
    if patched.count("suppress_cng=true") != text.count("suppress_cng=true"):
        print("REFUSING: the comfort-noise suppression changed (see the note above "
              "the function: 11 of 33 dropped calls on 4-5 Sep 2026 came from this)")
        return 1
    if patched.count("import random") != 1:
        print("REFUSING: random imported %d times" % patched.count("import random"))
        return 1

    # It must still parse. A dialplan service that will not start is every call
    # on the platform, not one ring group.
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

    backup = "%s.bak-ringrotation-%s" % (target, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(target, backup)
    with open(target, "w") as fh:
        fh.write(patched)
    print("backed up to %s" % backup)
    print("installed. NOW: systemctl restart fs-xml-api")
    return 0


if __name__ == "__main__":
    sys.exit(main())
