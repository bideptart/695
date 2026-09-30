#!/usr/bin/env python3
"""
Busy and Do not disturb never reached the call path.

Setting your presence from the header menu writes `status` onto the person's
`call_forwarding` record - the same record the dialplan already reads for
forward-all, DND and personal hours. Confirmed in the live `users` table:

    ext 1000  call_forwarding keys: [forward_calls, incoming_calls,
                                     outgoing_calls, status]   status='online'

The dialplan read `call_forwarding.dnd` (a separate stored toggle) and never
looked at `status`, so presence changed an icon and nothing else. The product
was honest about it - the menu currently says "It does not stop your phone
ringing yet" - and this is what makes that sentence obsolete.

Two rules, as asked for:

  * **Do not disturb** - every call goes to the person's voicemail, inside and
    outside.
  * **Busy** - calls from colleagues go to voicemail; calls from outside still
    ring. "Busy" means busy with work, not unreachable by a customer.

The internal half needed more than a new condition. An extension-to-extension
call never consulted the person's rules at all: `person_call_plan` was called
on the inbound (DID) path and on transfers, and nowhere else. So a colleague
dialling 7242 direct bypassed forward-all, DND, personal hours - everything.
That call now asks the same question the outside world already asked, which is
also why forward-all begins working between colleagues.

Presence is checked before forward-all on purpose. Do not disturb is the thing
somebody just clicked, and forwarding to their mobile is still their phone
ringing. Anything unreadable leaves the call exactly as it behaves today.
"""

import hashlib
import shutil
import sys
import time

TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
EXPECTED_MD5 = "d0f6bc35c3117a44a0d05c1abfb5d4ef"

# ── 1. presence constants, beside the other person helpers ──────────────
OLD_VM = '''def _own_voicemail(own_ext):
    return {"type": "VOICEMAIL", "value": own_ext, "label": "", "name": ""}
'''

NEW_VM = '''def _own_voicemail(own_ext):
    return {"type": "VOICEMAIL", "value": own_ext, "label": "", "name": ""}


# The presence menu in the header writes one of these onto the person's
# call_forwarding record as `status`. "online" (and anything unrecognised)
# means the phone rings as normal.
PRESENCE_DND = "dnd"
PRESENCE_BUSY = "busy"


def person_presence(forwarding):
    """What the person has set themselves to. '' when they have set nothing."""
    return str((forwarding or {}).get("status") or "").strip().lower()
'''

# ── 2. person_call_plan: know whether the caller is a colleague ─────────
OLD_SIG = '''def person_call_plan(record, own_ext, company_seconds):
    """What this person's own rules say about a direct call to them.
'''

NEW_SIG = '''def person_call_plan(record, own_ext, company_seconds, internal=False):
    """What this person's own rules say about a direct call to them.

    `internal` is True when the caller is a colleague on this switch, which is
    the only thing that separates Busy from Do not disturb: Busy stops
    colleagues and lets customers through.
'''

OLD_RULE1 = '''    # 1. Forward all calls - "checked first" on the screen.
    route = person_route(forwarding.get("forward_calls"), own_ext)
'''

NEW_RULE1 = '''    # 0. Presence, set from the header menu and stored on this same record.
    #
    # Checked before forward-all deliberately. Do not disturb is the thing
    # somebody has just clicked, and "forward my calls to my mobile" is still
    # their phone ringing - which is the one thing Do not disturb exists to
    # stop. Busy is narrower by design: it holds back colleagues and lets a
    # customer through, because being busy with work is not the same as being
    # unreachable by the people you are working for.
    presence = person_presence(forwarding)
    if presence == PRESENCE_DND:
        plan["reroute"], plan["rule"] = _own_voicemail(own_ext), "do not disturb"
        return plan
    if presence == PRESENCE_BUSY and internal:
        plan["reroute"], plan["rule"] = _own_voicemail(own_ext), "busy (colleagues only)"
        return plan

    # 1. Forward all calls - "checked first" on the screen.
    route = person_route(forwarding.get("forward_calls"), own_ext)
'''

# ── 3. the internal branch actually asks ────────────────────────────────
OLD_INTERNAL = '''            ring_seconds = company_ring_seconds(domain_to_dbname(domain), company_uuid)
            actions = [
                {"application": "set", "data": f"sip_h_X-Domain={domain}"},
                {"application": "set", "data": f"company_uuid={company_uuid}"},
                {"application": "set", "data": f"user_uuid={user_uuid}"},
                {"application": "set", "data": f"call_dialed=Y"},
                {"application": "set", "data": f"local_call_flag=Y"},
'''

