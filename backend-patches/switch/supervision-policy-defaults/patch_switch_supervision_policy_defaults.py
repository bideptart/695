#!/usr/bin/env python3
"""fs-xml-api router - CA-B6b rung 8: a stored-or-default reader for the five
CA-B6 fields (docs/PROGRAM-BOARD.md CA-B6, CA-B6b, CA-Q17, CA-Q24), so
Section 7 (barge_announce, recording_direction, recording_on_conference) and
the e32 relay (recording_pause_allowed) have ONE function to read instead of
each inventing its own copy of the default table.

WHAT THIS ADDS

  SUPERVISION_POLICY_DEFAULTS   a dict, the five fields' safe defaults.
  supervision_policy(db_name, field)
                                 company_section(db_name, field).value, or the
                                 registry default when nothing is stored or the
                                 read fails.

NOT WIRED TO ANY CONSUMER. No tone, no call-path behaviour change. Nothing
calls this function today - it is added so Section 7 and e32 read the SAME
thing once they exist, rather than each writing their own `else "announce"`.

FAIL-SAFE, NOT FAIL-OPEN - and that is a deliberate DIFFERENCE from the
transfer rules above in this file (external_transfer_allowed etc.), which
fail OPEN (allow the call) when a read cannot be trusted, because a missed or
wrongly-blocked call is the worse mistake for a transfer rule. Every one of
these five fields is a PRIVACY or legal control instead - an unannounced
supervisor barge, a call recorded in the wrong direction, a recording that
does not stop when policy says it should - where a read that cannot be
trusted must fail to the SAFE answer (announce / both / true / continue /
company), not to "off" or "allow". See the docstring on supervision_policy()
itself for the one-line version of this note where a future caller will
actually read it.

BASE. Pinned against the live bytes on 104.194.8.181, 24 Sep 2026 (`ssh
mcm-api-new`, cat + md5sum, read-only): dialplan_service.py is
a4a70acb3f78c45e77a3da9b6cf5ab63 - the file CA-B2/caller-id-policy (rung 7)
and C14 (MCM_C14_SWITCH_POLICY_PARITY, required) already produced. This is
rung 8.

SAFETY

  --check     THE DEFAULT. Reads, reports, writes nothing anywhere under the
              target root.
  --apply     writes the backup in the same operation as the change, before it.
  --rollback  two phases, both md5-verified; --accept-md5 for a drifted live
              file (CA-Q13).

Idempotent, guarded by MCM_SUPERVISION_POLICY_DEFAULTS_SWITCH_V1. Refuses a
foreign file (unless the required marker is present) with exit code 3.

NOTHING HERE HAS BEEN RUN ON ANY LIVE HOST. Deploy is not approved.
"""

import argparse
import hashlib
import os
import py_compile
import shutil
import tempfile
import time

os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")

MARKER = "MCM_SUPERVISION_POLICY_DEFAULTS_SWITCH_V1"

DEFAULT_ROOT = "/opt/fs-xml-api-1.2.5"
ROUTER = "dialplan_service.py"

# This patch is additive and stands on its own two feet (it needs only
# company_section/_as_object/log, all long-lived in this file) - but it is
# rung 8, applied AFTER rung 7, so its pin names the byte rung 7 produced
# rather than pretending rung 7 does not exist.
REQUIRED_MARKERS = (
    ("MCM_C14_SWITCH_POLICY_PARITY", "backend-patches/switch/c14-switch-policy-parity"),
)

# dialplan_service.py as read live off 104.194.8.181, 24 Sep 2026
# (a4a70acb3f78c45e77a3da9b6cf5ab63, 351,806 bytes, mtime 07:18) - the byte
# CA-B2/caller-id-policy (rung 7) left behind. Re-cut on deploy day: read the
# file, run rung 7's own chain, and name the md5 it prints with --accept-md5.
KNOWN_MD5 = "a4a70acb3f78c45e77a3da9b6cf5ab63"
KNOWN_GOOD_MD5S = (KNOWN_MD5,)

OLD_1 = '''    return resolve_policy_node(company_node, office_node, user_node)


RING_SECONDS_DEFAULT = 30'''

