#!/usr/bin/env python3
"""Emergency first, then service state, in the router that actually runs.

WHAT IT DOES TODAY
  /opt/fs-xml-api-1.2.5/dialplan_service.py is the program FreeSWITCH asks for
  the dialplan on every call. Measured on 181 (reliablesite) 21 Sep 2026:

    * It never contacts the rates service. Searched for \\brates\\b, /rates,
      9004, DIALSTATUS: zero matches. Control, same file: "def " 163 times.
      So an ordinary outbound call has no plan, no rate, no balance check.
    * Line 4123: is_extension = re.match(r'^\\d{3,5}$', dest_clean)
      Line 4400: an extension matching nobody is refused outright, with
      call_blocked=unknown-extension and hangup NO_ROUTE_DESTINATION.
      911, 112, 999, 000, 111, 110, 119, 100, 101, 102, 108 and 933 are all
      three digits. EVERY ONE OF THEM IS REFUSED AS A WRONG NUMBER.

THE CHANGE, three anchored edits and one import

  1. Import the sibling module, beside the existing channel_limit / toll_fraud
     imports. Same convention, same directory.

  2. Immediately after is_extension is computed, and therefore before every
     use of it and before international_refusal, the destination is matched
     against the emergency list. An emergency number is never an extension,
     never a country decision and never a money decision.

  3. Immediately before the carrier leg is chosen, ordinary outbound calls are
     put to the rates service, and the company's service status is read from
     the database as well.

WHAT AN EMERGENCY CALL DOES, HONESTLY
  There is no emergency-capable carrier on this platform. The three CALL
  providers are wholesale trunks with technical prefixes, and no number carries
  a registered address. So:

    EMERGENCY_GATEWAY set   -> bridge to it, caller's own number intact,
                               not rated, not counted.
    EMERGENCY_GATEWAY unset -> refuse with DIALSTATUS=EMERGENCY_UNROUTABLE,
                               a CRIT log line and an alert hook.

  The second is not a working emergency service and is not described as one.
  It is better than today only in that the failure is loud instead of silent.

THE EXTENSION COLLISION, MEASURED
  Asked on 181, 21 Sep 2026: do any tenants use an extension equal to an
  emergency number? users holds 4,189 rows and EVERY ONE has a four-digit
  extension. Zero collisions. Control: the same query groups by length and
  returns 4 -> 4189, and sample extensions are 1000. Across all 83 tenant
  databases, ivrs and ring_groups hold no such extension either; control for
  that scan, 39 ivrs rows were found.
  The rule is nevertheless emergency-wins, and the handover says three-digit
  extensions must not be issued.

FEATURE FLAG
  ADMISSION_MODE=off|shadow|enforce in /opt/fs-xml-api-1.2.5/.env.
  Default shadow: it logs what it WOULD refuse and changes nothing.
  off makes the output byte-identical to the unpatched file; a golden test
  proves it. The emergency branch is NOT behind this flag - emergency-first is
  a correctness fix, not a policy to trial.

FAILING SAFE
  Rates service unreachable -> the call proceeds exactly as today, logged.
  Taking every call down because one API blipped is worse than the state we
  are in. A SUSPENDED or CANCELLED company is still refused, because the
  status is read from the companies row as well, and an absent column reads
  as ACTIVE.

USAGE
  python3 patch_admission.py <copy of dialplan_service.py>            # check only
  python3 patch_admission.py <copy of dialplan_service.py> --apply
"""

import hashlib
import sys

MARKER = "MCM_ADMISSION_V1"

# The versions of dialplan_service.py this patch has actually been run against
# and had its tests pass on. Anything else is REFUSED, not skipped.
#
# The live file is hand-patched roughly daily - three times between 20 and 21
# September alone - so "the anchors happen to still match" is not evidence that
# the surrounding code still means what this patch assumes. An unknown version
# is a stop, and re-proving it is a two-minute job: fetch it read-only, commit
# it, run the suite, add the hash here.
PROVEN_SHA256 = {
    # 20 Sep 2026 06:08:29 UTC, 301,621 bytes. The first commit in this repo.
    "8e58449a379bf616d65a528c6a7704be16c938949b975890befed6d1e5790068":
        "2026-09-20 06:08 (kept at running/versions/)",
    # 21 Sep 2026 14:02:59 UTC, 310,231 bytes. Adds transfer_dialled to
    # build_user_dialplan, which is what broke the first version of this patch.
    "b3ecd55ffacfed8aaf330c192ff3526235983ceda82f36727c219e32022a9f76":
        "2026-09-21 14:02 (running/dialplan_service.py)",
}

