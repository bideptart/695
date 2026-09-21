#!/usr/bin/env python3
"""D21 - calls OUT from a registered handset get a ceiling too.

The licence channel limit guards calls coming IN. A handset dialling out was
counted only when the destination was international, against the toll-fraud
ceiling - so one stolen SIP password could open as many domestic carrier legs as
the machine would carry, for as long as nobody noticed.

This counts every outbound call a handset places against its company, under a
realm of its OWN (`company_outbound_channels`), so inbound and outbound never
share a counter and a busy outbound day cannot make the company sound engaged
to callers.

The allowance is deliberately generous: TWO per licence, plus two. One person
legitimately holds two outbound legs at once (a call on hold and a new one; an
attended transfer), and the point here is to stop a runaway, not to police
ordinary work. Capped at 500 like its sibling. Everything fails open: a limit
that cannot be worked out must never become a limit of zero.

Two files change: channel_limit.py gains the realm and the function;
dialplan_service.py adds its actions in front of the outbound bridge. Campaign
traffic goes through build_campaign_dialplan and is still not counted here - the
dialler has its own ceilings.

Usage: patch_outbound_channel_limit.py <dir holding both files>
Every anchor must match exactly once; refuses an already-patched file; writes a
.bak beside each file; py_compiles the results.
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

DIALPLAN_ANCHOR = '''    # A number hosted here is reached inside the switch; anything else, and any
    # unexpected condition, goes to the carrier exactly as before.
    onnet = onnet_leg(dest, caller_id, caller_name, params)
'''
DIALPLAN_INSERT = '''    # Every outbound call from a handset is counted against its company, under
    # a realm of its own (channel_limit.OUTBOUND_REALM): two per licence plus
    # two. Fail-open - an empty list whenever the allowance cannot be worked
    # out. A transfer to an outside number is a new leg and IS counted; the
    # allowance is sized for that (two legs per person) rather than exempting it.
    try:
        outbound_guard = outbound_limit_actions(company_uuid, company_licence_count(company_uuid))
    except Exception as e:
        log("error", "outbound channel limit not applied: %s" % e, src=caller_ext, company=company_uuid)
        outbound_guard = []
    if outbound_guard:
        log("info", "outbound channel limit applied", src=caller_ext, company=company_uuid,
            limit=outbound_guard[0]["data"].split()[3])
    fraud_guard = outbound_guard + fraud_guard

'''


def edit(path, pairs, mark):
    text = open(path, encoding="utf-8").read()
    if mark in text:
        raise SystemExit("%s: already patched" % path)
    for anchor, replacement in pairs:
        if text.count(anchor) != 1:
            raise SystemExit("%s: anchor found %d times, expected 1:\\n%s" % (path, text.count(anchor), anchor[:80]))
        text = text.replace(anchor, replacement)
    shutil.copy2(path, path + ".bak-outbound-channel-limit")
    open(path, "w", encoding="utf-8").write(text)
    py_compile.compile(path, doraise=True)
    print("patched", path)


def main(d):
    edit(os.path.join(d, "channel_limit.py"), [(LIMIT_ANCHOR, LIMIT_INSERT + LIMIT_ANCHOR)], "OUTBOUND_REALM")
    edit(os.path.join(d, "dialplan_service.py"),
         [(IMPORT_ANCHOR, IMPORT_REPLACEMENT), (DIALPLAN_ANCHOR, DIALPLAN_INSERT + DIALPLAN_ANCHOR)],
         "outbound_limit_actions")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
