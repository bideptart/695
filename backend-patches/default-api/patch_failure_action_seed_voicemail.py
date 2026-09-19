#!/usr/bin/env python3
"""New users were seeded with "on busy or no answer: HANG UP".

MEASURED ON 181, 19 Sep 2026, mycountrymobile_db.users:

    call_forwarding.incoming_calls.failure_action
      HANGUP    enabled=true   126 users
      VOICEMAIL enabled=true     6 users

126 of 132. Every one carried `value_label: "Select"` - the screen's own
placeholder - so this was never anybody's choice, it is what CommonHelper seeds
on every new person. The effect: a call that is not answered is HUNG UP on the
caller instead of going to the person's voicemail. No competitor does this;
Dialpad, RingCentral and OpenPhone all default unanswered to voicemail.

The 126 existing rows were corrected in place (backup:
/root/mcm-backups/failure_action-HANGUP-<stamp>.tsv). This patch fixes the SEED,
without which every new person would arrive broken again.

SHAPE
  Copied byte-for-byte from the six users who already had it right:
    {"type":"VOICEMAIL","value":"<their extension>","enabled":true,
     "personal":true,"type_label":"Send to Voicemail","value_label":"My Voicemail"}
  `personal: true` with the person's own extension is what person_route() reads
  as "their own voicemail" (dialplan_service.person_route / _own_voicemail).

USAGE
  python3 patch_failure_action_seed_voicemail.py <copy of CommonHelper.js> [--apply]
"""
import hashlib, shutil, sys, time

OLD = '''                    failure_action: {
                        type: "HANGUP",
                        label: fullName,
                        value: "HANGUP",
                        enabled: true,
                        personal: true,
                        type_label: "Hangup",
                        value_label: "Select",
                    },
'''

NEW = '''                    failure_action: {
                        type: "VOICEMAIL",
                        label: fullName,
                        value: String(extension),
                        enabled: true,
                        personal: true,
                        type_label: "Send to Voicemail",
                        value_label: "My Voicemail",
                    },
'''


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    apply = "--apply" in sys.argv[1:]
    if len(args) != 1:
        print(__doc__); return 2
    target = args[0]
    text = open(target).read()
    print("md5 before: %s" % hashlib.md5(text.encode()).hexdigest())

    if '"Send to Voicemail"' in text and OLD not in text:
        print("already applied"); return 0
    if text.count(OLD) != 1:
        print("REFUSING: the HANGUP seed appears %d times, expected exactly 1" % text.count(OLD))
        return 1
    # the seed must be able to name the extension
    seed_start = text.index(OLD)
    window = text[max(0, seed_start - 4000):seed_start]
    if "String(extension)" not in window:
        print("REFUSING: `extension` is not demonstrably in scope near the seed")
        return 1

    patched = text.replace(OLD, NEW, 1)
    if patched.count('type: "VOICEMAIL"') != text.count('type: "VOICEMAIL"') + 1:
        print("REFUSING: the replacement did not land exactly once"); return 1
    if patched.count("timeout_action") != text.count("timeout_action"):
        print("REFUSING: a neighbouring action block was disturbed"); return 1

    print("patch changes %d bytes; md5 after: %s"
          % (len(patched) - len(text), hashlib.md5(patched.encode()).hexdigest()))
    if not apply:
        print("\ndry run only. re-run with --apply"); return 0
    backup = "%s.bak-faseed-%s" % (target, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(target, backup)
    open(target, "w").write(patched)
    print("backed up to %s\ninstalled. NOW restart default-api." % backup)
    return 0


if __name__ == "__main__":
    sys.exit(main())
