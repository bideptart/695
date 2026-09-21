#!/usr/bin/env python3
"""Resolve the target call's contact centre, and refuse a supervisor outside it.

THE GAP THIS CLOSES, IN THE AUDIT'S OWN WORDS
---------------------------------------------
    "S-3 is partial: role-level monitoring is not queue-level authorization."

Lane R refused an AGENT all five monitoring modes. It did not, and could not,
stop a supervisor of one contact centre listening to a call in another, and it
said so in its own header: socket-api is not told which queue the target
channel is in. Its socket patch honours `data.queue_uuid` if it ever arrives
and nothing ever sets it. A guard that cannot see the target's queue cannot
authorize by queue, and this is the half that makes the queue arrive.

WHERE THE QUEUE IS RESOLVED, AND WHY IT CAN ONLY BE HERE
--------------------------------------------------------
Off the live FreeSWITCH channel, in esl-manager, with `uuid_getvar`. That is
already where the TENANT is proved, for exactly the same reason: esl-manager is
the only participant that can read the truth of the target channel instead of a
claim about it. The browser names a call uuid or an agent extension and never a
queue, so a socket-api that authorized by queue would be trusting a queue id the
browser supplied, which is not authorization at all.

Every link measured on 104.194.8.181 (hostname `reliablesite`), 2026-09-20:

  1. `/opt/fs-xml-api-1.2.5/dialplan_service.py` -- the RUNNING service, pid
     3104258, started 2026-09-20 06:10:37 -- sets `sip_h_X-Queue` to the queue
     document's `_id`: lines 6131 and 6316 `str(record["_id"])`, line 5787
     `route_value`.
  2. `/etc/freeswitch/scripts/callcenter-queue.lua` line 33 reads
     `sip_h_X-Queue` into `queue_uuid`, line 45 `queue_key = queue_uuid`,
     line 55 sets `cc_queue_call = "true"`, line 56 sets `cc_queue_id`.
  3. THE AGENT LEG GETS IT TOO, and that is the leg monitoring targets:
     `stamp_queue_bridge_vars` (line 242) runs
     `uuid_setvar <bridge_uuid> cc_queue_id <queue_key>` on the bridged
     channel, alongside `cc_queue_call`, `cc_agent` and `agent_extension`.
  4. esl-manager already reads it: `variable_cc_queue_id` appears in its
     running bundle at the queue-bridge and queue-hangup handlers, and it
     logged 34 `QUEUE CALL BRIDGE DETECTED ... Queue: <id>` and 177 `QUEUE CALL
     HANGUP DETECTED ... Queue: <id>` lines in 48 hours. Positive control:
     `ESL` 72,703 lines in the same journal. Negative control: 0.
  5. `MonitorController.monitorCall` already does
     `sw.api("uuid_getvar", target.uuid + " sip_h_X-Domain", targetFs)`.
     Reading `cc_queue_id` is the same call with a different variable name.

THE LIVE NEGATIVE, STATED RATHER THAN HIDDEN
--------------------------------------------
At the time of writing the switch carried 22 channels and not one was a queue
call, so `uuid_getvar <uuid> cc_queue_id` returned `_undef_` on every one. That
is not the mechanism failing. On the four channels that had a tenant,
`sip_h_X-Domain` returned a real domain (positive control) while an invented
variable returned `_undef_` (negative control), so `_undef_` provably means
"not set on this channel", and the 48 hours of queue-call log lines provably
mean it IS set on channels that are queue calls. Reading it off a live queue
call needs a live queue call, which is a real call, which the work order
forbids and is right to.

WHAT THE REACH IS, AND WHERE IT COMES FROM
------------------------------------------
`monitor_scope`, minted by default-api at socket-verify from the caller's
RESOLVED system role and stored scope (patch_socket_monitor_authz.py), carried
through socket-api, and never touched by the browser -- the same trust chain
`domain` already uses. `queue_uuids: null` means company-wide.

THE DECISION, and every branch of it fails closed:

  company-wide reach              allowed, whatever the call is.
  narrow reach, lookup FAILED     REFUSED. We could not tell which contact
                                  centre this is, so we do not join it.
  narrow reach, not a queue call  REFUSED. A direct dial between two colleagues
                                  is in no contact centre, so it is in none of
                                  this caller's. The possessive rule -- *your*
                                  Contact Centres -- read honestly, and not as
                                  "any call I cannot attribute is fair game".
  narrow reach, queue in it       allowed.
  narrow reach, queue not in it   REFUSED.
  no monitor_scope at all         REFUSED, which is why the three halves land
                                  together or not at all.

Mirrors `decideMonitorQueue` and `resolveTargetQueue` in the website's
`src/lib/contact-center-roles.ts`, which is the tested half. If the two ever
disagree, the TypeScript is right and this is wrong.

ORDER, AND IT IS NOT OPTIONAL
-----------------------------
  1. default-api   mints `monitor` on socket-verify   ]  patch_socket_monitor_authz.py
  2. socket-api    forwards it as `monitor_scope`     ]
  3. esl-manager   resolves the queue and refuses     ]  this script

Applying 3 without 1 and 2 refuses every supervisor and contact-centre admin,
because a missing `monitor_scope` fails closed. Applying 1 and 2 without 3
leaves the queue half open, which is exactly where lane R stopped.

NOT PROVED BEHAVIOURALLY, AND MUST NOT BE MARKED CONFIRMED
----------------------------------------------------------
Firing it joins a real call on a real handset. What is owed:

    ALLOWED  a supervisor of contact centre X emits call-monitor against a live
             call in X -> expect it to connect.
    DENIED   the same supervisor, same event, same shape, against a live call
             in contact centre Y -> expect
             "That contact centre is not one of yours."
    Both queue ids must be real 24-hex ObjectIds. A dashed uuid would be
    dropped by the id check and BOTH halves would refuse, which would read as
    a working guard and prove nothing.

USAGE
    python3 patch_esl_monitor_queue.py                 # check, the default
    python3 patch_esl_monitor_queue.py --apply         # write, with a backup
    python3 patch_esl_monitor_queue.py --root /a/copy  # rehearse off the box
"""

