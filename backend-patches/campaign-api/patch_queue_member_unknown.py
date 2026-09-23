#!/usr/bin/env python3
"""A queue could not be SAVED once the member list carried one extra field.

Symptom, reported 23 Sep 2026 from the Update Call Queue screen:

    "members[0].display_name" is not allowed  #queue/upsert

and the whole queue save fails - not the member, the queue, whatever else the
admin had filled in across six tabs. Exactly the shape of the greeting-slot
failure that `patch_queue_media_slot_unknown.py` beside this file was written
for, one level down.

WHY
  `schemas/queue.ts` validates every member AND the manager with one
  `userSchema`, a Joi object listing extension, name, email, profile, role,
  user_uuid, skills, timeout, tier, rating, skill_stars, skill_names and
  suspended_member. Joi refuses an unlisted key by default. The website sends
  the stored roster straight back on every save, so the moment the people list
  started carrying `display_name`, every save of every queue that had a member
  died - and a queue must have at least one member.

  The same thing had already happened twice on this schema: once when the
  greeting picker gained `uuid`, and once when `tier` and `rating` were added.
  The pattern is not "this field"; it is "the roster round-trips, so unlisted
  keys must be tolerated".

WHAT THIS CHANGES
  One thing: `.unknown(true)` on `userSchema`, so an unlisted key on a member
  or on the manager is ignored rather than fatal. Every field the switch
  actually reads keeps its rule - extension, name, email, role and user_uuid
  are still required, tier is still 1-3, rating is still 0-100.

ALREADY LIVE, AND THAT IS WHY THIS EXISTS
  Another session made this exact edit on 104.194.8.181 by hand at 13:26:52 UTC
  on 23 Sep 2026 and reloaded campaign-api at 13:26:56 (backup beside the file:
  `index.js.bak-20260923-132649`). It fixed the live symptom and it is NOT in
  any repository, so a campaign-api rebuild would silently bring the failure
  back. This script is that edit, written down, and on 181 today it reports
  ALREADY APPLIED and changes nothing.

Applied to the compiled bundle rather than rebuilt: campaign-api on this host
carries live bundle patches a rebuild would wipe.

  python3 patch_queue_member_unknown.py            # dry run
  python3 patch_queue_member_unknown.py --apply    # write, then reload

TO PUT IT BACK: restore the `.bak-queuemember-<stamp>` copy this script makes
beside the target, then `pm2 reload campaign-api`. Rolling it back means any
extra field on a member fails every queue save again.
"""

import hashlib
import shutil
import sys
import time

TARGET = "/var/www/prod/campaign-api/dist/src/index.js"

# The member/manager schema, as it compiles into the bundle. Unique by content.
ANCHOR = "const userSchema = joi_1.default.object({"
# The object's own closing brace sits at the start of its own line. The source
# lives inside an eval() string, so the newline is an escaped one.
CLOSE = "\\n})"
TOLERANCE = ".unknown(true)"


def main():
    apply = "--apply" in sys.argv
    with open(TARGET) as fh:
        text = fh.read()

    print("current md5: %s" % hashlib.md5(text.encode()).hexdigest())

    count = text.count(ANCHOR)
    if count != 1:
        print("REFUSING: expected exactly 1 %r, found %d" % (ANCHOR, count))
        print("The bundle has changed shape - re-read it before patching.")
        return 1

    at = text.index(ANCHOR)
    close = text.find(CLOSE, at)
    if close == -1:
        print("REFUSING: could not find the end of userSchema")
        return 1
    after = close + len(CLOSE)

    if text[after:after + len(TOLERANCE)] == TOLERANCE or \
       text[after:after + len(".unknown(!0)")] == ".unknown(!0)":
        print("ALREADY APPLIED: userSchema already tolerates unlisted member keys.")
        return 0

    patched = text[:after] + TOLERANCE + text[after:]

    # The fault, restated as assertions.
    if len(patched) - len(text) != len(TOLERANCE):
        print("REFUSING: more changed than the one insertion")
        return 1
    if patched.count(ANCHOR) != 1:
        print("REFUSING: the anchor no longer appears exactly once")
        return 1
    for required in ('user_uuid: joi_1.default.string().required()',
                     'email: joi_1.default.string().email().required()'):
        if patched.count(required) != text.count(required):
            print("REFUSING: a member rule that must survive was disturbed: %r" % required)
            return 1

    out = "/tmp/index.queue-member-unknown.js"
    with open(out, "w") as fh:
        fh.write(patched)
    print("wrote %s (md5 %s)" % (out, hashlib.md5(patched.encode()).hexdigest()))

    if not apply:
        print("\ndry run only. re-run with --apply, then reload campaign-api.")
        return 0

    backup = "%s.bak-queuemember-%s" % (TARGET, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(TARGET, backup)
    shutil.copy2(out, TARGET)
    print("backed up to %s" % backup)
    print("installed %s" % TARGET)
    print("NOW: pm2 reload campaign-api  - which is a DEPLOY and needs the owner")
    return 0


if __name__ == "__main__":
    sys.exit(main())
