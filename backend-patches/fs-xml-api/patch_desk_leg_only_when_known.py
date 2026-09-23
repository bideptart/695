#!/usr/bin/env python3
"""Let the browser leg's fan-out work: stop adding a desk leg that cannot answer.

THE MECHANISM, PROVEN ON 181 (19 Sep 2026)
  A `user/<x>@realm` leg inside a bridge with MORE THAN ONE leg is dialled
  SOF_FORKED_DIAL + SOF_NOBLOCK, and switch_ivr_originate then keeps only the
  FIRST comma element of that user's dial-string ("Only calling the first
  element in the list in this mode"). Controlled originate, AOR with three
  contacts:

      user/<aor>  ALONE              -> 3 channels, all three contacts rang
      user/<aor>,user/<bare>@domain  -> 1 channel, the FIRST contact only

  A browser's contacts churn constantly - `ws-contact-reaper` exists solely to
  flush registrations whose WebSocket has died, and was flushing 12 in 2 minutes
  - so the first contact is regularly a dead socket. First contact dead + a
  multi-leg bridge = nothing is dialled at all, and the person's busy/no-answer
  action fires having never rung them.

  This is the same defect fixed for DESK phones on 9 Sep (see the project note
  "user-leg-fanout-collapses-in-forked-bridge", and desk_logins' docstring). The
  rule stated there is: never rely on a comma list inside a directory
  dial-string. The BROWSER leg was left relying on exactly that.

WHAT MAKES THE BRIDGE MULTI-LEG
  `desk_legs()` falls back to the bare `user/<ext>` leg when the extension has no
  handset on file. Nothing registers a bare login - every registration on this
  platform is a browser `_web` one, and `sofia_contact` answers
  error/user_not_registered for every bare extension - so that leg can never
  answer, and its only effect is to fork the bridge and cut the browser's
  fan-out to one contact.

THIS PATCH
  1. desk_legs(..., alone=False) returns "" when the extension has no handset on
     file, instead of a leg that cannot answer. The person bridge then has one
     leg and the browser's fan-out is honoured across ALL its contacts.
  2. desk_legs(..., alone=True) keeps today's bare leg byte-for-byte. That is
     the case where it WORKS - the only leg of its bridge, fan-out honoured.
     Both callers that dial desk legs on their own (the room-phone bridges) pass
     it.
  3. person_bridge_legs() builds "web[,desk]" so an absent desk part cannot
     leave a trailing comma, replacing four hand-built f-strings.

  A person whose handsets ARE on file is unaffected: desk_logins() returns their
  `_pN` logins and they already get one leg each, as they have since 9 Sep.

SCALE - measured, and deliberately not overstated
  The pre-existing never-rang rate was 4% (7 of 197 calls), not the 38% an
  earlier faulty classifier reported. By leg count it is clean though:
  1-leg 52 answered / 0 failed; every never-rang call was multi-leg. This is
  hygiene that removes a whole failure mode, not an outage fix.

FOLLOW-UP (2b, not this patch)
  Once desk phones return, a person with handsets has a multi-leg bridge again
  and the BROWSER leg's fan-out collapses once more. The complete fix is to
  expand the web leg into one leg per live contact, as callcenter-queue.lua
  already does for queue agents via `show registrations`.

USAGE
  python3 patch_desk_leg_only_when_known.py <copy of dialplan_service.py> [--apply]
"""
import hashlib, shutil, sys, time

OLD_DESK = '''def desk_legs(company_uuid, extension, domain):
    """The desk-phone part of a bridge: one leg per handset login, or the
    bare user/<ext> leg when no handset is known (byte-for-byte what the
    switch always dialled)."""
    logins = desk_logins(company_uuid, extension) or [extension]
    return ",".join("[%s]user/%s@%s" % (DESK_LEG_OPTS, login, domain) for login in logins)
'''

