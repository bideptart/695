#!/usr/bin/env python3
"""A person's forwarding rule must never send the call back to the caller.

SEEN LIVE, 19 Sep 2026 on 181:

    "msg": "internal call", "src": "1000", "dst": "5208"
    "msg": "person rule applied to an internal call", "rule": "forward all calls",
            "src": "1000", "dst": "5208", "to_type": "EXTENSION", "to_value": "1000"

Extension 5208 forwards all calls to extension 1000. Extension 1000 dialled
5208. The router carried the rule out literally and bridged the caller to their
OWN extension:

    Processing Rahul Chaurasiya <1000_web>->5208 in context internal
    bridge([suppress_cng=true]user/1000_web@<domain>,...)
    Cannot create outgoing channel ... USER_NOT_REGISTERED
    Hangup ... [ORIGINATOR_CANCEL]

Nobody rings and the caller sits on a dead channel. Four such reroutes that day.
`person_call_plan` already refuses a forward to the person's OWN extension
(`route["value"] == own_ext`), but nothing checks the CALLER.

THIS PATCH
  At the internal-call site, where the caller's extension is in scope, a reroute
  of type EXTENSION whose value is the caller becomes the dialled person's own
  voicemail instead. That is where an unanswered call to them would have gone,
  and it matches the rule this codebase already states on the transfer path:
  "a transfer must always land somewhere... Voicemail can be listened to; a
  dropped call cannot."

SCOPE
  The internal branch of build_user_dialplan only - a colleague dialling a
  colleague, which is the only path where the caller is an extension and can
  therefore BE a forward target. The inbound path's caller is an outside number.
  The internal branch does not use after_ring, so the reroute is the only route
  that needs guarding here.

  Chains are NOT followed and are deliberately out of scope: 1000 -> 1998 ->
  voicemail 1000 is two separate calls, each judged on its own.

USAGE
  python3 patch_reroute_never_targets_caller.py <copy of dialplan_service.py> [--apply]
"""
import hashlib, shutil, sys, time

OLD = """            if internal_route:
                log("info", "person rule applied to an internal call",
"""

NEW = """            # A rule that points back at the caller cannot be carried out: the
            # switch would bridge the caller to their own extension, no leg is
            # created, and nobody rings. Seen live 19 Sep 2026 (ext 5208
            # forwarded everything to ext 1000 while 1000 was the caller). The
            # caller goes to the voicemail of the person they actually dialled.
            if (internal_route and internal_route.get("type") == "EXTENSION"
                    and _person_value(internal_route.get("value"))
                        == _person_value(caller_ext)):
                log("warn", "person rule points back at the caller, sending to the "
                            "dialled person's voicemail instead",
                    src=caller_ext, dst=dest_clean,
                    rule=(internal_plan or {}).get("rule"))
                internal_route = _own_voicemail(dest_clean)

            if internal_route:
                log("info", "person rule applied to an internal call",
"""


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    apply = "--apply" in sys.argv[1:]
    if len(args) != 1:
        print(__doc__); return 2
    target = args[0]
    text = open(target).read()
    print("md5 before: %s" % hashlib.md5(text.encode()).hexdigest())

    if "points back at the caller" in text:
        print("already applied"); return 0
    if text.count(OLD) != 1:
        print("REFUSING: the internal reroute site appears %d times, expected 1" % text.count(OLD))
        return 1
    # the helpers the guard leans on must exist
    for helper in ("def _person_value(", "def _own_voicemail("):
        if text.count(helper) != 1:
            print("REFUSING: %s is not defined exactly once" % helper); return 1

    patched = text.replace(OLD, NEW, 1)

    checks = [
        ("guard added once", patched.count("points back at the caller") == 2),
        ("the original branch survives",
         patched.count('log("info", "person rule applied to an internal call"') == 1),
        ("own-extension guard in person_call_plan untouched",
         patched.count('route["value"] == own_ext') == text.count('route["value"] == own_ext')),
        ("inbound path untouched",
         patched.count('log("info", "person rule applied", rule=plan["rule"]')
         == text.count('log("info", "person rule applied", rule=plan["rule"]')),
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
    backup = "%s.bak-callerloop-%s" % (target, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(target, backup)
    open(target, "w").write(patched)
    print("backed up to %s\ninstalled. NOW: systemctl restart fs-xml-api" % backup)
    return 0


if __name__ == "__main__":
    sys.exit(main())