import argparse
import datetime
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile

ESL_BUNDLE = "/opt/esl-manager/lib/index.js"

MARKER = "MCM_MONITOR_QUEUE_V1"

# --------------------------------------------------------------------------
# The insertion.
#
# The bundle is minified to one line, so the anchor is an exact literal that
# occurs EXACTLY ONCE and the script refuses if that is not true. It is placed
# immediately after the tenant proof and before anything is originated, so a
# refusal costs one `uuid_getvar` and never a channel.
# --------------------------------------------------------------------------
ANCHOR = "const targetExtension=target.extension||normalizeExtension(target.cid_num);"

INSERT = (
    "/*" + MARKER + " -- which contact centre is this call in, and is it one of yours?"
    " Resolved off the channel because that is the only place it is true; see the"
    " header of patch_esl_monitor_queue.py for the chain that puts it there.*/"
    "const mcmQueueIdLike=/^(?:[0-9a-f]{24}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;"
    "const mcmScope=data&&data.monitor_scope;"
    "if(!mcmScope||typeof mcmScope!==\"object\"){"
    "console.warn(\"Monitor refused: no monitor_scope on the request. socket-api and default-api must carry MCM_MONITOR_AUTHZ_V1; see patch_socket_monitor_authz.py. uuid=\"+target.uuid);"
    "return{ok:false,error:\"Sign in again to monitor calls.\"};}"
    "const mcmReach=mcmScope.queue_uuids;"
    "if(Array.isArray(mcmReach)){"
    "let mcmQueueId=\"\";let mcmResolved=true;"
    "try{mcmQueueId=varValue(await sw.api(\"uuid_getvar\",target.uuid+\" cc_queue_id\",targetFs));}"
    "catch(mcmError){mcmResolved=false;}"
    "if(!mcmResolved){"
    "console.warn(\"Monitor refused: could not read cc_queue_id uuid=\"+target.uuid+\" domain=\"+domain);"
    "return{ok:false,error:\"We could not tell which contact centre that call is in, so it was not joined.\"};}"
    "if(!mcmQueueId||!mcmQueueIdLike.test(mcmQueueId)){"
    "console.warn(\"Monitor refused: not a contact-centre call uuid=\"+target.uuid+\" domain=\"+domain+\" by=\"+((data&&data.requested_by)||\"?\"));"
    "return{ok:false,error:\"That call is not in one of your contact centres.\"};}"
    "const mcmAllowed=mcmReach.map(function(q){return String(q||\"\").trim();}).filter(function(q){return mcmQueueIdLike.test(q);});"
    "if(mcmAllowed.indexOf(mcmQueueId)===-1){"
    "console.warn(\"Monitor refused: queue not in reach queue=\"+mcmQueueId+\" uuid=\"+target.uuid+\" domain=\"+domain+\" by=\"+((data&&data.requested_by)||\"?\"));"
    "return{ok:false,error:\"That contact centre is not one of yours.\"};}"
    "data.resolved_queue_uuid=mcmQueueId;}"
) + ANCHOR


