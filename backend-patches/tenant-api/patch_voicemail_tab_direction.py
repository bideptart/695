#!/usr/bin/env python3
"""
The Voicemails tab could not show a voicemail left by a colleague.

The list filter for `type === "voicemail"` required BOTH `is_voicemail = 1`
and `direction = "Inbound"`. But an internal extension-to-extension call is
logged as **Outbound** - it is the caller's browser placing it - so a voicemail
one colleague leaves another never matched, and the tab stayed empty however
many messages were waiting.

Real rows from mcm_1787400463485.call_history, both genuine voicemails with a
recording attached:

    Outbound | 6031_web -> 7242 | is_voicemail=1   <- never appeared
    Inbound  | 14422129488 -> 16059713935 | is_voicemail=1   <- appeared

`is_voicemail` is already the definitive marker; the column is set by the
ingest when a message is actually recorded. Direction adds nothing to that
judgement and only excludes valid rows, so it goes.

This cannot hide anything that was visible before - every row that matched the
old two-part condition still matches `is_voicemail = 1`. It only adds the
internal ones.

Who sees which voicemail is decided elsewhere and is untouched: the per-user
scope already matches on `destination_number` (among others), which is how a
message left FOR extension 7242 reaches 7242's list.

Applied to the compiled file rather than rebuilt: tenant-api carries live
dist-only patches (the recording permission gate) that a rebuild would wipe.
"""

import hashlib
import shutil
import sys
import time

TARGET = "/var/www/prod/tenant-api/dist/repositories/CallListRepository.js"

OLD = '''                if (type === "voicemail") {
                    where.is_voicemail = 1;
                    where.direction = "Inbound";
                }
'''

NEW = '''                if (type === "voicemail") {
                    // is_voicemail is the whole test. Requiring direction
                    // "Inbound" as well hid every voicemail left by a
                    // colleague, because an internal call is logged Outbound.
                    where.is_voicemail = 1;
                }
'''

EXPECTED_OCCURRENCES = 2


def main():
    apply = "--apply" in sys.argv
    with open(TARGET) as fh:
        text = fh.read()

    print("current md5: %s" % hashlib.md5(text.encode()).hexdigest())

    found = text.count(OLD)
    if found != EXPECTED_OCCURRENCES:
        print("REFUSING: found %d copies of the filter, expected %d."
              % (found, EXPECTED_OCCURRENCES))
        print("The file has changed shape - re-read it before patching.")
        return 1

    patched = text.replace(OLD, NEW)

    # The fault, restated.
    if 'where.direction = "Inbound";' in patched.split('type === "voicemail"')[1][:400]:
        print("REFUSING: a voicemail branch still pins the direction")
        return 1
    if patched.count('where.is_voicemail = 1;') < EXPECTED_OCCURRENCES:
        print("REFUSING: the is_voicemail test was lost")
        return 1
    # The other direction filters are somebody else's rules; leave them alone.
    if patched.count('where.direction = "Outbound";') != text.count('where.direction = "Outbound";'):
        print("REFUSING: an unrelated direction filter changed")
        return 1

    out = "/root/mcm-patches-20260905/CallListRepository.voicemail.js"
    with open(out, "w") as fh:
        fh.write(patched)
    print("wrote %s (md5 %s)" % (out, hashlib.md5(patched.encode()).hexdigest()))

    if not apply:
        print("\ndry run only. re-run with --apply, then reload tenant-api.")
        return 0

    backup = "%s.bak-vmtab-%s" % (TARGET, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(TARGET, backup)
    shutil.copy2(out, TARGET)
    print("backed up to %s" % backup)
    print("installed %s" % TARGET)
    return 0


if __name__ == "__main__":
    sys.exit(main())
