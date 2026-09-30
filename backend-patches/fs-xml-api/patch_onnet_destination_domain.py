#!/usr/bin/env python3
"""The second exported-header leak: an on-net call was routed in the CALLER's tenant.

SEEN LIVE 19 Sep 2026 12:35 UTC, with the X-Outbound leak already fixed:

    "on-net call, staying inside the platform", "dst": "+18328476880",
        "dst_company": "dfbe9cc3-..."            <- company dfbe9cc3
    "dialplan lookup", "context": "public", "domain": "1789461747750...",
        "dest": "18328476880"                    <- but routed in 1789461747750
    "inbound call", "did": "18328476880", "route_type": "IVR",
        "domain": "1789461747750.mycountrymobile.com"

  DID 18328476880 belongs to company dfbe9cc3, whose domain is
  1789463825330.mycountrymobile.com. It was routed with the CALLER's domain.
  The B-leg answered and hung up without ringing anything.

CAUSE - same class as the X-Outbound leak
  build_user_dialplan exports sip_h_X-Domain. `export` reaches every child
  channel, so the loopback B-leg inherited the caller's domain, and
  `extract_domain(params)` reads "variable_sip_h_X-Domain" FIRST - ahead of
  variable_domain_name, variable_domain and sip_auth_realm. So the destination
  number's own routing (IVR, extension, queue, hours, channel limit) was
  resolved against the wrong tenant.

  All five exports in that function were enumerated. X-Domain is the only one
  left that is acted upon: X-Billable and X-Billing-Owner-UUID are re-set by the
  destination's own inbound dialplan, and both X-Outbound headers are already
  conditional.

THIS PATCH - two halves, belt and braces
  1. On an on-net call, X-Domain is `set` instead of `export`, so it stays on
     the A-leg and cannot be inherited. Carrier calls still export it unchanged.
  2. The loopback leg carries the DESTINATION tenant's domain explicitly,
     derived from the DID row's own db_name. No reliance on inheritance or on
     extract_domain's fallback order.

  If the destination's domain cannot be derived, onnet_leg returns None and the
  call goes to the carrier exactly as before - the safe direction.

USAGE
  python3 patch_onnet_destination_domain.py <copy of dialplan_service.py> [--apply]
"""
import hashlib, shutil, sys, time

OLD_EXPORT = '''    actions = fraud_guard + [
        {"application": "export", "data": f"sip_h_X-Domain={domain}"},
'''
NEW_EXPORT = '''    actions = fraud_guard + [
        # On an on-net call this must NOT be exported. `export` reaches the
        # loopback B-leg, and extract_domain() reads variable_sip_h_X-Domain
        # FIRST, so the destination number's routing would be resolved in the
        # CALLER's tenant (seen live 19 Sep 12:35: 18328476880, company
        # dfbe9cc3/domain 1789463825330, routed with domain 1789461747750).
        # The on-net leg carries the destination's own domain explicitly.
        {"application": ("set" if onnet else "export"), "data": f"sip_h_X-Domain={domain}"},
'''

OLD_LEG = '''    row = onnet_destination(digits)
    if not row:
        return None
    legvars = ":".join([
        "%s=1" % ONNET_HOP_VARIABLE,
        "origination_caller_id_number=%s" % _onnet_safe(caller_id),
        "origination_caller_id_name=%s" % _onnet_safe(caller_name),
    ])
'''
NEW_LEG = '''    row = onnet_destination(digits)
    if not row:
        return None
    # The B-leg must be routed in the DESTINATION's tenant, not the caller's.
    # Taken from the DID row's own db_name so it cannot be inherited wrongly.
    db_name = str(row.get("db_name") or "")
    if not db_name.startswith(DATABASE_PREFIX):
        log("warn", "on-net destination has no resolvable tenant, dialling out",
            dst=dest, db_name=db_name)
        return None
    dest_domain = "%s.%s" % (db_name[len(DATABASE_PREFIX):], BASE_DOMAIN)
    legvars = ":".join([
        "%s=1" % ONNET_HOP_VARIABLE,
        "sip_h_X-Domain=%s" % dest_domain,
        "origination_caller_id_number=%s" % _onnet_safe(caller_id),
        "origination_caller_id_name=%s" % _onnet_safe(caller_name),
    ])
'''


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    apply = "--apply" in sys.argv[1:]
    if len(args) != 1:
        print(__doc__); return 2
    target = args[0]
    text = open(target).read()
    print("md5 before: %s" % hashlib.md5(text.encode()).hexdigest())
    if "dest_domain" in text:
        print("already applied"); return 0
    if "def onnet_leg(" not in text:
        print("REFUSING: on-net routing is not present"); return 1
    for label, anchor in (("the X-Domain export", OLD_EXPORT), ("the on-net leg builder", OLD_LEG)):
        if text.count(anchor) != 1:
            print("REFUSING: %s appears %d times, expected 1" % (label, text.count(anchor))); return 1

    patched = text.replace(OLD_EXPORT, NEW_EXPORT, 1).replace(OLD_LEG, NEW_LEG, 1)

    checks = [
        ("X-Domain export now conditional", patched.count('("set" if onnet else "export")') == 1),
        ("leg carries the destination domain", patched.count('"sip_h_X-Domain=%s" % dest_domain') == 1),
        ("fails safe when the tenant is unknown", patched.count("has no resolvable tenant") == 1),
        ("hop guard still present", patched.count("%s=1\" % ONNET_HOP_VARIABLE") == 1),
        ("caller-id vars on the leg are preserved",
         patched.count("origination_caller_id_number=%s") == text.count("origination_caller_id_number=%s")
         and patched.count("origination_caller_id_name=%s") == text.count("origination_caller_id_name=%s")),
        ("exactly one X-Domain export converted (the outside-forward one stays)",
         patched.count('"application": "export", "data": f"sip_h_X-Domain=')
         == text.count('"application": "export", "data": f"sip_h_X-Domain=') - 1),
    ]
    for label, ok in checks:
        if not ok:
            print("REFUSING: post-condition failed - %s" % label); return 1
    try:
        compile(patched, target, "exec")
    except SyntaxError as e:
        print("REFUSING: does not parse: %s" % e); return 1
    print("patch adds %d bytes; md5 after: %s"
          % (len(patched) - len(text), hashlib.md5(patched.encode()).hexdigest()))
    if not apply:
        print("\ndry run only. re-run with --apply"); return 0
    backup = "%s.bak-onnetdomain-%s" % (target, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(target, backup)
    open(target, "w").write(patched)
    print("backed up to %s\ninstalled." % backup)
    return 0


if __name__ == "__main__":
    sys.exit(main())