# --- anchors, each must appear exactly once --------------------------------

OLD_IMPORT = "from toll_fraud import high_risk_refusal, international_limit_actions\n"

NEW_IMPORT = (
    OLD_IMPORT +
    "import admission  # " + MARKER + ": emergency first, then service state\n"
)

OLD_IS_EXTENSION = (
    "    dest_clean = strip_suffix(dest)\n"
    "    is_extension = re.match(r'^\\d{3,5}$', dest_clean)\n"
)

NEW_IS_EXTENSION = OLD_IS_EXTENSION + '''
    # ''' + MARKER + ''': emergency first, before anything else looks at this number.
    # Every emergency number is three digits, so without this the test above
    # calls it an extension and the call is refused as a wrong number.
    emergency_row = admission_emergency_match(dest_clean)
    if emergency_row:
        is_extension = None  # an emergency number is never an extension
        return admission_emergency_dialplan(
            context, dest_clean, emergency_row, caller_id, caller_name,
            caller_ext, domain, company_uuid)
'''

OLD_ONNET = (
    "    # A number hosted here is reached inside the switch; anything else, and any\n"
    "    # unexpected condition, goes to the carrier exactly as before.\n"
    "    onnet = onnet_leg(dest, caller_id, caller_name, params)\n"
)

NEW_ONNET = '''    # ''' + MARKER + ''': may this company place this call?
    # Asked here because every refusal that already exists - blocked numbers,
    # high-risk ranges, the country list, the transfer policy - runs above, so
    # a call refused today is still refused for the same reason it was.
    admission_refusal = admission_check(
        dest, company_uuid, caller_ext, caller_id, domain, params,
        user.get("plan_uuid") or "")
    if admission_refusal:
        return build_internal_xml(
            context, "refused-%s" % dest,
            admission.refusal_actions(admission_refusal))

''' + OLD_ONNET

# --- the helpers the edits call into ---------------------------------------