NEW_DESK = '''def desk_legs(company_uuid, extension, domain, alone=False):
    """The desk-phone part of a bridge: one leg per handset login.

    `alone` says this is the ONLY leg of its bridge, and that distinction is the
    whole point. With no handset on file the leg can only be the bare
    user/<ext>, which nothing registers - every registration here is a browser
    `_web` one, and sofia_contact answers error/user_not_registered for every
    bare extension. Inside a bridge that has another leg it cannot answer AND it
    forks the bridge, which cuts the browser leg's fan-out to its first contact
    (proved 19 Sep 2026: alone -> all 3 contacts rang, forked -> only the first).
    So it is left out. Standing alone it is dialled exactly as before, because
    there FreeSWITCH honours the directory's fan-out - see desk_logins.
    """
    logins = desk_logins(company_uuid, extension)
    if not logins:
        if not alone:
            return ""
        logins = [extension]
    return ",".join("[%s]user/%s@%s" % (DESK_LEG_OPTS, login, domain) for login in logins)


def person_bridge_legs(company_uuid, extension, domain):
    """A person's browser leg, plus desk legs only when a handset is known.

    Replaces four hand-built f-strings that appended desk_legs() after a comma
    unconditionally. With no handset on file that added a leg which could never
    answer and which collapsed the browser's own fan-out; blanking it without
    this helper would leave a trailing comma.
    """
    web = "[suppress_cng=true]user/%s_web@%s" % (extension, domain)
    desk = desk_legs(company_uuid, extension, domain)
    return web + ("," + desk if desk else "")
'''

SITES = [
    ('f"[suppress_cng=true]user/{value}_web@{domain},{desk_legs(company_uuid, value, domain)}"',
     'person_bridge_legs(company_uuid, value, domain)'),
    ('f"[suppress_cng=true]user/{ext}_web@{domain},{desk_legs(company_uuid, ext, domain)}"',
     'person_bridge_legs(company_uuid, ext, domain)'),
    ('f"[suppress_cng=true]user/{dest_clean}_web@{domain},{desk_legs(company_uuid, dest_clean, domain)}"',
     'person_bridge_legs(company_uuid, dest_clean, domain)'),
    ('f"[suppress_cng=true]user/{target_ext}_web@{domain},{desk_legs(company_uuid, target_ext, domain)}"',
     'person_bridge_legs(company_uuid, target_ext, domain)'),
    # the two bridges whose ONLY leg is the desk one - they keep the bare login
    ('{"application": "bridge", "data": desk_legs(company_uuid, dest_clean, domain)},',
     '{"application": "bridge", "data": desk_legs(company_uuid, dest_clean, domain, alone=True)},'),
    ('or (desk_legs(company_uuid, target_ext, domain)',
     'or (desk_legs(company_uuid, target_ext, domain, alone=True)'),
]


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    apply = "--apply" in sys.argv[1:]
    if len(args) != 1:
        print(__doc__); return 2
    target = args[0]
    text = open(target).read()
    print("md5 before: %s" % hashlib.md5(text.encode()).hexdigest())
    if "def person_bridge_legs(" in text:
        print("already applied"); return 0
    if text.count(OLD_DESK) != 1:
        print("REFUSING: desk_legs is not the shape this patch was written against"); return 1
    for old, _new in SITES:
        if text.count(old) != 1:
            print("REFUSING: site %r appears %d times, expected 1" % (old[:64], text.count(old))); return 1

    patched = text.replace(OLD_DESK, NEW_DESK, 1)
    for old, new in SITES:
        patched = patched.replace(old, new, 1)

    checks = [
        ("person_bridge_legs defined once", patched.count("def person_bridge_legs(") == 1),
        ("desk_legs takes alone", patched.count("def desk_legs(company_uuid, extension, domain, alone=False):") == 1),
        ("four person bridges use the helper", patched.count("person_bridge_legs(company_uuid,") == 5),
        ("both desk-only bridges keep the bare login", patched.count("alone=True") == 2),
        ("no hand-built web+desk f-string survives", patched.count('_web@{domain},{desk_legs(') == 0),
        ("the browser leg is built exactly once", patched.count('"[suppress_cng=true]user/%s_web@%s"') == 1),
        ("desk_logins still the only source of logins",
         patched.count("desk_logins(company_uuid, extension)") == text.count("desk_logins(company_uuid, extension)")),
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
