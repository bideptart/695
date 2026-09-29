#!/usr/bin/env python3
"""Joining a campaign fails: "sip_contact" is not allowed #queue/agent/status.

THE DEFECT
----------
The Campaign Workspace sends the browser tab's SIP contact with every duty
change, so the switch knows WHICH tab to ring. campaign-api's agent-status
validator on 104.131.68.96 lists queue_uuid, campaign_uuid, status, state and
userDetail, and Joi refuses anything else - so every Join Campaign is refused
422 before it reaches the handler, and no agent can join any campaign.

WHY IT CAME BACK
----------------
This is not a new gap: the source rescued off the OLD host on 21 Sep
(backend-patches/campaign-api/rescue-20260921/live-src-20260921) has both
halves - `sip_contact` in schemas/queue.ts and the `ring_contact` write in
QueueRepository.setAgentQueueStatus. The 26 Sep rebuild of campaign-api on the
new host was made from a tree that did not carry them, so a feature that worked
on 181 is absent on 96. The bundle there is 1,285,294 bytes against 1,767,796
on 181, and `grep -c sip_contact` is 0 with `queue/agent/status` present as the
control.

WHAT THIS RESTORES, and nothing else
------------------------------------
Both halves, copied from that rescued source rather than reinvented:

  1. `sip_contact` becomes an accepted, optional, trimmed string of at most 200
     characters on the agent-status route. Optional matters: a caller that does
     not send it must leave the stored value alone.
  2. `setAgentQueueStatus` reads it and writes `updateData.ring_contact`, which
     is what the queue script rings. Without this half the join would stop
     failing while still ringing the wrong tab - a fix that looks like a fix.

Every other field keeps its rule. status and state stay required; the
queue_uuid/campaign_uuid "one of" stays.

SISTER PATCH
------------
`patch_queue_member_unknown.py` beside this file is ALSO absent on this host
(its userSchema does not end `.unknown(true)`), so saving a queue whose members
carry `display_name` will fail there exactly as it did on 181 on 23 Sep. Run
both, or the next screen breaks instead of this one.

SAFETY
------
  * dry run is the DEFAULT; `--apply` writes.
  * a timestamped `.bak-sipcontact-` copy is taken before the write.
  * each of the three anchors must match EXACTLY ONCE, and the result is run
    through `node --check` before it replaces anything.
  * re-running reports ALREADY APPLIED.
  * it restarts nothing. `pm2 reload campaign-api` is a DEPLOY and needs the
    owner.

  python3 patch_agent_status_sip_contact.py [--target <file>] [--apply]

TO PUT IT BACK: restore the `.bak-sipcontact-<stamp>` copy beside the target and
reload campaign-api. That makes joining a campaign fail again.
"""

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile
import time

MARKER = "MCM_SIP_CONTACT_V1"
DEFAULT_TARGET = "/var/www/prod/campaign-api/dist/src/index.js"

# The module source lives inside an eval("...") string, so its newlines are the
# two characters \ and n, and its quotes are escaped. These are raw strings for
# that reason: what is written here is what is in the file.

VALIDATOR_OLD = r"""    userDetail: userDetailSchema,\n})\n    .or('queue_uuid', 'campaign_uuid')"""

VALIDATOR_NEW = (
    r"""    /* """ + MARKER + r""": the browser tab that joined the campaign, as its SIP\n"""
    r"""       contact identity; \"\" clears it on leave. Optional, so a caller that\n"""
    r"""       does not send it leaves the stored value alone. Restored from the\n"""
    r"""       21 Sep rescued source, which the 26 Sep rebuild dropped. */\n"""
    r"""    sip_contact: joi_1.default.string().trim().allow(\"\", null).max(200).messages({\n"""
    r"""        \"string.base\": \"sip_contact must be a string\",\n"""
    r"""        \"string.max\": \"sip_contact is too long\",\n"""
    r"""    }),\n"""
    r"""    userDetail: userDetailSchema,\n})\n    .or('queue_uuid', 'campaign_uuid')"""
)

