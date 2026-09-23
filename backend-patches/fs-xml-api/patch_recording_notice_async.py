#!/usr/bin/env python3
"""Stop the outbound recording notice wedging carrier legs.

THE DEFECT (docs/DEFECT-RECORDING-NOTICE-ORPHANS-CARRIER-LEGS-2026-09-22.md)
---------------------------------------------------------------------------
On an outbound call the compliance notice is attached to the carrier B-leg as

    export execute_on_answer=playback /etc/freeswitch/sounds/mcm/recording-announcement.wav

`execute_on_answer` runs the application INLINE, in the B-leg's answer hook, and
`playback` blocks for the length of the file. Those four seconds race the bridge
hand-off. Eight sessions over eleven days finished the playback and never left
it. The inbound branch of the same function plays the same file by ordinary
dialplan actions and has wedged zero times - that control is what makes this a
diagnosis rather than a theory.

THE FIX: one `::` instead of a space
------------------------------------
`switch_channel_execute_on_value()` (switch_channel.c:3733 in 1.10.12) parses the
variable's value and, when it finds a bare `::`, sets `bg` and dispatches to
`switch_core_session_execute_application_async()` instead of the blocking
`switch_core_session_execute_application()`:

    } else if (*p == ':' && (*(p+1) == ':')) { bg++; break; }
    ...
    if (bg) status = switch_core_session_execute_application_async(...);

and the async form splits the app from its argument on that same `::`
(switch_core_session.c, `if (!arg && strstr(app, "::"))`) and QUEUES the app as a
private event rather than running it:

    switch_core_session_queue_private_event(session, &execute_event, SWITCH_FALSE);

So `playback::<path>` returns immediately. The answer hook no longer blocks and
there is nothing left to race the bridge hand-off.

WHY THE NOTICE STILL PLAYS - the question that had to be settled
---------------------------------------------------------------
A queued event that nobody dequeues would be WORSE than a wedge: silent
compliance failure instead of a visible stuck call. It is dequeued.
`audio_bridge_thread()` (switch_ivr_bridge.c:558) parses its own session's
private events mid-bridge:

    if (read_frame_count > DEFAULT_LEAD_FRAMES && switch_channel_media_ack(chan_a)
        && switch_core_session_private_event_count(session_a)) {
            ... INDICATE_UNBRIDGE; switch_ivr_parse_next_event(session_a); INDICATE_BRIDGE ...

and BOTH legs run that function as their own `session_a`: the A-leg directly
(switch_ivr_bridge.c:1794) and the B-leg through `CS_EXCHANGE_MEDIA` ->
`audio_bridge_on_exchange_media()` -> `audio_bridge_thread(NULL, b_leg)`
(switch_ivr_bridge.c:979). The unbridge/parse/bridge cycle is the switch's own
designed way to run an application on a bridged leg - the same mechanism
`uuid_broadcast` uses.

The `CF_BLOCK_BROADCAST_UNTIL_MEDIA` flag the async path sets is not a hazard
here: the dequeue condition above already requires `switch_channel_media_ack`,
and this fires on answer, when media is up.

WHAT THIS PATCH DELIBERATELY DOES NOT DO
----------------------------------------
* It does not move the notice to the A-leg. The called party must hear it; who
  hears it is a product decision, not an engineering one.
* It does not change the file, the wording, or either consent rule.
* It does not touch the inbound branch, which has never wedged.
* It does NOT use `execute_on_orphaned_bleg`. That was the earlier
  recommendation and READING THE SOURCE REFUTES IT - see below.

`execute_on_orphaned_bleg` WOULD HAVE MADE THINGS WORSE
-------------------------------------------------------
switch_ivr_bridge.c:1014 fires it only for an UNANSWERED leg, and only as an
ALTERNATIVE to hanging up:

    if (!switch_channel_test_flag(channel, CF_ANSWERED)) {
        if (switch_channel_execute_on(channel, "execute_on_orphaned_bleg") == SWITCH_STATUS_SUCCESS) x++;
        if (switch_channel_api_on(channel, "api_on_orphaned_bleg") == SWITCH_STATUS_SUCCESS) x++;
        if (!x) switch_channel_hangup(channel, SWITCH_CAUSE_ORIGINATOR_CANCEL);

An unanswered orphan is ALREADY hung up with ORIGINATOR_CANCEL when no hook is
set. Setting one SUPPRESSES that hangup. So the proposed
`execute_on_orphaned_bleg=hangup ORIGINATOR_CANCEL` buys nothing, and any
non-hangup value would CREATE orphans rather than clear them. It is also
irrelevant to our eight, which all answered - they completed a playback. The
originate-side site (switch_ivr_originate.c:3847) fires only under
CF_XFER_ZOMBIE, an attended-transfer case that is not ours either.

THE TARGET - and the wrong one that will also match
---------------------------------------------------
The file that runs is /opt/fs-xml-api-1.2.5/dialplan_service.py on 181. As of
23 Sep 2026 it is sha256 b3ecd55ffacfed8a / md5 22be917025c0fb7b, 310231 bytes,
mtime 2026-09-21 14:02:59, and the service's own unit confirms the path
(ExecStart=/usr/bin/python3 /opt/fs-xml-api-1.2.5/dialplan_service.py).

**This repo's backend-patches/fs-xml-api/running/dialplan_service.py is a STALE
SNAPSHOT** (sha256 3bd7d60ecd7f746f) and BOTH anchors match it too. Applying to
it changes nothing on any switch while looking exactly like success. Check the
fingerprint of what you are pointing at.

fs-xml-api serves the dialplan for EVERY call on the platform. It is a shared
deploy target and it was written to three times by other hands between 21 and 22
September. Confirm nobody else is working there first.

    python3 patch_recording_notice_async.py --check <dialplan_service.py>
    python3 patch_recording_notice_async.py --apply <dialplan_service.py>
"""
import hashlib, io, sys, time


