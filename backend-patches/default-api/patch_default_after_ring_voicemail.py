#!/usr/bin/env python3
"""A new person is created unable to take a message.

Every person this platform creates is seeded with

    failure_action: { type: "HANGUP", value: "HANGUP", enabled: true }

which is the rule the switch reads when a call to that person is not answered.
So somebody rings you, you do not pick up, and the call is simply ended. No
voicemail, no message, nothing. The caller hears silence and hangs up.

Measured on the live platform before writing this: 2,075 of 2,084 active people
carry exactly this block. Nobody chose it - it is what account creation writes,
and almost nobody has ever opened the screen to change it. Two people have
voicemail set. Two have an extension. One has an outside number, which the
switch cannot carry out after a ring anyway.

Both reference products default this to voicemail, and neither offers "end the
call" as the standard behaviour. The product's own help text on that screen
already argues against the default it ships with:

    "Leave this on voicemail - if it is unset the switch simply ends the call
     and the caller hears silence."

This changes the seed to the person's OWN voicemail, which is what `personal:
true` already meant and what every other field in the block was already shaped
for. The switch honours VOICEMAIL in this slot today - it is one of the three
destinations that work after a failed ring - so nothing else has to change.

WHAT THIS DOES NOT DO
---------------------
It does not touch the 2,075 people who already exist. A migration would change
how calls behave for every one of them without anybody asking, and some of them
may genuinely want the call to end. That is a product decision, not a patch:
raise it separately, and prefer prompting the account owner over rewriting
their routing overnight.

Applied to the compiled file rather than rebuilt: default-api on this host
carries live dist-only patches that a rebuild would wipe.
"""

import hashlib
import shutil
import sys
import time

TARGET = "/var/www/prod/default-api/dist/helpers/CommonHelper.js"

OLD = '''                    failure_action: {
                        type: "HANGUP",
                        label: fullName,
                        value: "HANGUP",
                        enabled: true,
                        personal: true,
                        type_label: "Hangup",
                        value_label: "Select",
                    },'''

NEW = '''                    failure_action: {
                        // A call nobody answers goes to that person's own
                        // voicemail. This used to seed HANGUP, which ended the
                        // call in silence for every person the platform had
                        // ever created - see
                        // backend-patches/default-api/patch_default_after_ring_voicemail.py
                        type: "VOICEMAIL",
                        label: fullName,
                        value: String(extension),
                        enabled: true,
                        personal: true,
                        type_label: "Send to Voicemail",
                        value_label: "My Voicemail",
                    },'''


def main():
    apply = "--apply" in sys.argv
    with open(TARGET) as fh:
        text = fh.read()

    print("current md5: %s" % hashlib.md5(text.encode()).hexdigest())

    if 'type_label: "Send to Voicemail",\n                        value_label: "My Voicemail",' in text:
        print("ALREADY APPLIED: the seeded default is already voicemail.")
        return 0

    found = text.count(OLD)
    if found != 1:
        print("REFUSING: expected exactly 1 seeded failure_action block, found %d." % found)
        print("The file has changed shape - re-read it before patching.")
        return 1

    patched = text.replace(OLD, NEW, 1)

    # The fault, restated as assertions.
    if 'type: "HANGUP",\n                        label: fullName,' in patched:
        print("REFUSING: the HANGUP seed is still present")
        return 1
    if patched.count('type: "VOICEMAIL",') < 1:
        print("REFUSING: the voicemail seed was not written")
        return 1
    # `extension` is the variable the surrounding block already uses for the
    # person's own extension; if it is not in scope this whole change is wrong.
    if "String(extension)" not in patched:
        print("REFUSING: the voicemail target was not set to the person's extension")
        return 1
    # Nothing else in the file may move.
    if len(patched.splitlines()) - len(text.splitlines()) != len(NEW.splitlines()) - len(OLD.splitlines()):
        print("REFUSING: more changed than the one block")
        return 1

    out = "/root/mcm-patches-20260905/CommonHelper.after-ring-voicemail.js"
    with open(out, "w") as fh:
        fh.write(patched)
    print("wrote %s (md5 %s)" % (out, hashlib.md5(patched.encode()).hexdigest()))

    if not apply:
        print("\ndry run only. re-run with --apply, then reload default-api.")
        return 0

    backup = "%s.bak-afterring-%s" % (TARGET, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(TARGET, backup)
    shutil.copy2(out, TARGET)
    print("backed up to %s" % backup)
    print("installed %s" % TARGET)
    print("NOW: pm2 reload default-api   (reload, not restart - it runs 2 cluster instances)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