HELPERS = '''
# --- ''' + MARKER + ''' ------------------------------------------------------
# Emergency handling and service-state admission. The list, the normalisation
# and the decision live in admission.py, beside channel_limit.py and
# toll_fraud.py; these three functions are the whole of the join between that
# module and this file.


def admission_emergency_reader():
    """The emergency list from the database, or an exception.

    An exception is fine and expected before the migration runs: admission.py
    falls back to its built-in list, which is the one check on this whole path
    that fails OPEN.
    """
    conn = get_db()
    with conn.cursor() as cur:
        cur.execute("SELECT country_iso2, number, label FROM emergency_numbers "
                    "WHERE status = 'A'")
        rows = cur.fetchall() or []
    return [(r["country_iso2"], r["number"], r.get("label") or "") for r in rows]


def admission_emergency_match(dest):
    """The emergency row this destination is, or None."""
    try:
        index = admission.load_emergency_numbers(admission_emergency_reader, logger=log)
    except Exception as exc:
        # Cannot happen - load_emergency_numbers swallows reader failures - but
        # an emergency call must not depend on that being true.
        log("error", "emergency list load failed, using the built-in list", reason=str(exc))
        index = admission.load_emergency_numbers(None, logger=log)
    return admission.match_emergency(dest, index)


def admission_emergency_dialplan(context, dest, row, caller_id, caller_name,
                                 caller_ext, domain, company_uuid):
    """The dialplan for an emergency call.

    Not rated, not counted, never refused. When there is no gateway to send it
    to, it fails loudly rather than as a wrong number.
    """
    iso, number, label = row
    gateway = admission.emergency_gateway()
    if gateway:
        log("warn", "emergency call", dst=number, label=label, country=iso,
            src=caller_ext, company=company_uuid, domain=domain, gateway=gateway,
            event="emergency.routed")
        actions = admission.emergency_bridge_actions(
            gateway, number, caller_id, caller_name, domain, company_uuid, label)
        return build_internal_xml(context, "emergency-%s" % number, actions)

    # No gateway. Say so at CRIT, raise the alert hook, and refuse in a way
    # that cannot be mistaken for a wrong number.
    log("error", "EMERGENCY CALL COULD NOT BE PLACED: no emergency gateway is "
                 "configured on this platform",
        dst=number, label=label, country=iso, src=caller_ext,
        company=company_uuid, domain=domain, event="emergency.unroutable")
    admission_alert("emergency.unroutable",
                    "An emergency call could not be placed",
                    dst=number, company=company_uuid, extension=caller_ext)
    actions = admission.emergency_unroutable_actions(number, company_uuid, caller_ext)
    return build_internal_xml(context, "emergency-unroutable-%s" % number, actions)


def admission_alert(event, message, **fields):
    """The alert hook. A log line at error level today, because this platform
    has no alerting path the switch can reach. Named so there is one place to
    wire one in, rather than a search for print statements later."""
    log("error", message, event=event, alert=True, **fields)


def admission_status_query(sql, args):
    conn = get_db()
    with conn.cursor() as cur:
        cur.execute(sql, args)
        return cur.fetchone()


def admission_check(dest, company_uuid, caller_ext, caller_id, domain, params,
                    plan_uuid):
    """A reason to refuse this outbound call, or None.

    Returns None in shadow and off mode whatever it decided, so the owner's
    developer can read a week of logs before anything is refused.
    """
    mode = admission.admission_mode()
    if mode == admission.MODE_OFF:
        return None

    status = admission.service_status(admission_status_query, company_uuid, logger=log)

    rates_url = ADMISSION_RATES_URL
    reply, reachable = (None, False)
    if rates_url:
        reply, reachable = admission.ask_rates(
            rates_url, dest, company_uuid, plan_uuid=plan_uuid, domain=domain,
            caller_id=caller_id,
            call_uuid=params.get("Channel-Call-UUID", "") or params.get("variable_uuid", ""),
            sip_call_id=params.get("variable_sip_call_id", ""))
    if not reachable:
        # Fail open for ordinary calls, and count it, so a rates service that
        # is quietly down shows up as a number rather than as silence.
        log("warn", "rates service unreachable, call proceeds as today",
            dst=dest, company=company_uuid, event="admission.rates_unreachable")

    allowed, reason, klass = admission.decide(
        emergency=False, internal=False,
        status=status,
        plan_covered=admission.plan_covered_from_reply(reply),
        rates_refusal=admission.refusal_from_reply(reply),
        rates_reachable=reachable)

    if allowed:
        return None

    log("warn", "outbound call refused",
        event="admission.refused" if mode == admission.MODE_ENFORCE else "admission.would_refuse",
        mode=mode, src=caller_ext, dst=dest, domain=domain,
        company=company_uuid, reason=reason, destination_class=klass,
        service_status=status)

    if mode == admission.MODE_ENFORCE:
        return reason
    return None


ADMISSION_RATES_URL = os.environ.get(
    "ADMISSION_RATES_URL", "http://127.0.0.1:9004/v1/rates")
# --- end ''' + MARKER + ''' --------------------------------------------------


'''

