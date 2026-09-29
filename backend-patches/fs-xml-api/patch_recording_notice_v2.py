#!/usr/bin/env python3
"""The outbound recording notice, both fixes in ONE pass, for the new backend host.

WHY THIS EXISTS AS A SINGLE PATCHER
-----------------------------------
On 181 this shipped as two patches: MCM_RECORDING_NOTICE_ASYNC (23 Sep) and then
MCM_NOTICE_XML_SAFE (24 Sep), which corrected `nolocal:` to `_nolocal_`. Applying
those in sequence on a live host leaves a window - however short - in which the
COLON form is live, and **every call placed in that window has its CDR destroyed**.
That happened: 22 call records on 181, unparsable, in the two days between.

The new host (`104.131.68.96`, `Unified-Backend`) carries NEITHER form, so there is
no migration to perform and no reason to reproduce that window. One patch, the
correct spelling from the start, no intermediate state.

WHAT IT FIXES - two faults in two lines
---------------------------------------
1. **The announcement blocks.** `execute_on_answer=playback <path>` runs the
   application INLINE in the answer hook and holds the leg for the length of the
   clip. Those seconds race the bridge hand-off and wedge carrier legs: 14 real
   sessions were found stuck on 181, the oldest four days old, and two more wedged
   inside a 53-minute window when the host was restarted but not yet patched.

   `playback::<path>` makes the switch QUEUE the application as a private event
   instead (`switch_channel.c:3733` dispatches a value containing a bare `::` to
   `switch_core_session_execute_application_async`, which splits on that `::` and
   calls `switch_core_session_queue_private_event`). The B-leg's own bridge thread
   dequeues it mid-bridge at `switch_ivr_bridge.c:558`, and BOTH legs run that
   function as their own `session_a` - the A-leg at `:1794`, the B-leg via
   `CS_EXCHANGE_MEDIA` at `:979`. So it still plays; it no longer blocks.

2. **The notice fires on the AGENT's leg too.** Plain `export` sets the variable
   locally as well as propagating it, so `execute_on_answer` lands on the A-leg and
   fires when the agent's own phone answers. Ten agents' legs were found wedged in
   a notice they should never have played. The installer's own docstring says the
   notice is armed this way precisely so it does not announce to the agent - and
   plain `export` defeats that intent.

   `_nolocal_` keeps the prefixed name locally and exports the clean name to the
   carrier leg (`switch_channel.c:1326` for the local set, `:1282` for the strip on
   export). `switch_channel_execute_on()` matches its variable from the START of the
   name, so `_nolocal_execute_on_answer` cannot trigger the A-leg hook.

WHY `_nolocal_` AND NOT `nolocal:`
---------------------------------
FreeSWITCH accepts both spellings identically. But **FreeSWITCH writes channel
variable names into the CDR as XML TAG NAMES**, and a colon is an XML namespace
prefix. `nolocal:` is undeclared, so the parser rejects the entire document:

    xml.etree.ElementTree.ParseError: unbound prefix

Measured on 181: 22 CDR files, 22 carrying `<nolocal:execute_on_answer>`, **0
parsing**. All 22 were `a_<uuid>` A-leg files - 22 separate calls, 12 answered and
**10 never answered**, because the `export` happens at call setup and the playback
only fires if the far end answers. The damage scaled with outbound ATTEMPTS.

`<_nolocal_execute_on_answer>` parses. Verified both ways.

WHAT THIS DELIBERATELY DOES NOT TOUCH
-------------------------------------
* The inbound branch. It uses `pre_answer` + an in-dialplan `playback`, has never
  wedged once, and is the control that made the diagnosis causal rather than
  correlational. Asserted unchanged.
* The file, the wording, and both consent rules.
* Who hears it: the notice still plays to the CALLED party on an outbound call.
  That is the compliance behaviour and moving it would be a product decision.

    python3 patch_recording_notice_v2.py --check <dialplan_service.py>
    python3 patch_recording_notice_v2.py --apply <dialplan_service.py>
"""
import hashlib, io, sys, time

MARK = "MCM_RECORDING_NOTICE_V2"

