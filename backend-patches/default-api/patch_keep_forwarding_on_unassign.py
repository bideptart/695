#!/usr/bin/env python3
"""Stop unassigning a user from a number from deleting the number's routing.

`unassignDidNumber()` clears `user_uuid` AND `forward_call_actions` together.
Those are two different things:

  * `user_uuid` is whose caller ID this number is.
  * `forward_call_actions` is where an INCOMING call to it goes.

A number can be routed to a Group, a Queue or an IVR with no user assigned at
all - that is the ordinary case for a main line. Clearing the routing when the
user changes silently deletes call handling somebody configured, and the number
then falls through to "no forward_call_actions for DID" on the switch: the
caller hears the busy treatment and is hung up on.

Only the unassign path is touched. `release()` further down clears the routing
too, and that one is correct - releasing a number really does give it up.

Idempotent: run it twice and the second run reports "already patched".
"""
import re, shutil, subprocess, sys, time

TARGET = "/var/www/prod/default-api/dist/controllers/DID/DidController.js"

BEFORE = """    yield DIDNumber_1.default.update({
        user_uuid: null,
        forward_call_actions: null,
    }, {"""

AFTER = """    yield DIDNumber_1.default.update({
        user_uuid: null,
    }, {"""

def main():
    src = open(TARGET).read()

    if BEFORE not in src:
        if AFTER in src:
            print("already patched - nothing to do")
            return 0
        print("REFUSING: the unassign block does not look the way this patch expects.")
        print("The build has changed. Re-check DidController.unassignDidNumber by hand.")
        return 1

    if src.count(BEFORE) != 1:
        print("REFUSING: expected exactly one unassign block, found %d" % src.count(BEFORE))
        return 1

    # release() clears the routing on purpose; make sure it is still there
    # afterwards, so this patch cannot be blamed for changing that behaviour.
    releases_before = src.count("update({ forward_call_actions: null }")

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-keep-forwarding-%s" % (TARGET, stamp)
    shutil.copy2(TARGET, backup)

    patched = src.replace(BEFORE, AFTER, 1)
    open(TARGET, "w").write(patched)

    assert patched.count("update({ forward_call_actions: null }") == releases_before, \
        "release() was altered - this patch must not touch it"

    print("backed up to", backup)
    subprocess.run(["node", "--check", TARGET], check=True)
    print("syntax OK")
    subprocess.run(["pm2", "reload", "default-api"], check=True)
    print()
    print("Applied. Unassigning a user from a number now leaves its routing alone.")
    print("Roll back with:")
    print("  cp %s %s && pm2 reload default-api" % (backup, TARGET))
    return 0

if __name__ == "__main__":
    sys.exit(main())