NEW_INTERNAL = '''            ring_seconds = company_ring_seconds(domain_to_dbname(domain), company_uuid)

            # A colleague dialling this person direct never consulted their
            # rules: person_call_plan ran on the inbound (DID) path and on
            # transfers, and nowhere else. So Do not disturb, Busy, forward-all
            # and personal hours all applied to the outside world and not to the
            # people sitting next to you. It asks now, flagged as an internal
            # caller, which is what lets Busy hold colleagues back while
            # customers still ring.
            #
            # Wrapped: a rule that cannot be read leaves the call exactly as it
            # behaves today, which is to ring the person.
            try:
                internal_plan = person_call_plan(
                    person_record(company_uuid, dest_clean), dest_clean, ring_seconds,
                    internal=True)
                internal_route = internal_plan.get("reroute")
            except Exception as e:
                log("error", "person rules could not be judged for an internal call, "
                             "ringing as today: %s" % e, dst=dest_clean)
                internal_route = None

            if internal_route:
                log("info", "person rule applied to an internal call",
                    rule=internal_plan.get("rule"), src=caller_ext, dst=dest_clean,
                    to_type=internal_route.get("type"), to_value=internal_route.get("value"))
                reroute_actions = person_after_ring_actions(
                    internal_route, dest_clean, domain, company_uuid)
                if reroute_actions:
                    return build_internal_xml(context, f"user-{dest_clean}", [
                        {"application": "set", "data": f"sip_h_X-Domain={domain}"},
                        {"application": "set", "data": f"company_uuid={company_uuid}"},
                        {"application": "set", "data": f"user_uuid={user_uuid}"},
                        {"application": "set", "data": f"call_dialed=Y"},
                        {"application": "set", "data": f"local_call_flag=Y"},
                        {"application": "set", "data": f"effective_caller_id_name={caller_name}"},
                        {"application": "set", "data": f"effective_caller_id_number={caller_ext}"},
                    ] + reroute_actions)
                # Nothing usable to route to: ring them as before rather than
                # dropping a colleague's call on a rule we cannot carry out.
                log("warn", "person rule for an internal call had no usable destination, "
                            "ringing as today", dst=dest_clean, rule=internal_plan.get("rule"))

            actions = [
                {"application": "set", "data": f"sip_h_X-Domain={domain}"},
                {"application": "set", "data": f"company_uuid={company_uuid}"},
                {"application": "set", "data": f"user_uuid={user_uuid}"},
                {"application": "set", "data": f"call_dialed=Y"},
                {"application": "set", "data": f"local_call_flag=Y"},
'''

REPLACEMENTS = [
    ("presence helpers", OLD_VM, NEW_VM),
    ("plan signature", OLD_SIG, NEW_SIG),
    ("presence rule", OLD_RULE1, NEW_RULE1),
    ("internal branch", OLD_INTERNAL, NEW_INTERNAL),
]


def main():
    apply = "--apply" in sys.argv
    with open(TARGET) as fh:
        text = fh.read()

    actual = hashlib.md5(text.encode()).hexdigest()
    if actual != EXPECTED_MD5:
        print("REFUSING: %s is not the file this patch was written against." % TARGET)
        print("  expected %s\n  found    %s" % (EXPECTED_MD5, actual))
        return 1

    patched = text
    for name, old, new in REPLACEMENTS:
        if patched.count(old) != 1:
            print("REFUSING: the %s block was found %d times, expected 1"
                  % (name, patched.count(old)))
            return 1
        patched = patched.replace(old, new)

    # The two rules, restated as assertions.
    if 'presence == PRESENCE_DND' not in patched:
        print("REFUSING: DND is not checked")
        return 1
    if 'presence == PRESENCE_BUSY and internal' not in patched:
        print("REFUSING: Busy must apply to internal calls only")
        return 1
    # Busy must NEVER divert an outside caller. If this ever matches, the
    # `and internal` guard has been dropped and customers are being sent to
    # voicemail because somebody is on another call.
    if 'presence == PRESENCE_BUSY:' in patched:
        print("REFUSING: Busy is being applied without the internal guard")
        return 1
    # The closing paren keeps this counting the call itself, not prose.
    if patched.count('internal=True)') != 1:
        print("REFUSING: expected exactly one internal caller of person_call_plan")
        return 1
    # The inbound path must keep its default (external) behaviour.
    if 'plan = person_call_plan(person_record(company_uuid, own_ext), own_ext,' not in patched:
        print("REFUSING: the inbound path's call was altered")
        return 1

    try:
        compile(patched, TARGET, "exec")
        print("python syntax check: OK")
    except SyntaxError as e:
        print("SYNTAX CHECK FAILED: %s" % e)
        return 1

    out = "/root/mcm-patches-20260905/dialplan_service.presence.py"
    with open(out, "w") as fh:
        fh.write(patched)
    print("wrote %s (md5 %s)" % (out, hashlib.md5(patched.encode()).hexdigest()))

    if not apply:
        print("\ndry run only. re-run with --apply to install (then restart fs-xml-api).")
        return 0

    backup = "%s.bak-presence-%s" % (TARGET, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(TARGET, backup)
    shutil.copy2(out, TARGET)
    print("backed up to %s" % backup)
    print("installed %s" % TARGET)
    return 0


if __name__ == "__main__":
    sys.exit(main())