STOCK_ANCHOR = '''            {"application": "export",
             "data": "execute_on_answer=playback /etc/freeswitch/sounds/mcm/recording-announcement.wav"},
'''
STOCK_REPLACEMENT = '''            # MCM_RECORDING_NOTICE_V2 - three things here are load-bearing:
            #   export       not "set": set is local-only, so the AGENT would hear the
            #                notice and the customer never would.
            #   _nolocal_    sends it to the carrier leg ONLY. Plain export also sets
            #                it on the agent's own leg, so the agent heard the
            #                customer's notice and their phone stuck in it - ten legs
            #                were found wedged that way. And it must be the
            #                UNDERSCORE spelling: "nolocal:" is identical to
            #                FreeSWITCH but becomes an XML namespace prefix in the
            #                CDR and made 22 call records unparsable.
            #   ::           makes the switch QUEUE the playback instead of running it
            #                inline in the answer hook, where its seconds raced the
            #                bridge hand-off and wedged carrier legs.
            # See the patch docstring for the FreeSWITCH source that establishes each.
            {"application": "export",
             "data": "_nolocal_execute_on_answer=playback::/etc/freeswitch/sounds/mcm/recording-announcement.wav"},
'''

CUSTOM_ANCHOR = '''                return [{"application": "export", "data": "execute_on_answer=playback %s" % path}]
'''
CUSTOM_REPLACEMENT = '''                # MCM_RECORDING_NOTICE_V2: see the stock notice below for why
                # "export", why "_nolocal_" and why "::". All three are required.
                return [{"application": "export", "data": "_nolocal_execute_on_answer=playback::%s" % path}]
'''

# The inbound branch is the control that made this diagnosis causal. If a patch run
# damages it, the evidence base goes with it, so it is counted before and after.
INBOUND_CONTROL = '{"application": "pre_answer", "data": ""}'


def _md5(path):
    with io.open(path, "rb") as f:
        return hashlib.md5(f.read()).hexdigest()


def main(argv):
    if len(argv) != 3 or argv[1] not in ("--check", "--apply"):
        print(__doc__)
        return 2
    mode, path = argv[1], argv[2]
    with io.open(path, encoding="utf-8") as f:
        text = f.read()

    print("target: %s bytes, md5 %s" % (len(text.encode("utf-8")), _md5(path)[:8]))

    if MARK in text:
        print("already applied")
        return 0

    # Refuse a host that already carries either earlier form: this patcher is for a
    # clean file, and silently layering onto a patched one is how you get two notices.
    for bad, why in (("_nolocal_execute_on_answer", "the fix is already present under another mark"),
                     ("nolocal:execute_on_answer", "the COLON form is present - that host needs the xml-safe correction, not this")):
        if bad in text:
            print("refusing: %s" % why)
            return 2

    for name, anchor in (("stock notice", STOCK_ANCHOR), ("company notice", CUSTOM_ANCHOR)):
        n = text.count(anchor)
        if n != 1:
            print("%s anchor found %d times, expected 1; not touching the file" % (name, n))
            return 2

    inbound = text.count(INBOUND_CONTROL)
    if inbound < 1:
        print("the inbound branch control is missing; wrong target. Not touching it")
        return 2

    if mode == "--check":
        print("check ok: both anchors found once, inbound control present %d times; nothing written" % inbound)
        return 0

    new = text.replace(STOCK_ANCHOR, STOCK_REPLACEMENT).replace(CUSTOM_ANCHOR, CUSTOM_REPLACEMENT)

    if new.count(INBOUND_CONTROL) != inbound:
        print("the inbound control count changed; refusing to write")
        return 2
    if new.count("_nolocal_execute_on_answer") != 2 or "nolocal:execute_on_answer" in new.replace("_nolocal_execute_on_answer", ""):
        print("replacement produced the wrong forms; refusing to write")
        return 2

    bak = "%s.bak-recording-notice-v2-%s" % (path, time.strftime("%Y%m%d-%H%M%S"))
    with io.open(bak, "w", encoding="utf-8") as f:
        f.write(text)
    with io.open(path, "w", encoding="utf-8") as f:
        f.write(new)
    print("applied; backup: %s" % bak)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
