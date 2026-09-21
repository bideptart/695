#!/usr/bin/env python3
"""C10 — a department or contact centre gets its OWN mailbox and its OWN greeting.

WHAT IT CHANGES, AND WHY

The DEPARTMENT branch of `dialplan_service.py` currently does:

    group_after = []
    if group and group.get("failover"):
        group_after = person_after_ring_actions(
            group["failover"], group.get("extension") or "", domain, company_uuid)
    fallback = group_after or after_ring

`person_after_ring_actions` deposits to `route["value"]` and plays
`person_greeting_actions(company_uuid, value)` -> `greeting_file_for` ->
`person_record(company_uuid, extension)`, which is a row in `users`. A
department has no such row. So a caller who reaches an unanswered department
hears either some PERSON's greeting or, with no failover set, the number's own
no-answer rule -- on most accounts the account owner's mailbox. That is
C10's test 3, and its control.

This patch:
  1. installs `group_mailbox.py` beside `dialplan_service.py` (a new file,
     pure, nothing existing imports it);
  2. adds `group_mailbox_actions()` next to `person_after_ring_actions`;
  3. makes the DEPARTMENT branch prefer the group's own mailbox over its
     failover, and leaves the failover exactly where it was as the second
     choice.

`person_after_ring_actions`, `greeting_file_for`, `person_greeting_actions` and
`company_greetings` are NOT touched. A person's mailbox behaves exactly as it
does today.

WHAT THIS DOES NOT DO

The office rung of the greeting ladder is not wired on the switch. The helper
passes `None` for the office defaults, so the ladder here is: the group's own
recording, then the company default, then the stock prompt. The office level
needs the office-policy read that C4 makes work; until then this would have
been a rung that silently did nothing.

SAFETY

  --check     THE DEFAULT. Reads, reports, writes nothing.
  --apply     writes the backup in the same operation as the change.
  --rollback  restores the newest backup and verifies its md5 first.

Idempotent: a second --apply finds the marker and does nothing. It refuses any
file it was not written for -- the pre-patch md5 must be the one read off 181
on 21 September 2026, or the file must already carry the marker.

NOTHING HERE HAS BEEN RUN ANYWHERE. Deploy is not approved.
"""

import argparse
import hashlib
import os
import py_compile
import shutil
import tempfile
import time

# Nothing this script runs may leave a file under the target, so no
# interpreter it starts writes bytecode either. --check promises no write.
os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")

MARKER = "MCM_C10_GROUP_MAILBOX"

DEFAULT_ROOT = "/opt/fs-xml-api-1.2.5"
ROUTER = "dialplan_service.py"
MODULE = "group_mailbox.py"

# The bytes this patcher may be applied to. It is the LAST link in the switch
# chain, so what it expects is the dialplan with its predecessors already on it.
# Every md5 below was MEASURED by replaying the real patchers, in order, against
# a local copy of the real live bytes read read-only from 181 on 21 Sep 2026.
#   390acb43...  the rescue manifest's pristine live file (20 Sep 06:08:29)
#   d8f3d6b2...  today's live 22be9170... after C4, C13, C14, c12-caller-id-name
#                and c12-room-operators -- this patcher's real position today
# RE-CUT ON DEPLOY DAY: see scripts/recut-pins-for-deploy-day.md. `--accept-md5
# <hex>` names one more for a single run, the same flag C4 and C13 already have.
KNOWN_MD5S = (
    "390acb4386a1696ad8fb7ade24bd4449",
    "d8f3d6b2aa0a4b32e286bbe80d65ddfe",
)
KNOWN_MD5 = KNOWN_MD5S[0]  # kept for the message text only


def accepted_md5s(extra):
    """The md5s this run may read. --accept-md5 adds one, it never replaces the set."""
    return tuple(KNOWN_MD5S) + tuple(h.strip().lower() for h in (extra or []))

HERE = os.path.dirname(os.path.abspath(__file__))
MODULE_SOURCE = os.path.join(HERE, "..", "src", MODULE)


# --------------------------------------------------------------------------
# The edits, as (name, exact text to find, replacement). Exact text, never a
# regular expression: a loose pattern is how a patcher silently half-applies.
# --------------------------------------------------------------------------

OLD_HELPER_ANCHOR = '''def person_external_leg(company_uuid):'''

