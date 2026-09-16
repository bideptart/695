#!/usr/bin/env python3
"""Enforce the company's "menu key to an outside number" switch ON THE SWITCH.

Target: /opt/fs-xml-api-1.2.5/dialplan_service.py (the live FreeSWITCH router)

What already works (proven by lookup, 13 Sep 2026)
--------------------------------------------------
A phone-menu key whose action is "Forward to External Number" is rendered by
the configuration service as `transfer '<number> XML number'`; the router's
build_transfer_dialplan turns that into the same carrier bridge a number
forwarded to a phone gets. So a menu key CAN already reach an outside number.

What was missing
----------------
Company > Calling permissions has two switches, "Let a menu key forward to an
outside number" and "Only to numbers in your own country", stored at
company_calling_permissions.ivr_external_forwarding {allowed, domestic_only}.
Until now they only hid an option in the browser: the save endpoint accepts any
number and the router bridged it regardless. A menu key that dials out is a
toll-fraud route (anyone can ring the main number and press the digit), so the
gate has to sit where the outbound leg is built. This patch adds, on the
menu-key path only (build_transfer_dialplan, route type PHONE):

  1. allowed == False        -> refused  (unset -> allowed, so untouched tenants
                                          behave exactly as today)
  2. domestic_only == True   -> refused when the number is placeable in a
                                country that is not the company's own (judged
                                against the company's caller DID, the same
                                way international_refusal judges "abroad")
  3. the same refusals an unattended after-ring outside number gets: high-risk
     ranges, then the company's international ceiling
  4. any error judging the rules refuses (fail-closed, as after-ring does)

A refused caller hears the stock "I'm sorry" prompt and the call ends with
CALL_REJECTED and call_blocked=<reason> for the call record. Inbound numbers
forwarded straight to a phone by an admin are NOT touched here.

Apply / check
-------------
    python3 patch_menu_key_outside_number_guard.py --check [PATH]
    python3 patch_menu_key_outside_number_guard.py [PATH]
Idempotent, asserts each anchor exactly once, backs up, py_compiles.
"""
import io
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"

FUNC_ANCHOR = "def build_transfer_dialplan(params, context, dest, domain):\n"
NEW_FUNC = '''def menu_key_outside_refusal(db_name, company_uuid, number):
    """Why a menu key may not send this caller to an outside number, or None.

    (code, reason) when refused. Order: the company's own switch (a stored
    False refuses; unset allows, so a tenant that never opened the screen
    behaves as today), then "own country only", then the same refusals an
    unattended after-ring outside number gets (high-risk ranges, the company's
    international ceiling). Anything that stops the rules being judged refuses:
    this is an unattended carrier call the company pays for.
    """
    try:
        perms = _as_object(_as_object(company_section(db_name, "company_calling_permissions")).get("ivr_external_forwarding"))
        if "allowed" in perms and not perms.get("allowed"):
            return ("menu-external-not-allowed", "this company does not let a menu key reach an outside number")
        digits = re.sub(r"\\D", "", str(number or ""))
        if perms.get("domestic_only") is True and len(digits) > INTERNAL_MAX_DIGITS:
            candidates = countries_of_number(number)
            home = countries_of_number(get_caller_did(company_uuid) or "")
            if candidates and home and not (candidates & home):
                return ("menu-external-abroad", "this company's menus may only reach numbers in its own country")
        rules = get_calling_rules(db_name, company_uuid, None)
        reason = high_risk_refusal(number, rules.get("allowed_global_ranges"))
        if reason:
            return ("high-risk-range", reason)
        reason = international_refusal(number, get_caller_did(company_uuid) or "", rules)
        if reason:
            return ("international", reason)
    except Exception as e:
        return ("menu-external-unjudged", "calling rules could not be judged: %s" % e)
    return None


'''

GUARD_ANCHOR = '''    # The number the caller dialled, kept on the channel by the menu branch.
    original_did = str(params.get("variable_sip_h_X-DID") or "").strip() or value
'''
GUARD_NEW = '''    if route_type == "PHONE":
        # A menu key that dials out is a toll-fraud route unless the company
        # has allowed it; the browser only hides the option, the switch decides.
        refused = menu_key_outside_refusal(db_name, company_uuid, value)
        if refused:
            code, reason = refused
            log("warn", "menu key to an outside number refused", context=context, dst=value,
                company=company_uuid, reason=reason)
            actions = [
                {"application": "set", "data": "call_blocked=%s" % code},
                {"application": "answer", "data": ""},
                {"application": "playback", "data": CALLIE_IVR + "ivr-im_sorry.wav"},
                {"application": "playback", "data": CALLIE_IVR + "ivr-call_cannot_be_completed_as_dialed.wav"},
                {"application": "hangup", "data": "CALL_REJECTED"},
            ]
            return build_internal_xml(context, "blocked-menu-%s" % value, actions)

''' + GUARD_ANCHOR

APPLIED_MARKER = "def menu_key_outside_refusal("
NEEDED = ("def countries_of_number(", "INTERNAL_MAX_DIGITS", "def get_calling_rules(", "def get_caller_did(",
          "def company_section(", "def _as_object(", "CALLIE_IVR", "def international_refusal(", "high_risk_refusal")


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    target = args[0] if args else DEFAULT_TARGET
    if not os.path.isfile(target):
        raise SystemExit("ABORT: not found: %s" % target)
    with io.open(target, "r", encoding="utf-8") as fh:
        src = fh.read()
    if APPLIED_MARKER in src:
        print("already applied, no-op")
        return
    for name, anchor in (("build_transfer_dialplan def", FUNC_ANCHOR), ("original_did line", GUARD_ANCHOR)):
        if src.count(anchor) != 1:
            raise SystemExit("ABORT: expected one %s anchor, found %d" % (name, src.count(anchor)))
    for ident in NEEDED:
        if ident not in src:
            raise SystemExit("ABORT: router lacks %s" % ident)
    if src.index(FUNC_ANCHOR) > src.index(GUARD_ANCHOR):
        raise SystemExit("ABORT: anchors out of order")
    out = src.replace(FUNC_ANCHOR, NEW_FUNC + FUNC_ANCHOR, 1).replace(GUARD_ANCHOR, GUARD_NEW, 1)
    if out.count(APPLIED_MARKER) != 1 or out.count("menu_key_outside_refusal(db_name, company_uuid, value)") != 1:
        raise SystemExit("ABORT: result did not contain the expected markers")
    if check_only:
        print("check ok: both anchors matched once, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-menukeyguard-%s" % (target, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\n%s" % exc)
    print("applied. backup: %s" % backup)
    print("restart fs-xml-api in a 0-call window; verify with a Caller-Context=number lookup.")


if __name__ == "__main__":
    main()