def say(message):
    print(message, flush=True)


def md5(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def node_check(source):
    """The temp file MUST end in `.js`: node --check refuses a file without a
    JavaScript extension and it reads as a syntax failure if you let it. It bit
    three lanes on this project."""
    handle = tempfile.NamedTemporaryFile("w", suffix=".js", delete=False)
    try:
        handle.write(source)
        handle.close()
        result = subprocess.run(["node", "--check", handle.name],
                                capture_output=True, text=True)
        return result.returncode == 0, (result.stderr or "").strip()
    finally:
        os.unlink(handle.name)


def backup(path):
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    target = "{0}.bak-monitorqueue-{1}".format(path, stamp)
    shutil.copy2(path, target)
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true",
                        help="write the change. Without it, nothing is written.")
    parser.add_argument("--root", default=ESL_BUNDLE,
                        help="the bundle to patch. Point it at a COPY to "
                             "rehearse off the live box.")
    args = parser.parse_args()
    path = args.root

    say("=" * 70)
    say("Monitoring: resolve the target's contact centre - {0}".format(
        "APPLY" if args.apply else "CHECK (default; nothing will be written)"))
    say("Host: {0}".format(os.uname().nodename))
    say("File: {0}{1}".format(path, "" if path == ESL_BUNDLE else "   [REHEARSAL]"))
    say("=" * 70)

    if not os.path.exists(path):
        say("")
        say("{0} does not exist on this host.".format(path))
        say("This patches esl-manager, which runs on 104.194.8.181.")
        say("Nothing was done.")
        return 2

    with open(path, "r", encoding="utf-8") as handle:
        original = handle.read()

    if MARKER in original:
        say("  ALREADY APPLIED (md5 {0})".format(md5(path)))
        return 0

    count = original.count(ANCHOR)
    if count == 0:
        say("  ANCHOR NOT FOUND.")
        say("    Treat this as a FAILURE, not a pass. The bundle has moved on")
        say("    and the patch must be re-derived against what is there.")
        return 1
    if count > 1:
        say("  ANCHOR IS AMBIGUOUS ({0} matches). Refusing to guess.".format(count))
        return 1
    say("  anchor found exactly once")

    # A control on the anchor search itself: the same search must find the
    # tenant proof, which is known to be there, and must NOT find an invented
    # string. A zero proves nothing until a control of the same shape lands.
    control = original.count('sip_h_X-Domain')
    negative = original.count('zzqq_not_in_this_bundle')
    say("  control: sip_h_X-Domain {0}, invented string {1}".format(control, negative))
    if control == 0:
        say("  The control found nothing either, so the anchor result means")
        say("  nothing. Refusing to write.")
        return 1

    patched = original.replace(ANCHOR, INSERT, 1)

    good, error = node_check(patched)
    if not good:
        say("  REFUSED: the patched bundle does not parse. Nothing written.")
        say("    node --check said: {0}".format(error))
        return 1
    say("  parses clean (node --check)")

    if not args.apply:
        say("  CHECK ONLY: would change {0}. Pass --apply to write it.".format(path))
        say("")
        say("  Would insert {0} bytes after the tenant proof and before any".format(len(INSERT) - len(ANCHOR)))
        say("  originate, so a refusal costs one uuid_getvar and never a channel.")
        return 0

    saved = backup(path)
    say("  backup: {0}".format(saved))
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(patched)
    say("  WRITTEN: {0} (md5 {1})".format(path, md5(path)))

    say("")
    say("A patched file on disk is NOT a patched file in the running process.")
    say("esl-manager is a systemd service and must be restarted, which is a")
    say("DEPLOY and needs the owner's explicit approval. Nothing was restarted.")
    say("")
    say("AND IT MUST NOT BE RESTARTED ALONE. Without MCM_MONITOR_AUTHZ_V1 on")
    say("default-api and socket-api there is no monitor_scope on the request,")
    say("and this refuses everybody. That is the fail-closed design working,")
    say("and it is still an outage. All three, together.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