NEW_HELPER = '''# ''' + MARKER + ''': a department or contact centre deposits into its OWN
# mailbox, with its OWN greeting. Imported defensively -- a missing module
# leaves every call doing exactly what it does today.
try:
    from group_mailbox import resolve_group_mailbox as _c10_resolve_group_mailbox
except Exception:  # pragma: no cover - the un-deployed state
    _c10_resolve_group_mailbox = None


def group_mailbox_actions(db_name, company_uuid, group):
    """The deposit into a group's own mailbox, or [] to leave today's route.

    [] is never "hang up": the caller falls through to the group's failover and
    then to the number's own no-answer rule, exactly as before this existed.

    The greeting ladder is the group's own recording, then the company default,
    then the stock prompt. A PERSON's greeting is never consulted -- there is no
    call to person_record here, and that absence is the whole point.
    """
    if _c10_resolve_group_mailbox is None or not group:
        return []
    try:
        greetings = company_greetings(db_name) if db_name else {}
        # The office rung is not wired on the switch yet; see the patcher header.
        decision = _c10_resolve_group_mailbox(group, None, greetings)
    except Exception as e:
        log("error", "group mailbox decision failed, using the old fallback: %s" % e)
        return []

    if not decision.get("use"):
        problem = decision.get("problem") or ""
        if problem and problem != "no mailbox on this group":
            log("warn", "group mailbox not used", reason=problem,
                group=str((group or {}).get("name") or ""))
        return []

    extension = decision["extension"]
    actions = [
        {"application": "set", "data": f"accountcode={company_uuid}"},
        {"application": "set", "data": f"vm_target_extension={extension}"},
        {"application": "answer", "data": ""},
    ]

    name = decision.get("greeting") or ""
    path = None
    if name:
        try:
            path = fetch_greeting(company_uuid, name, log=log)
        except Exception as e:
            log("error", "group greeting could not be fetched, using the stock one: %s" % e,
                extension=extension, file=name)
    if path:
        actions.append({"application": "playback", "data": path})
        log("info", "group rule applied", rule="voicemail greeting",
            extension=extension, file=name, source=decision.get("source"))
    else:
        actions += stock_voicemail_greeting_actions(company_uuid, extension)

    return actions + voicemail_limit_actions(company_uuid) + [
        {"application": "lua", "data": FS_SCRIPTS + "save-voicemail.lua"},
    ]


def person_external_leg(company_uuid):'''

OLD_BRANCH = '''        group_after = []
        if group and group.get("failover"):
            group_after = person_after_ring_actions(
                group["failover"], group.get("extension") or "", domain, company_uuid)
        fallback = group_after or after_ring'''

NEW_BRANCH = '''        group_after = []
        # ''' + MARKER + ''': the group's OWN mailbox wins over its failover. A
        # group that has not been given one falls through to exactly the
        # failover rule that has always run here.
        group_after = group_mailbox_actions(db_name, company_uuid, group)
        if not group_after and group and group.get("failover"):
            group_after = person_after_ring_actions(
                group["failover"], group.get("extension") or "", domain, company_uuid)
        fallback = group_after or after_ring'''

EDITS = [
    ("add group_mailbox_actions", OLD_HELPER_ANCHOR, NEW_HELPER),
    ("prefer the group's own mailbox", OLD_BRANCH, NEW_BRANCH),
]


