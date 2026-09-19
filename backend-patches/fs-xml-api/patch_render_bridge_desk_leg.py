#!/usr/bin/env python3
"""render_bridge: the same bare-login desk leg, in the device-rows path.

Companion to patch_desk_leg_only_when_known.py, which fixes the hand-built
bridges in dialplan_service.py. This is the other producer: when a person has
device rows saved, person_call_plan renders their bridge through
person_endpoints.render_bridge, and it has the identical fallback -

    targets = [...logins...] or [own_ext]

`own_ext` is the bare login. Nothing registers it (every registration on this
platform is a browser `_web` one; sofia_contact answers error/user_not_registered
for every bare extension), and inside a bridge with another leg it does not just
fail - it forks the bridge, and FreeSWITCH then cuts the BROWSER leg's contact
fan-out to its first element. Proved 19 Sep 2026 on an AOR with three contacts:
alone -> all three rang; forked -> only the first. With browser sockets churning
constantly that first contact is regularly dead, and nobody rings at all.

CHANGE
  Hold the bare desk leg back when no handset login is known, and render it only
  if nothing else would have rendered. So a bridge that rings something today can
  never become a bridge that rings nothing - including the pstn-only and
  desk-only plans, where the bare leg is still the right and only answer.

USAGE
  python3 patch_render_bridge_desk_leg.py <copy of person_endpoints.py> [--apply]
"""
import hashlib, shutil, sys, time

OLD_INIT = """    parts = []
    for leg in legs:
"""
NEW_INIT = """    parts = []
    # A desk leg with no handset login can only be the bare user/<ext>, which
    # nothing registers, and as one leg of a forked bridge it also collapses the
    # browser leg's contact fan-out. Held back here; rendered after the loop only
    # if nothing else would have rendered at all.
    bare_desk = None
    for leg in legs:
"""

OLD_TARGETS = """        elif leg["kind"] == KIND_DESK:
            targets = [str(l) for l in (logins or []) if str(l or "").strip()] or [own_ext]
"""
NEW_TARGETS = """        elif leg["kind"] == KIND_DESK:
            targets = [str(l) for l in (logins or []) if str(l or "").strip()]
            if not targets:
                if bare_desk is None:
                    bare_desk = "[%s]user/%s@%s" % (opts, own_ext, domain)
                continue
"""

OLD_TAIL = """        for target in targets:
            parts.append("[%s]user/%s@%s" % (opts, target, domain))
    return sep.join(parts)
"""
NEW_TAIL = """        for target in targets:
            parts.append("[%s]user/%s@%s" % (opts, target, domain))
    if not parts and bare_desk:
        # It was the only leg after all. Standing alone it is exactly what the
        # switch has always dialled, and the directory's fan-out is honoured.
        parts.append(bare_desk)
    return sep.join(parts)
"""


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    apply = "--apply" in sys.argv[1:]
    if len(args) != 1:
        print(__doc__); return 2
    target = args[0]
    text = open(target).read()
    print("md5 before: %s" % hashlib.md5(text.encode()).hexdigest())
    if "bare_desk" in text:
        print("already applied"); return 0
    for label, anchor in (("parts init", OLD_INIT), ("desk targets", OLD_TARGETS), ("tail", OLD_TAIL)):
        if text.count(anchor) != 1:
            print("REFUSING: %s appears %d times, expected 1" % (label, text.count(anchor))); return 1

    patched = text.replace(OLD_INIT, NEW_INIT, 1).replace(OLD_TARGETS, NEW_TARGETS, 1).replace(OLD_TAIL, NEW_TAIL, 1)

    checks = [
        ("bare_desk initialised once", patched.count("bare_desk = None") == 1),
        ("held back once", patched.count('bare_desk = "[%s]user/%s@%s"') == 1),
        ("restored once", patched.count("if not parts and bare_desk:") == 1),
        ("explicit-login branch untouched",
         patched.count('if leg["kind"] == KIND_DESK and leg.get("login"):')
         == text.count('if leg["kind"] == KIND_DESK and leg.get("login"):')),
        ("web leg untouched",
         patched.count('targets = ["%s_web" % own_ext]') == text.count('targets = ["%s_web" % own_ext]')),
        ("pstn leg untouched", patched.count("rendered = external(") == text.count("rendered = external(")),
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
    backup = "%s.bak-deskleg-%s" % (target, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(target, backup)
    open(target, "w").write(patched)
    print("backed up to %s\ninstalled." % backup)
    return 0


if __name__ == "__main__":
    sys.exit(main())