NEW_1 = '''    return resolve_policy_node(company_node, office_node, user_node)


# ''' + MARKER + ''' (docs/PROGRAM-BOARD.md CA-B6/CA-B6b/CA-Q17/CA-Q24).
# NOT WIRED to any consumer - no tone, no behaviour change. Exists so a future
# reader (Section 7 for barge_announce/recording_direction/
# recording_on_conference; the e32 relay for recording_pause_allowed) asks
# ONE function instead of five separate hardcoded fallbacks.
#
# FAIL-SAFE, not fail-open, UNLIKE the transfer rules elsewhere in this file.
# A transfer rule fails OPEN (allows the call) when it cannot trust its own
# read, because a wrongly blocked call is the worse mistake there. Every one
# of these five fields is a privacy/legal control instead (an unannounced
# supervisor barge, a call recorded in the wrong direction, a recording that
# does not stop when policy says stop) - a read that cannot be trusted must
# fail to the SAFE value, not to "off" or "allow". That is why the except
# branch below returns `default`, the SAME value an absent record returns,
# rather than a fixed "safe-looking" constant that might not match the field.
SUPERVISION_POLICY_DEFAULTS = {
    "barge_announce": "announce",
    "recording_direction": "both",
    "recording_pause_allowed": True,
    "recording_on_conference": "continue",
    "external_transfer_scope": "company",
}


def supervision_policy(db_name, field):
    """Stored company value for one of the five CA-B6 fields, or its safe
    default when nothing is stored or the read fails. Company-only: none of
    these five has an office section yet (OFFICE_POLICY_SECTIONS above does
    not name any of them) - a future office reader would extend this the way
    effective_recording_policy extends company_recording_policy.
    """
    default = SUPERVISION_POLICY_DEFAULTS.get(field)
    try:
        node = _as_object(company_section(db_name, field)) if db_name else {}
        if "value" not in node:
            return default
        return node.get("value")
    except Exception as e:
        log("error", "supervision policy lookup failed, using the safe default: %s" % e,
            db=db_name, field=field)
        return default


RING_SECONDS_DEFAULT = 30'''

EDITS = [(OLD_1, NEW_1)]


