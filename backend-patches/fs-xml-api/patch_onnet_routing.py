#!/usr/bin/env python3
"""Stop sending platform-to-platform calls out to the PSTN.

WHAT IT DOES TODAY
  A call from one number on this platform to another number on this platform is
  handed to the outbound carrier. Measured on the switch, 19 Sep 2026 - the same
  call leaves via 46 Labs and comes back in via DIDWW 260 ms later:

    09:29:02.933  internal  1000_web -> +15126681343
    09:29:02.953  New Channel sofia/external-carrier/7770115126681343@38.147.130.91
    09:29:03.213  public    sofia/inbound/...@46.19.209.14 -> 15126681343

  Two consequences. It is paid for twice, outbound and inbound. And it only
  works when the carrier happens to hold a route back to that DIDWW number -
  when it does not, 46 Labs answers, correctly,

    SIP/2.0 503 Service Unavailable
    X-Reason: Routes Exhausted

  read off the wire on 181. That is the larger part of the outbound 503s, and it
  is why "calls are not working on some accounts": whether a call to one of our
  own numbers completes depends on a third party's route table.

THE CHANGE
  Keep the same logical path; remove only the PSTN trip. The carrier leg becomes

    [^^:<vars>]loopback/<number>/public

  which lands in exactly the dialplan the returning carrier leg used to land in.
  Everything the destination number already does is reused UNCHANGED, because it
  is literally the same code path: business hours, channel limit, greetings, its
  EXTENSION/QUEUE/IVR/DEPARTMENT route, voicemail, recording policy.

  mod_loopback is present on 181 (`module_exists mod_loopback` -> true) and is
  not used anywhere else in this service today.

DELIBERATELY NOT CHANGED
  * BILLING. The A-leg keeps X-Billable=Y and X-Billing-Owner-UUID, so the
    caller is rated exactly as before - we simply stop paying a carrier for it.
    Making on-net calls cheaper or free is a commercial decision for the owner,
    not a side effect of a routing fix. Raise it separately.
  * Blocked numbers, high-risk ranges, external- and international-transfer
    policy, the international fraud ceiling and the outbound channel count all
    run BEFORE this point and are untouched, so a call refused today is still
    refused. That is why the branch sits immediately before the carrier leg and
    not earlier.
  * Caller ID. The display-number and site-caller-id rules have already chosen
    `caller_id` by this point; the loopback leg presents that same number, so
    the destination sees what it would have seen over the PSTN.
  * The inbound forwarding path (route type PHONE) still uses the carrier.

WHY THE LOOP RISK IS BOUNDED
  This touches build_user_dialplan only - a person dialling from their own
  phone. A call can therefore go on-net at most once; anything the destination
  forwards onward leaves via the PSTN exactly as today. On top of that the
  loopback leg carries mcm_onnet_hop=1, and a call that already has it dials the
  carrier instead, so two numbers pointing at each other cannot spin inside the
  switch even if the inbound path is changed later.

FAILING SAFE
  onnet_leg() returns None for every unexpected condition - flag off, no DB row,
  lookup error, unparseable number - and None means "carrier, as before".

KILL SWITCH
  MCM_ONNET_ROUTING=0 in /opt/fs-xml-api-1.2.5/.env then restart fs-xml-api.
  No code change needed to get today's behaviour back.

USAGE
  python3 patch_onnet_routing.py <copy of dialplan_service.py> [--apply]
"""
import hashlib
import shutil
import sys
import time

HELPER = '''# ---------------------------------------------------------------------------
# On-net routing: a call to a number hosted here never leaves the platform.
#
# It used to. The leg went to the outbound carrier, came back in through the
# inbound carrier a few hundred milliseconds later, was paid for twice, and
# failed outright whenever the outbound carrier held no route back to that
# number ("503 Service Unavailable / X-Reason: Routes Exhausted").
#
# loopback/<number>/public lands in the same dialplan the returning carrier leg
# landed in, so the destination number's own routing - hours, channel limit,
# greetings, EXTENSION/QUEUE/IVR/DEPARTMENT, voicemail, recording - is reused
# unchanged rather than reimplemented.
#
# Billing is deliberately untouched: the A-leg is still rated exactly as before.
# Kill switch: MCM_ONNET_ROUTING=0 in .env, then restart.
# ---------------------------------------------------------------------------
ONNET_ROUTING = str(os.environ.get("MCM_ONNET_ROUTING", "1")).lower() not in ("0", "false", "no")
ONNET_HOP_VARIABLE = "mcm_onnet_hop"
_onnet_cache = {}
_onnet_time = {}


def _onnet_safe(value):
    """A value safe to put inside a [^^:a=1:b=2] list.

    The list is colon-separated and bracket-delimited, so a caller name like
    "Sales: inbound" or "Smith [EU]" would otherwise split the list and corrupt
    every variable after it.
    """
    return re.sub(r"[\\[\\]:,]", " ", str(value or "")).strip()


def onnet_destination(dest):
    """The DID row for `dest` when that number is hosted on this platform.

    Asked on every outbound call, so the answer is cached for
    CALLING_RULES_CACHE_SECONDS - it only changes when a number is bought,
    released or suspended. A failure caches None, which sends the call to the
    carrier: the safe direction.
    """
    digits = re.sub(r"\\D", "", str(dest or ""))
    if not digits:
        return None
    now = time.time()
    if digits in _onnet_cache and (now - _onnet_time.get(digits, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _onnet_cache[digits]
    row = None
    try:
        row = lookup_did(digits)
    except Exception as e:
        log("warn", "on-net lookup failed, dialling out instead: %s" % e, dst=dest)
    _onnet_cache[digits] = row
    _onnet_time[digits] = now
    return row


def onnet_leg(dest, caller_id, caller_name, params):
    """A loopback leg when `dest` is a number on this platform, else None.

    None always means "dial the carrier exactly as before", so every unexpected
    condition falls back to today's behaviour.
    """
    if not ONNET_ROUTING:
        return None
    if str(params.get("variable_" + ONNET_HOP_VARIABLE) or "").strip():
        # This call IS the inside of an on-net leg. Whatever it dials goes to
        # the carrier, so numbers that point at each other cannot spin here.
        log("info", "already inside an on-net call, dialling out", dst=dest)
        return None
    digits = re.sub(r"\\D", "", str(dest or ""))
    row = onnet_destination(digits)
    if not row:
        return None
    legvars = ":".join([
        "%s=1" % ONNET_HOP_VARIABLE,
        "origination_caller_id_number=%s" % _onnet_safe(caller_id),
        "origination_caller_id_name=%s" % _onnet_safe(caller_name),
    ])
    log("info", "on-net call, staying inside the platform", dst=dest,
        dst_company=row.get("company_uuid"), caller_id=caller_id)
    return "[^^:%s]loopback/%s/public" % (legvars, digits)


'''