# The helpers are inserted immediately before build_user_dialplan, which is
# where they are used, and after everything they use is defined.
#
# Anchored on the part of the signature that is the function's identity, not on
# its parameter list. The 21 September hand-patch added `transfer_dialled=False`
# and the old full-signature anchor stopped matching. Arguments get added to
# this function; its name and first three parameters have not moved.
HELPER_ANCHOR = "def build_user_dialplan(params, user, domain"


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    apply_it = "--apply" in sys.argv[1:]
    if len(args) != 1:
        print(__doc__)
        return 2
    target = args[0]

    with open(target) as fh:
        text = fh.read()
    before_sha = hashlib.sha256(text.encode()).hexdigest()
    print("sha256 before: %s" % before_sha)

    if MARKER in text:
        print("already applied: %s is present" % MARKER)
        return 0

    # The version gate. REFUSE on an unknown version - do not carry on because
    # the anchors happen to match.
    if before_sha not in PROVEN_SHA256:
        print("REFUSING: this is not a version of dialplan_service.py that this")
        print("patch has been proven against.")
        print("  got:      %s" % before_sha)
        for sha, when in sorted(PROVEN_SHA256.items(), key=lambda kv: kv[1]):
            print("  proven:   %s  %s" % (sha, when))
        print()
        print("The live router is hand-patched roughly daily, so a new version is")
        print("expected, not alarming. To re-prove it:")
        print("  1. scp the live file into running/dialplan_service.py (read-only copy)")
        print("  2. move the previous one into running/versions/")
        print("  3. run the test suite - the golden test compares patched against")
        print("     unpatched for this exact file")
        print("  4. add the new hash to PROVEN_SHA256 with its date")
        print()
        print("--i-have-re-proven-this-version overrides the gate. Use it only")
        print("after step 3 has actually passed.")
        if "--i-have-re-proven-this-version" not in sys.argv[1:]:
            return 1
        print("OVERRIDDEN. The anchors are still checked below.")

    checks = (
        ("the toll_fraud import", OLD_IMPORT),
        ("the is_extension test", OLD_IS_EXTENSION),
        ("the on-net leg", OLD_ONNET),
        ("build_user_dialplan", HELPER_ANCHOR),
    )
    for label, anchor in checks:
        found = text.count(anchor)
        if found != 1:
            print("REFUSING: %s appears %d times, expected exactly 1 - the file "
                  "has changed since this patch was written" % (label, found))
            return 1

    patched = text
    patched = patched.replace(OLD_IMPORT, NEW_IMPORT, 1)
    patched = patched.replace(HELPER_ANCHOR, HELPERS + HELPER_ANCHOR, 1)
    patched = patched.replace(OLD_IS_EXTENSION, NEW_IS_EXTENSION, 1)
    patched = patched.replace(OLD_ONNET, NEW_ONNET, 1)

    post = [
        ("the marker is present", MARKER in patched),
        ("admission is imported once", patched.count("import admission  # ") == 1),
        ("the emergency match runs once",
         patched.count("emergency_row = admission_emergency_match(dest_clean)") == 1),
        ("the emergency match is before the extension refusal",
         patched.index("emergency_row = admission_emergency_match")
         < patched.index('"data": "call_blocked=unknown-extension"')),
        ("the emergency match is before international_refusal",
         patched.index("emergency_row = admission_emergency_match")
         < patched.index("refusal = international_refusal(dest, caller_id, rules)")),
        ("the admission gate runs once",
         patched.count("admission_refusal = admission_check(") == 1),
        ("the admission gate is before the carrier leg",
         patched.index("admission_refusal = admission_check(")
         < patched.index("onnet = onnet_leg(dest, caller_id, caller_name, params)")),
        ("the carrier path is untouched",
         patched.count("outbound_dialstring(provider, dest, caller_id)")
         == text.count("outbound_dialstring(provider, dest, caller_id)")),
        ("the existing country refusal is untouched",
         patched.count("refusal = international_refusal(dest, caller_id, rules)")
         == text.count("refusal = international_refusal(dest, caller_id, rules)")),
        ("the high-risk refusal is untouched",
         patched.count("high_risk_refusal(dest, rules.get(") == text.count("high_risk_refusal(dest, rules.get(")),
        ("it still parses", _parses(patched)),
    ]
    bad = [name for name, ok in post if not ok]
    if bad:
        for name in bad:
            print("POST-CONDITION FAILED: %s" % name)
        return 1
    for name, _ in post:
        print("ok: %s" % name)

    print("sha256 after:  %s" % hashlib.sha256(patched.encode()).hexdigest())
    if not apply_it:
        print("\ncheck only. Nothing was written. Re-run with --apply.")
        return 0

    with open(target, "w") as fh:
        fh.write(patched)
    print("written: %s" % target)
    return 0


def _parses(text):
    try:
        compile(text, "dialplan_service.py", "exec")
        return True
    except SyntaxError as exc:
        print("syntax error at line %s: %s" % (exc.lineno, exc.msg))
        return False


if __name__ == "__main__":
    sys.exit(main())
