#!/usr/bin/env python3
"""D21 - calls OUT from a registered handset get a ceiling too.

The licence channel limit guards calls coming IN. A handset dialling out was
counted only when the destination was international, against the toll-fraud
ceiling - so one stolen SIP password could open as many domestic carrier legs as
the machine would carry, for as long as nobody noticed.

This counts every outbound call a handset places TO THE CARRIER against its
company, under a realm of its OWN (`company_outbound_channels`), so inbound and
outbound never share a counter and a busy outbound day cannot make the company
sound engaged to callers.

Deliberately NOT counted (both found by the load review, 22 Sep): an ON-NET call,
which never reaches the carrier and whose loopback leg already costs the
destination company an inbound channel; and a TRANSFER, which is a call already
up and already counted - the inbound limiter exempts transfers and this now
matches it.

The allowance is deliberately generous: TWO per licence, plus two. One person
legitimately holds two outbound legs at once (a call on hold and a new one; an
attended transfer), and the point here is to stop a runaway, not to police
ordinary work. Capped at 500 like its sibling. Everything fails open: a limit
that cannot be worked out must never become a limit of zero.

Two files change: channel_limit.py gains the realm and the function;
dialplan_service.py adds its actions in front of the outbound bridge. Campaign
traffic goes through build_campaign_dialplan and is still not counted here - the
dialler has its own ceilings.

Usage: patch_outbound_channel_limit.py [--check] <dir holding COPIES of the two deployed files>

REQUIRES patch_onnet_routing.py, which writes the dialplan anchor this one needs.
The `running/` fixture in this repository is a stale snapshot and does NOT carry
it; the file deployed on the switch does. Always point this at a copy of the
deployed file - never at the fixture.
Every anchor must match exactly once. BOTH files are checked before EITHER is
written, so the pair can never be left half-patched. Writes a .bak beside each
file and py_compiles the results.
"""
import os, py_compile, shutil, sys

LIMIT_ANCHOR = '''def limit_actions(company_uuid, licence_count, busy="!USER_BUSY"):'''
LIMIT_INSERT = '''# Outbound calls from registered handsets are counted under a realm of their
# own, so they can never eat the inbound allowance (or the other way round).
OUTBOUND_REALM = "company_outbound_channels"
OUTBOUND_PER_LICENCE = 2
OUTBOUND_SPARE = 2


def outbound_allowance(licence_count):
    """How many outbound calls this company's handsets may have up at once.

    Two per licence plus two: one person can properly hold two outbound legs
    (a call on hold and a new one, or an attended transfer), and this exists to
    stop a runaway on a stolen password, not to police ordinary work. None
    means "do not limit" - never "allow none".
    """
    count = _as_count(licence_count)
    if count is None:
        return None
    return min(count * OUTBOUND_PER_LICENCE + OUTBOUND_SPARE, MAX_ALLOWANCE)


def outbound_limit_actions(company_uuid, licence_count, busy="!USER_BUSY"):
    """The dialplan action that counts an outbound handset call. [] = fail open."""
    uuid = str(company_uuid or "").strip()
    if not uuid or any(ch.isspace() for ch in uuid):
        return []
    allowance = outbound_allowance(licence_count)
    if allowance is None:
        return []
    return [
        {
            "application": "limit",
            "data": "hash %s %s %d %s" % (OUTBOUND_REALM, uuid, allowance, busy),
        }
    ]


'''
IMPORT_ANCHOR = "from channel_limit import limit_actions\n"
IMPORT_REPLACEMENT = "from channel_limit import limit_actions, outbound_limit_actions\n"

DIALPLAN_ANCHOR = '''    onnet = onnet_leg(dest, caller_id, caller_name, params)

    actions = fraud_guard + [
'''
DIALPLAN_REPLACEMENT = '''    onnet = onnet_leg(dest, caller_id, caller_name, params)

    # Only a leg that actually reaches the carrier is counted against the
    # company, under a realm of its own (channel_limit.OUTBOUND_REALM): two per
    # licence plus two.
    #
    # NOT counted, and each exclusion is deliberate:
    #   * an on-net call - it never touches the carrier, and its loopback B-leg
    #     already costs the DESTINATION company an inbound channel. Charging the
    #     caller as well would spend two ceilings on a call that costs nothing.
    #   * a transfer - the call is already up and already counted. The inbound
    #     limiter in build_inbound_dialplan does the same (`[] if transfer else
    #     limit_actions(...)`); this one now matches it rather than being the odd
    #     one out. `transfer_dialled` needs no separate test: the only call site
    #     that passes it also passes transfer=True, so it is already covered.
    #
    # The international limiter below still counts both, which is pre-existing
    # and deliberate to leave alone here - three limiters, two transfer policies.
    #
    # Fail-open at every step: an empty list whenever the allowance cannot be
    # worked out, and a failure inside the guard can never stop the call.
    outbound_guard = []
    if not onnet and not transfer:
        try:
            outbound_guard = outbound_limit_actions(company_uuid, company_licence_count(company_uuid))
        except Exception as e:
            log("error", "outbound channel limit not applied: %s" % e, src=caller_ext, company=company_uuid)
            outbound_guard = []
        if outbound_guard:
            log("info", "outbound channel limit applied", src=caller_ext, company=company_uuid,
                limit=outbound_guard[0]["data"].split()[3])

    actions = outbound_guard + fraud_guard + [
'''


def plan(path, pairs, mark):
    """Read and check one file. Returns the new text, or raises. Writes nothing."""
    text = open(path, encoding="utf-8").read()
    if mark in text:
        raise SystemExit("%s: already patched" % path)
    for anchor, replacement in pairs:
        n = text.count(anchor)
        if n != 1:
            hint = ""
            if "onnet = onnet_leg" in anchor and n == 0:
                hint = ("\n\nThat anchor is written by patch_onnet_routing.py. This patch REQUIRES it,\n"
                        "and it is not in every copy of dialplan_service.py - the `running/` fixture in\n"
                        "this repository is a stale snapshot and does NOT have it. Point this at a copy\n"
                        "of the file that is actually deployed on the switch.")
            raise SystemExit("%s: anchor found %d times, expected 1:\n%s%s" % (path, n, anchor[:80], hint))
        text = text.replace(anchor, replacement)
    return text


def main(d, apply=True):
    """Both files are checked BEFORE either is written, so the pair can never be
    left half-patched - a dialplan_service.py that imports a function its
    channel_limit.py does not have would stop the switch routing calls."""
    jobs = [
        (os.path.join(d, "channel_limit.py"), [(LIMIT_ANCHOR, LIMIT_INSERT + LIMIT_ANCHOR)], "OUTBOUND_REALM"),
        (os.path.join(d, "dialplan_service.py"),
         [(IMPORT_ANCHOR, IMPORT_REPLACEMENT), (DIALPLAN_ANCHOR, DIALPLAN_REPLACEMENT)],
         "outbound_limit_actions"),
    ]
    planned = [(path, plan(path, pairs, mark)) for path, pairs, mark in jobs]
    if not apply:
        print("check ok: every anchor in both files found once; nothing written")
        return
    for path, text in planned:
        shutil.copy2(path, path + ".bak-outbound-channel-limit")
        open(path, "w", encoding="utf-8").write(text)
        py_compile.compile(path, doraise=True)
        print("patched", path)


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    main(args[0] if args else ".", apply="--check" not in sys.argv)