def _sha(path):
    with io.open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()

MARK = "MCM_RECORDING_NOTICE_ASYNC"

# Site B - the stock notice in recording_actions(). Anchored on the whole
# dict entry so a bare "execute_on_answer=playback" elsewhere cannot match.
STOCK_ANCHOR = '''            {"application": "export",
             "data": "execute_on_answer=playback /etc/freeswitch/sounds/mcm/recording-announcement.wav"},
'''
STOCK_REPLACEMENT = '''            # MCM_RECORDING_NOTICE_ASYNC - two changes, both load-bearing:
            #   nolocal:  the notice must fire on the CARRIER leg only. Plain
            #             "export" also sets the variable on the agent's own leg,
            #             so the agent heard the notice too AND their leg stuck in
            #             the same playback. 10 agent legs were found wedged this
            #             way. "nolocal:" keeps the prefixed name locally (which
            #             never matches the answer hook) and exports the clean one.
            #   ::        makes the switch QUEUE the playback as a private event
            #             instead of running it inline in the answer hook, where
            #             its blocking seconds raced the bridge hand-off.
            # See the patch docstring for the source that establishes both.
            {"application": "export",
             "data": "nolocal:execute_on_answer=playback::/etc/freeswitch/sounds/mcm/recording-announcement.wav"},
'''

# Site A - the company's own recorded notice, same construction, same defect.
CUSTOM_ANCHOR = '''                return [{"application": "export", "data": "execute_on_answer=playback %s" % path}]
'''
CUSTOM_REPLACEMENT = '''                # MCM_RECORDING_NOTICE_ASYNC: see the stock notice below for why
                # "nolocal:" and why "::". Both are required.
                return [{"application": "export", "data": "nolocal:execute_on_answer=playback::%s" % path}]
'''

# A control: this must still be present and untouched afterwards. The inbound
# branch is the thing that proves the diagnosis; if a patch run damages it the
# evidence base goes with it.
INBOUND_CONTROL = '{"application": "pre_answer", "data": ""}'


def main(argv):
    if len(argv) != 3 or argv[1] not in ("--check", "--apply"):
        print(__doc__)
        return 2
    mode, path = argv[1], argv[2]
    with io.open(path, encoding="utf-8") as f:
        text = f.read()

    if MARK in text:
        print("already applied")
        return 0

    for name, anchor in (("stock notice", STOCK_ANCHOR), ("company notice", CUSTOM_ANCHOR)):
        n = text.count(anchor)
        if n != 1:
            print("%s anchor found %d times, expected 1; not touching the file" % (name, n))
            return 2

    n = text.count(INBOUND_CONTROL)
    if n < 1:
        print("the inbound branch control is missing from this file; wrong target. Not touching it")
        return 2

    print("target: %s bytes, sha256 %s" % (len(text.encode("utf-8")), _sha(path)[:16]))
    if "running/" in path.replace("\\", "/"):
        print("WARNING: that path looks like this repo's STALE running/ snapshot, not the switch.")
        print("         The live file is /opt/fs-xml-api-1.2.5/dialplan_service.py on 181.")

    if mode == "--check":
        print("check ok: both anchors found once, inbound control present %d times; nothing written" % n)
        return 0

    new = text.replace(STOCK_ANCHOR, STOCK_REPLACEMENT).replace(CUSTOM_ANCHOR, CUSTOM_REPLACEMENT)
    if new.count(INBOUND_CONTROL) != n:
        print("the inbound control count changed; refusing to write")
        return 2

    bak = "%s.bak-recording-notice-async-%s" % (path, time.strftime("%Y%m%d-%H%M%S"))
    with io.open(bak, "w", encoding="utf-8") as f:
        f.write(text)
    with io.open(path, "w", encoding="utf-8") as f:
        f.write(new)
    print("applied; backup: %s" % bak)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
