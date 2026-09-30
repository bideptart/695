#!/usr/bin/env python3
"""A status change took up to a minute to reach the switch.

Symptom reported: set yourself Busy or Do not disturb, set yourself back to
Available, and for the next little while calls still go to voicemail.

Cause: `person_record()` - the read that carries `call_forwarding.status`, and
therefore the whole presence decision - is cached for
CALLING_RULES_CACHE_SECONDS, which is 60. The header menu writes the new status
to the database immediately, but the dialplan keeps answering from a snapshot
taken up to a minute earlier. Every call placed inside that window is routed on
the OLD presence, which is exactly "the few times" in the report.

The same constant is shared by fifteen other caches on this module - owned
numbers, site caller ID, ring groups, licence counts, company hours, IVR hours,
recording policy, and so on. Those describe configuration an admin changes
occasionally, and a minute of staleness on them is the point of the cache.
Presence is different in kind: it is the one value on this record a person
changes several times an hour and expects to take effect on the very next call.

So presence gets its own, much shorter budget rather than the shared one being
lowered for everything.

Cost: `person_record` is a single indexed SELECT (company_uuid + extension) run
once per call leg. Going from a 60 s to a 5 s window turns at most one extra
query per call on a platform placing hundreds of calls a day. That is not a
load consideration; a wrong routing decision is.

Why not invalidate the cache when the status is written, which would be exact?
Because that needs the API to call this service on every presence change - a
second service to patch, a new inbound endpoint on the switch's dialplan
service, and a failure mode (the notification is lost) that silently restores
today's bug. A short read window has no such failure mode: it is late by at
most PRESENCE_CACHE_SECONDS, always, with nothing to go wrong. If presence ever
needs to be exact rather than prompt, the notification is the next step, and
this constant is where it would be turned off.

`person_switch_state` is deliberately NOT changed: it reads whether an account
is suspended or removed, which changes rarely and is not what anybody is
clicking in the header.
"""

import hashlib
import shutil
import sys
import time

TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"

ANCHOR = "CALLING_RULES_CACHE_SECONDS = 60"

NEW_CONST = '''CALLING_RULES_CACHE_SECONDS = 60

# Presence - Available / Busy / Do not disturb - is the one thing on a person's
# record that they change several times an hour and expect to take effect on the
# next call. It rides on person_record(), so that read gets its own short window
# instead of the shared 60 s one. See patch_presence_cache_ttl.py for why this
# is a separate number and not a lower shared one.
PRESENCE_CACHE_SECONDS = 5'''

OLD_READ = ('    if key in _person_cache and (now - _person_cache_time.get(key, 0)) '
            '< CALLING_RULES_CACHE_SECONDS:')
NEW_READ = ('    # Short window on purpose: this record carries presence.\n'
            '    if key in _person_cache and (now - _person_cache_time.get(key, 0)) '
            '< PRESENCE_CACHE_SECONDS:')


def main():
    apply = "--apply" in sys.argv
    with open(TARGET) as fh:
        text = fh.read()

    print("current md5: %s" % hashlib.md5(text.encode()).hexdigest())

    if "PRESENCE_CACHE_SECONDS" in text:
        print("ALREADY APPLIED: PRESENCE_CACHE_SECONDS is already defined.")
        return 0

    if text.count(ANCHOR) != 1:
        print("REFUSING: expected exactly 1 copy of the shared constant, found %d"
              % text.count(ANCHOR))
        return 1
    if text.count(OLD_READ) != 1:
        print("REFUSING: expected exactly 1 person_record cache read, found %d"
              % text.count(OLD_READ))
        return 1

    patched = text.replace(ANCHOR, NEW_CONST, 1).replace(OLD_READ, NEW_READ, 1)

    # The fault, restated as assertions.
    if "PRESENCE_CACHE_SECONDS = 5" not in patched:
        print("REFUSING: the new constant was not written")
        return 1
    if patched.count("< PRESENCE_CACHE_SECONDS:") != 1:
        print("REFUSING: expected exactly one cache read to use the new window")
        return 1
    # Every other cache must keep the shared window: this patch is about
    # presence, and quietly making the whole module chattier would be a
    # different change wearing this one's name.
    before = text.count("< CALLING_RULES_CACHE_SECONDS:")
    after = patched.count("< CALLING_RULES_CACHE_SECONDS:")
    if after != before - 1:
        print("REFUSING: %d other caches changed window, expected only 1 to move"
              % (before - after - 1))
        return 1
    # person_switch_state is explicitly out of scope.
    if "_person_state_cache and (now - _person_state_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS" not in patched:
        print("REFUSING: the account-state cache must keep the shared window")
        return 1

    try:
        compile(patched, TARGET, "exec")
    except SyntaxError as e:
        print("REFUSING: patched file does not compile: %s" % e)
        return 1
    print("syntax OK")

    out = "/root/mcm-patches-20260905/dialplan_service.presence_ttl.py"
    with open(out, "w") as fh:
        fh.write(patched)
    print("wrote %s (md5 %s)" % (out, hashlib.md5(patched.encode()).hexdigest()))

    if not apply:
        print("\ndry run only. re-run with --apply, then restart fs-xml-api.")
        return 0

    backup = "%s.bak-presencettl-%s" % (TARGET, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(TARGET, backup)
    shutil.copy2(out, TARGET)
    print("backed up to %s" % backup)
    print("installed %s" % TARGET)
    print("NOW: systemctl restart fs-xml-api")
    return 0


if __name__ == "__main__":
    sys.exit(main())