DESTRUCTURE_OLD = r"""const { status, state, campaign_uuid } = request;"""
DESTRUCTURE_NEW = r"""const { status, state, campaign_uuid, sip_contact } = request;"""

STATE_BLOCK_OLD = (
    r"""if (state) {\n                updateData.state = CommonHelper_1.default.capitalizeFirstLetter(state);\n            }"""
)

STATE_BLOCK_NEW = STATE_BLOCK_OLD + (
    r"""\n            /* """ + MARKER + r""": the tab that joined - set with the join,\n"""
    r"""               cleared with \"\" on leave. The picker hands this to the switch\n"""
    r"""               as ring_contact, and the queue script rings that tab only. */\n"""
    r"""            if (typeof sip_contact === \"string\") {\n"""
    r"""                updateData.ring_contact = sip_contact.trim().slice(0, 200);\n"""
    r"""            }"""
)

EDITS = [
    ("the agent-status validator", VALIDATOR_OLD, VALIDATOR_NEW),
    ("the handler's destructure", DESTRUCTURE_OLD, DESTRUCTURE_NEW),
    ("the ring_contact write", STATE_BLOCK_OLD, STATE_BLOCK_NEW),
]


def say(message):
    print(message, flush=True)


def node_check(source):
    handle, path = tempfile.mkstemp(suffix=".js")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as out:
            out.write(source)
        result = subprocess.run(["node", "--check", path], capture_output=True, text=True)
        return result.returncode == 0, (result.stderr or "").strip()
    finally:
        os.unlink(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", default=DEFAULT_TARGET)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()

    if not os.path.exists(args.target):
        say("REFUSED: %s is not there. Nothing was read." % args.target)
        return 1
    with open(args.target, encoding="utf-8") as handle:
        text = handle.read()

    say("target:      %s" % args.target)
    say("current md5: %s" % hashlib.md5(text.encode()).hexdigest())

    if MARKER in text:
        say("ALREADY APPLIED: %s is already in this bundle." % MARKER)
        return 0

    patched = text
    for name, old, new in EDITS:
        count = patched.count(old)
        if count != 1:
            say("REFUSED: %s was found %d times, wanted exactly 1." % (name, count))
            say("The bundle has changed shape - read it again before patching.")
            return 1
        patched = patched.replace(old, new, 1)
        say("  would change %s" % name)

    # The fault, restated as assertions rather than trusted.
    if patched.count("sip_contact") < 4:
        say("REFUSED: sip_contact appears %d times, expected the validator and the "
            "handler to add at least four." % patched.count("sip_contact"))
        return 1
    if patched.count("updateData.ring_contact") != 1:
        say("REFUSED: the ring_contact write was not made exactly once.")
        return 1
    for survives in ("agentStatusValidation", "queue/agent/status", "setAgentQueueStatus"):
        if patched.count(survives) != text.count(survives):
            say("REFUSED: %r was disturbed." % survives)
            return 1

    parsed, error = node_check(patched)
    if not parsed:
        say("REFUSED: the patched bundle does not parse: %s" % error)
        return 1

    out = "/tmp/index.sip-contact.js"
    with open(out, "w", encoding="utf-8") as handle:
        handle.write(patched)
    say("wrote %s (md5 %s)" % (out, hashlib.md5(patched.encode()).hexdigest()))

    if not args.apply:
        say("")
        say("dry run only. re-run with --apply, then reload campaign-api.")
        return 0

    backup = "%s.bak-sipcontact-%s" % (args.target, time.strftime("%Y%m%d-%H%M%S", time.gmtime()))
    shutil.copy2(args.target, backup)
    shutil.copy2(out, args.target)
    say("backed up to %s" % backup)
    say("installed %s" % args.target)
    say("")
    say("NOTHING WAS RESTARTED. `pm2 reload campaign-api` is a DEPLOY and needs the owner.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