def md5_of(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def py_check(path):
    with tempfile.TemporaryDirectory() as scratch:
        try:
            py_compile.compile(path, cfile=os.path.join(scratch, "check.pyc"), doraise=True)
        except py_compile.PyCompileError as error:
            return False, str(error)
    return True, ""


def patched_text(original):
    out = original
    for old, new in EDITS:
        if old not in out:
            raise SystemExit(
                "REFUSING: anchor not found. This patcher was written for the\n"
                "rung-7 stack (md5 %s). Re-read the file and re-cut the anchor." % KNOWN_MD5)
        if out.count(old) != 1:
            raise SystemExit("REFUSING: anchor appears %d times, expected once." % out.count(old))
        out = out.replace(old, new, 1)
    return out


def missing_markers(text):
    return [(marker, package) for marker, package in REQUIRED_MARKERS if marker not in text]


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", default=DEFAULT_ROOT, help="fs-xml-api install root")
    parser.add_argument("--apply", action="store_true", help="write the change (default is --check)")
    parser.add_argument("--rollback", action="store_true", help="restore the newest backup")
    parser.add_argument("--accept-md5", dest="accept_md5", default=[], action="append",
                        help="authorise one drifted md5 by naming it (repeatable)")
    args = parser.parse_args(argv)

    router = os.path.join(args.root, ROUTER)
    if not os.path.isfile(router):
        raise SystemExit("REFUSING: %s does not exist." % router)

    if args.rollback:
        return rollback(router, args.apply, args.accept_md5)

    current = read(router)
    current_md5 = md5_of(router)
    already = MARKER in current

    print("file    %s" % router)
    print("md5     %s" % current_md5)
    print("marker  %s" % ("present - already patched" if already else "absent"))

    if already:
        print("\nNothing to do. A second run is a no-op, which is the point.")
        return 0

    absent = missing_markers(current)
    if absent:
        print("\nREFUSING: this patch is rung 8 and its predecessor is not here.")
        for marker, package in absent:
            print("  missing %-24s from %s" % (marker, package))
        return 3

    if current_md5 != KNOWN_MD5 and current_md5 not in args.accept_md5:
        print(
            "\nREFUSING: this file's md5 is %s, not the %s this patcher was\n"
            "written for. Read the file, then re-run with --accept-md5 %s if the\n"
            "difference is understood." % (current_md5, KNOWN_MD5, current_md5))
        return 3

    new_text = patched_text(current)

    print("\n%d edit resolves cleanly." % len(EDITS))

    with tempfile.TemporaryDirectory() as scratch:
        candidate = os.path.join(scratch, ROUTER)
        with open(candidate, "w", encoding="utf-8") as handle:
            handle.write(new_text)
        ok, message = py_check(candidate)
    if not ok:
        raise SystemExit("REFUSING: the patched router does not parse.\n%s" % message)
    print("the patched router compiles.")

    if not args.apply:
        print("\n--check only. Nothing was written, anywhere. Re-run with --apply.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-supervision-policy-defaults-%s" % (router, stamp)

    shutil.copy2(router, backup)
    print("\nbackup  %s  (md5 %s)" % (backup, md5_of(backup)))

    tmp = router[: -len(".py")] + ".spd-tmp.py"
    with open(tmp, "w", encoding="utf-8") as handle:
        handle.write(new_text)
    ok, message = py_check(tmp)
    if not ok:
        os.remove(tmp)
        raise SystemExit("REFUSING: the patched router does not parse.\n%s" % message)
    os.replace(tmp, router)

    print("patched %s  (md5 %s)" % (router, md5_of(router)))
    print("\nNOT RELOADED. The process is still running the old code until somebody\n"
          "restarts it, and that is a separate, approved step.")
    return 0


def rollback(router, apply_it, accept_md5=None):
    accept_md5 = accept_md5 or []
    directory = os.path.dirname(router) or "."
    prefix = os.path.basename(router) + ".bak-supervision-policy-defaults-"
    backups = sorted(name for name in os.listdir(directory) if name.startswith(prefix))
    if not backups:
        print("OK", "nothing to roll back under", directory)
        return 0

    newest = os.path.join(directory, backups[-1])
    backup_md5 = md5_of(newest)
    print("restoring %s" % newest)
    print("md5       %s" % backup_md5)

    allowed = KNOWN_GOOD_MD5S + tuple(accept_md5)
    if backup_md5 not in allowed:
        print("REFUSING: that backup's md5 is not one this patcher replaced (%s).\n"
              "If this patch was applied on a re-cut base with --accept-md5, roll\n"
              "back with the same --accept-md5 %s."
              % (", ".join(KNOWN_GOOD_MD5S), backup_md5))
        return 3

    live_md5 = md5_of(router)
    if live_md5 == backup_md5:
        print("already rolled back: the live file is the backup (md5 %s). Nothing written." % live_md5)
        return 0
    try:
        expected_live = hashlib.md5(patched_text(read(newest)).encode("utf-8")).hexdigest()
    except SystemExit:
        expected_live = None
    if live_md5 != expected_live and live_md5 not in accept_md5:
        print("REFUSING: the live file is %s, not the %s this patch produced from that backup.\n"
              "Something else changed it after --apply; rolling back now would destroy that\n"
              "change. Read the file, then re-run with --accept-md5 %s if the difference is\n"
              "understood." % (live_md5, expected_live, live_md5))
        return 3

    print("PHASE 1", router, "verifies against backup", os.path.basename(newest))
    if not apply_it:
        print("REPORT ONLY. Re-run with --apply to restore.")
        return 0

    shutil.copy2(newest, router)

    restored_md5 = md5_of(router)
    if restored_md5 != backup_md5:
        print("REFUSING TO CLAIM SUCCESS: the restored file is %s, not the backup's %s."
              % (restored_md5, backup_md5))
        return 3
    if MARKER in read(router):
        print("REFUSING TO CLAIM SUCCESS: %s is still in the file." % MARKER)
        return 3
    ok, message = py_check(router)
    if not ok:
        print("REFUSING TO CLAIM SUCCESS: the restored file does not compile.\n%s" % message)
        return 3
    print("restored  %s  (md5 %s)" % (router, restored_md5))
    print("\nNOT RELOADED. The process is still running the patched code until\n"
          "somebody restarts it.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