def md5_of(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def py_check(path):
    """`py_compile` on the exact bytes. The Python equivalent of `node --check`:
    it parses and it compiles, and it writes its output where we say."""
    with tempfile.TemporaryDirectory() as scratch:
        try:
            py_compile.compile(path, cfile=os.path.join(scratch, "check.pyc"),
                               doraise=True)
        except py_compile.PyCompileError as error:
            return False, str(error)
    return True, ""


def patched_text(original):
    out = original
    for name, old, new in EDITS:
        if old not in out:
            raise SystemExit(
                "REFUSING: anchor not found for '%s'.\n"
                "This patcher was written for the bytes deployed on 181 on 21 Sep 2026\n"
                "(md5 %s). The file has moved on; re-read it and re-cut the anchors."
                % (name, KNOWN_MD5)
            )
        if out.count(old) != 1:
            raise SystemExit("REFUSING: anchor for '%s' appears %d times, expected once."
                             % (name, out.count(old)))
        out = out.replace(old, new, 1)
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", default=DEFAULT_ROOT, help="fs-xml-api install root")
    parser.add_argument("--apply", action="store_true",
                        help="write the change (default is --check)")
    parser.add_argument("--rollback", action="store_true", help="restore the newest backup")
    parser.add_argument("--accept-md5", action="append", default=[], metavar="HEX",
                        help="name one more md5 this run may read; never replaces the set")
    args = parser.parse_args()

    router = os.path.join(args.root, ROUTER)
    module = os.path.join(args.root, MODULE)

    if not os.path.isfile(router):
        raise SystemExit("REFUSING: %s does not exist." % router)

    if args.rollback:
        return rollback(router, module, accepted_md5s(args.accept_md5))

    current = read(router)
    current_md5 = md5_of(router)
    already = MARKER in current

    print("file    %s" % router)
    print("md5     %s" % current_md5)
    print("marker  %s" % ("present — already patched" if already else "absent"))

    if already:
        print("\nNothing to do. A second run is a no-op, which is the point.")
        return 0

    allowed = accepted_md5s(args.accept_md5)
    if current_md5 not in allowed:
        """Exit 3, not 1: "this is not the file I was written for" is a
        different answer from "I broke", and a deploy script has to be able to
        tell them apart without reading English."""
        print(
            "REFUSING: this file's md5 is %s, and this patcher accepts only %s.\n"
            "Read the live bytes again and re-cut the anchors, or name this one\n"
            "with --accept-md5 %s once you have read the difference."
            % (current_md5, ", ".join(allowed), current_md5)
        )
        return 3

    if not os.path.isfile(MODULE_SOURCE):
        raise SystemExit("REFUSING: %s is missing from this package." % MODULE_SOURCE)

    new_text = patched_text(current)

    print("\n%d edits resolve cleanly." % len(EDITS))
    for name, _, _ in EDITS:
        print("  - %s" % name)
    print("new file %s" % module)

    if not args.apply:
        print("\n--check only. Nothing was written. Re-run with --apply to change the file.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-c10-group-mailbox-%s" % (router, stamp)

    # The backup is written in the same operation as the change, before it.
    shutil.copy2(router, backup)
    print("\nbackup  %s  (md5 %s)" % (backup, md5_of(backup)))

    # `.py`, not `.c10-tmp`. py_compile decides by extension too, and a temp
    # name that is not `.py` fails the check for a reason that has nothing to do
    # with the code in it — the same trap a `.js.bak-*` backup sets for
    # `node --check`.
    tmp = router[: -len(".py")] + ".c10-tmp.py"
    with open(tmp, "w", encoding="utf-8") as handle:
        handle.write(new_text)
    ok, message = py_check(tmp)
    if not ok:
        os.remove(tmp)
        raise SystemExit("REFUSING: the patched router does not parse.\n%s" % message)
    os.replace(tmp, router)

    shutil.copy2(MODULE_SOURCE, module)
    ok, message = py_check(module)
    if not ok:
        shutil.copy2(backup, router)
        os.remove(module)
        raise SystemExit("REFUSING: group_mailbox.py does not parse; the router was put back.\n%s"
                         % message)

    print("patched %s  (md5 %s)" % (router, md5_of(router)))
    print("wrote   %s  (md5 %s)" % (module, md5_of(module)))
    print("\nNOT RELOADED. The process is still running the old code until somebody\n"
          "restarts it, and that is a separate, approved step.")
    return 0


def rollback(router, module, allowed):
    directory = os.path.dirname(router)
    prefix = os.path.basename(router) + ".bak-c10-group-mailbox-"
    backups = sorted(name for name in os.listdir(directory) if name.startswith(prefix))
    if not backups:
        raise SystemExit("REFUSING: no backup of this patch exists in %s." % directory)

    newest = os.path.join(directory, backups[-1])
    print("restoring %s" % newest)
    print("md5       %s" % md5_of(newest))

    """PHASE ONE: the backup is the file this patcher replaced, or nothing is
    restored. Checked before a single byte moves."""
    backup_md5 = md5_of(newest)
    if backup_md5 not in allowed:
        print(
            "REFUSING: that backup's md5 is %s, which is none of %s, so it is not\n"
            "a file this patcher replaced. Restoring it would install bytes nobody\n"
            "checked." % (backup_md5, ", ".join(allowed))
        )
        return 3

    # The marker this rollback removes is the marker the patch writes. Checked
    # rather than assumed: a rollback that leaves the marker behind makes the
    # next --apply a silent no-op.
    if MARKER not in read(router):
        print("note: the live file does not carry %s — it may already be rolled back." % MARKER)

    shutil.copy2(newest, router)
    if os.path.isfile(module):
        os.remove(module)
        print("removed   %s" % module)
    print("restored  %s  (md5 %s)" % (router, md5_of(router)))
    """PHASE TWO: what is on disk now is what the backup held, and the
    marker this patch wrote is gone. A rollback that leaves the marker
    behind makes the next --apply a silent no-op."""
    restored_md5 = md5_of(router)
    if restored_md5 != backup_md5:
        print("REFUSING TO CLAIM SUCCESS: the restored file is %s, not the backup's %s."
              % (restored_md5, backup_md5))
        return 3
    if MARKER in read(router):
        print("REFUSING TO CLAIM SUCCESS: %s is still in the file." % MARKER)
        return 3
    print("\nNOT RELOADED. The process is still running the patched code until\n"
          "somebody restarts it.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
