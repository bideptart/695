#!/usr/bin/env python3
"""Fix the regression that made on-net routing break browser-bound calls.

WHAT WENT WRONG (19 Sep 2026, 10:11-11:28 UTC)
  patch_onnet_routing.py replaced the carrier leg with loopback/<number>/public.
  The A-leg carries

      {"application": "export", "data": "sip_h_X-Outbound=Y"}

  and `export` reaches EVERY child channel. The loopback B-leg inherited it, and
  so did the leg the B-leg originated toward the callee's browser. Kamailio sets
  FLAG_OUTBOUND from that header, so route[INVITE] took the CARRIER branch
  instead of the FLAG_TO_USER branch, `handle_ruri_alias()` never ran, and it
  tried to DNS-resolve the WebRTC contact host:

      INVITE: forwarding request outbound [sip:bu2jxb6yvm@bu2jxb6yvm.invalid;...
      ERROR: could not resolve hostname: "bu2jxb6yvm.invalid"
      ERROR: t_forward_nonack(): failure to add branches

  A WebRTC contact host is a random <id>.invalid that no DNS can resolve; the
  ;alias= is the only way back to the WebSocket. Every on-net call to a browser
  died ~40 ms in.

  Proof it was that and nothing else: `could not resolve hostname` errors were
  0 between 00:00 and 09:58, 45 between 10:11 and 11:28, and 0 after the kill
  switch. Never-rang rate: 4% before, 64% during, 0% after.

THE FIX
  On an on-net call there is no carrier leg, so the header has no job. Skip both
  X-Outbound exports when the leg is on-net. Everything else - X-Billable,
  X-Billing-Owner-UUID, the caller-ID rules, recording, the fraud ceiling - is
  untouched, so billing and policy behave exactly as before.

  The OTHER X-Outbound export in this file (the inbound "forward to an outside
  number" path) is deliberately left alone: that one really does build a carrier
  leg, including when reached through a loopback B-leg, and needs the header.

WHY NOT BLANK THE HEADER INSTEAD
  Setting sip_h_X-Outbound to "" on the loopback leg would rely on FreeSWITCH
  omitting an empty header rather than sending an empty one, and on Kamailio
  reading an empty header as absent. Not exporting it at all has no such
  assumptions.

USAGE
  python3 patch_onnet_no_outbound_header.py <copy of dialplan_service.py> [--apply]
"""
import hashlib, shutil, sys, time

OLD = '''        {"application": "export", "data": f"sip_h_X-Billable=Y"},
        {"application": "export", "data": f"sip_h_X-Billing-Owner-UUID={company_uuid}"},
        {"application": "export", "data": f"sip_h_X-Outbound=Y"},
        {"application": "export", "data": f"sip_h_X-Outbound-Row-Owner={company_uuid}"},
        {"application": "set", "data": f"provider_uuid={provider['uuid']}"},
'''

NEW = '''        {"application": "export", "data": f"sip_h_X-Billable=Y"},
        {"application": "export", "data": f"sip_h_X-Billing-Owner-UUID={company_uuid}"},
    ] + ([] if onnet else [
        # Kamailio routes on X-Outbound, and `export` reaches every child
        # channel. On an on-net call it would ride the loopback all the way to
        # the INVITE toward the callee's BROWSER, and Kamailio would send that
        # to the carrier branch and try to DNS-resolve a WebRTC <id>.invalid
        # host that no DNS can ever answer. That is exactly what broke browser
        # delivery on 19 Sep between 10:11 and 11:28. An on-net call has no
        # carrier leg, so the header has no job here.
        {"application": "export", "data": f"sip_h_X-Outbound=Y"},
        {"application": "export", "data": f"sip_h_X-Outbound-Row-Owner={company_uuid}"},
    ]) + [
        {"application": "set", "data": f"provider_uuid={provider['uuid']}"},
'''


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    apply = "--apply" in sys.argv[1:]
    if len(args) != 1:
        print(__doc__); return 2
    target = args[0]
    text = open(target).read()
    print("md5 before: %s" % hashlib.md5(text.encode()).hexdigest())

    if "An on-net call has no" in text:
        print("already applied"); return 0
    if "def onnet_leg(" not in text:
        print("REFUSING: on-net routing is not present in this file - apply "
              "patch_onnet_routing.py first"); return 1
    if text.count(OLD) != 1:
        print("REFUSING: the outbound export block appears %d times, expected 1" % text.count(OLD))
        return 1

    patched = text.replace(OLD, NEW, 1)

    checks = [
        ("X-Outbound now conditional", patched.count("] + ([] if onnet else [") == 1),
        ("both X-Outbound exports kept for carrier calls",
         patched.count('sip_h_X-Outbound=Y') == text.count('sip_h_X-Outbound=Y')),
        ("billing headers untouched",
         patched.count('sip_h_X-Billable=Y') == text.count('sip_h_X-Billable=Y')
         and patched.count('sip_h_X-Billing-Owner-UUID=') == text.count('sip_h_X-Billing-Owner-UUID=')),
        ("the inbound outside-forward path still exports it",
         patched.count('{"application": "export", "data": "sip_h_X-Outbound=Y"},')
         == text.count('{"application": "export", "data": "sip_h_X-Outbound=Y"},')),
        ("provider_uuid still set once after the block",
         patched.count('"data": f"provider_uuid={provider[\'uuid\']}"') == text.count('"data": f"provider_uuid={provider[\'uuid\']}"')),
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
    backup = "%s.bak-onnethdr-%s" % (target, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(target, backup)
    open(target, "w").write(patched)
    print("backed up to %s\ninstalled." % backup)
    return 0


if __name__ == "__main__":
    sys.exit(main())
