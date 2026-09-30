#!/usr/bin/env python3
"""A queue could not be saved at all once the greeting picker carried a uuid.

Symptom, reported 10 Sep 2026 from the Add Call Queue screen:

    "settings.media.waiting.uuid" is not allowed  #queue/upsert

and the queue is not created. Not the greeting - the whole queue, whatever else
the admin had filled in across six tabs.

WHY
  schemas/queue.ts validates `media` as six NAMED greeting slots, each
  Joi.object({ enabled, label, value }) with nothing else permitted, and then
  puts `.unknown(true)` on the PARENT `media` object. That parent tolerance was
  added for exactly this class of failure - an unlisted slot (`delay`) used to
  422 the entire save - but it only tolerates unlisted SLOTS. It does not reach
  inside the six slots it does know, so an extra key on one of them is still
  fatal.

  The greeting picker now carries `uuid` and `is_default` alongside label and
  value, so the moment somebody chose a greeting, the save died.

WHAT THIS CHANGES
  Adds `.unknown(true)` to each of the six named greeting slots, so the tolerance
  works at both depths for the same reason it was granted at the first: an
  unrecognised greeting field should mean that field is ignored, never that
  nobody can save a queue.

  The three fields that matter keep their validation exactly as they are -
  `enabled` still has to be a boolean, `label` and `value` still have to be
  present strings. Nothing is loosened about the data the switch actually reads.

RELATIONSHIP TO THE WEBSITE FIX
  The website has ALREADY stopped sending uuid/is_default on these six slots, so
  queue creation works today without this patch. This is defence in depth: the
  next field added to the greeting picker should not be able to take queue
  saving down again. Verified before writing the website change: none of the 64
  live queues carries a uuid in media, and the switch plays a greeting by its
  `value` (the file name), so nothing was reading what stopped being sent.

Applied to the compiled bundle rather than rebuilt: campaign-api on this host
carries live bundle patches a rebuild would wipe.
"""

import hashlib
import re
import shutil
import sys
import time

TARGET = "/var/www/prod/campaign-api/dist/src/index.js"

# Each named slot compiles to this shape in the bundle. The message strings are
# what make each one uniquely findable.
SLOTS = [
    "Media Welcome value key is required",
    "Media Hold value key is required",
    "Media waiting value key is required",
    "Media ring tone value key is required",
    "Media no agent available value key is required",
    "Media all agent busy value key is required",
]


def main():
    apply = "--apply" in sys.argv
    with open(TARGET) as fh:
        text = fh.read()

    print("current md5: %s" % hashlib.md5(text.encode()).hexdigest())

    patched = text
    changed = 0
    for marker in SLOTS:
        count = patched.count(marker)
        if count != 1:
            print("REFUSING: expected exactly 1 %r, found %d" % (marker, count))
            print("The bundle has changed shape - re-read it before patching.")
            return 1

        # From the marker, find the `}).required()` that closes this slot and
        # insert the tolerance immediately before it. Anchored to the marker so
        # it cannot attach itself to a different object.
        at = patched.index(marker)
        close = patched.find("})", at)
        if close == -1:
            print("REFUSING: could not find the end of the slot for %r" % marker)
            return 1
        if patched[close:close + 40].find("unknown(!0)") != -1 or \
           patched[close:close + 40].find("unknown(true)") != -1:
            print("  already tolerant: %s" % marker)
            continue
        patched = patched[:close + 2] + ".unknown(!0)" + patched[close + 2:]
        changed += 1

    if not changed:
        print("ALREADY APPLIED: every named greeting slot already tolerates extra keys.")
        return 0

    # The fault, restated as assertions.
    if patched.count(".unknown(!0)") < text.count(".unknown(!0)") + changed:
        print("REFUSING: the tolerance was not written the expected number of times")
        return 1
    for marker in SLOTS:
        if patched.count(marker) != 1:
            print("REFUSING: %r no longer appears exactly once" % marker)
            return 1
    if len(patched) - len(text) != changed * len(".unknown(!0)"):
        print("REFUSING: more changed than the six insertions")
        return 1

    out = "/root/mcm-patches-20260905/index.queue-media-slot-unknown.js"
    with open(out, "w") as fh:
        fh.write(patched)
    print("wrote %s (md5 %s), %d slot(s) made tolerant"
          % (out, hashlib.md5(patched.encode()).hexdigest(), changed))

    if not apply:
        print("\ndry run only. re-run with --apply, then reload campaign-api.")
        return 0

    backup = "%s.bak-queuemedia-%s" % (TARGET, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(TARGET, backup)
    shutil.copy2(out, TARGET)
    print("backed up to %s" % backup)
    print("installed %s" % TARGET)
    print("NOW: pm2 reload campaign-api")
    return 0


if __name__ == "__main__":
    sys.exit(main())