OLD_DEF = "def outbound_dialstring(provider, dest, caller_id):"

OLD_ACTIONS = """    actions = fraud_guard + [
        {"application": "export", "data": f"sip_h_X-Domain={domain}"},
"""
NEW_ACTIONS = """    # A number hosted here is reached inside the switch; anything else, and any
    # unexpected condition, goes to the carrier exactly as before.
    onnet = onnet_leg(dest, caller_id, caller_name, params)

    actions = fraud_guard + [
        {"application": "export", "data": f"sip_h_X-Domain={domain}"},
"""

OLD_BRIDGE = '        {"application": "bridge", "data": outbound_dialstring(provider, dest, caller_id)},\n    ]\n    return build_internal_xml(context, f"outbound-{dest}", actions)'
NEW_BRIDGE = '        {"application": "bridge", "data": onnet or outbound_dialstring(provider, dest, caller_id)},\n    ]\n    return build_internal_xml(context, (f"onnet-{dest}" if onnet else f"outbound-{dest}"), actions)'


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    apply = "--apply" in sys.argv[1:]
    if len(args) != 1:
        print(__doc__)
        return 2
    target = args[0]

    with open(target) as fh:
        text = fh.read()
    print("md5 before: %s" % hashlib.md5(text.encode()).hexdigest())

    if "def onnet_leg(" in text:
        print("already applied: onnet_leg is already defined")
        return 0

    for label, anchor in (("the outbound_dialstring def", OLD_DEF),
                          ("the outbound actions list", OLD_ACTIONS),
                          ("the carrier bridge + return", OLD_BRIDGE)):
        if text.count(anchor) != 1:
            print("REFUSING: %s appears %d times, expected exactly 1 - the file "
                  "has changed since this patch was written" % (label, text.count(anchor)))
            return 1

    patched = text
    patched = patched.replace(OLD_DEF, HELPER + OLD_DEF, 1)
    patched = patched.replace(OLD_ACTIONS, NEW_ACTIONS, 1)
    patched = patched.replace(OLD_BRIDGE, NEW_BRIDGE, 1)

    # --- post-conditions ---------------------------------------------------
    checks = [
        ("onnet_leg defined once", patched.count("def onnet_leg(") == 1),
        ("onnet_destination defined once", patched.count("def onnet_destination(") == 1),
        ("the leg is computed once", patched.count("onnet = onnet_leg(dest, caller_id, caller_name, params)") == 1),
        ("the bridge prefers on-net", patched.count('"data": onnet or outbound_dialstring(') == 1),
        ("the carrier dialstring builder is intact",
         patched.count("def outbound_dialstring(provider, dest, caller_id):") == 1),
        ("the carrier path is still reachable",
         patched.count("outbound_dialstring(provider, dest, caller_id)") == text.count("outbound_dialstring(provider, dest, caller_id)")),
        ("loopback target built once", patched.count("loopback/%s/public") == 1),
        ("kill switch present", patched.count('os.environ.get("MCM_ONNET_ROUTING"') == 1),
        ("hop guard present", patched.count('params.get("variable_" + ONNET_HOP_VARIABLE)') == 1),
    ]
    for label, ok in checks:
        if not ok:
            print("REFUSING: post-condition failed - %s" % label)
            return 1

    # nothing that gates an outbound call may have been disturbed
    for guard in ('"blocked-%s" % dest', "international_limit_actions(",
                  'f"sip_h_X-Billable=Y"', 'f"sip_h_X-Billing-Owner-UUID={company_uuid}"',
                  "display_number_caller_id(", "site_caller_id_actions(",
                  '{"application": "sched_hangup", "data": "+14400 ALLOTTED_TIMEOUT"}'):
        if patched.count(guard) != text.count(guard):
            print("REFUSING: %s was disturbed - the guards before the carrier leg "
                  "must be untouched" % guard)
            return 1

    try:
        compile(patched, target, "exec")
    except SyntaxError as e:
        print("REFUSING: the patched file does not parse: %s" % e)
        return 1

    print("patch adds %d bytes; md5 after: %s"
          % (len(patched) - len(text), hashlib.md5(patched.encode()).hexdigest()))

    if not apply:
        print("\ndry run only. re-run with --apply, then: systemctl restart fs-xml-api")
        return 0

    backup = "%s.bak-onnet-%s" % (target, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(target, backup)
    with open(target, "w") as fh:
        fh.write(patched)
    print("backed up to %s" % backup)
    print("installed. NOW: systemctl restart fs-xml-api")
    return 0


if __name__ == "__main__":
    sys.exit(main())
