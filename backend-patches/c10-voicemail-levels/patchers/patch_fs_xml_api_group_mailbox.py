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

AUDIT D-12 — THE RECORD THIS IS WIRED TO

`department_record` selected four columns and built seven keys, none of them
`voicemail`, so `group_mailbox_enabled()` was False for every department that
has ever existed. `switch/c14-switch-policy-parity` edit 3 adds that key, read
from `forward_call_actions.voicemail`, and this patcher no longer works without
it. THE STORAGE DECISION, taken from the live schema on 181:

  a department's mailbox lives at `ring_groups.forward_call_actions.voicemail`

because `ring_groups` has NO `settings` column in any of the 83 tenant schemas,
`forward_call_actions` is the json column the Departments screen already writes
whole, and `department_record` already SELECTs it. Nothing is migrated.

AUDIT D-5 — THE OFFICE RUNG AND THE OFFICE IDENTITY

This patcher used to pass `None` for the office greetings, so that rung of the
ladder was dead at its only call site. It now reads them through
`site_policy_section(company_uuid, site_uuid, "voicemail_pin")` — the same
office section C10's office rung already uses — and `department_record` now
carries the department's own `site_uuid`, taken from `ring_groups.site` (a text
column holding {"label","value"}; the value resolves against central
`sites.uuid` in every tenant that has a department, 29 of 29 rows sampled on
181). `site_policy_sections` holds 0 rows platform-wide today, so the ladder
answers exactly as it does now — but the rung is ALIVE rather than hard-coded
to None, and it starts working the day an office greeting is saved.

WHAT THIS STILL DOES NOT DO

MWI / message-waiting notification for a GROUP mailbox is not built. A person's
MWI keys on `users.extension`; a department has no `users` row, so telling a
phone that a department's mailbox has a new message needs a second subscriber
source and a rule for WHO is told — the spec says the listen-grant holders, and
that grant is minted by another lane. It is listed in the README's "Not done".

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
import sys
import tempfile
import time

# Nothing this script runs may leave a file under the target, so no
# interpreter it starts writes bytecode either. --check promises no write.
os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")

MARKER = "MCM_C10_GROUP_MAILBOX"

DEFAULT_ROOT = "/opt/fs-xml-api-1.2.5"
ROUTER = "dialplan_service.py"
MODULE = "group_mailbox.py"

# md5 of dialplan_service.py as deployed on 181. RE-CUT BY CONTENT on 21 Sep
# 2026 at 16:52 UTC (AUDIT D-11): another session patched the switch at
# 14:02:59 UTC and the old pin 390acb4386a1696ad8fb7ade24bd4449 died with it.
# All four anchors below were counted against these bytes and each occurs
# exactly once.
KNOWN_MD5 = "22be917025c0fb7b5d84f815a3f76630"

# WHERE THIS SITS IN THE CHAIN ON dialplan_service.py
#
#   0  the three foreign patches already on 181 .... 22be9170...  <- KNOWN_MD5
#   1  switch/c4-office-hours-resolved
#   2  switch/c13-open-closed-routing
#   3  switch/c14-switch-policy-parity   (adds the `voicemail` key this needs)
#   3.5 THIS PATCHER
#   4  fs-xml-api/c12-caller-id-name
#   5  fs-xml-api/c12-room-operators
#
# It goes AFTER C14 because C14 edit 3 is what puts a `voicemail` key on the
# department record; without it this patch applies cleanly and changes nothing,
# which is worse than refusing. It is checked, not assumed: REQUIRED_MARKERS.
#
# EVERY PIN IN THAT LIST IS A PIN AGAINST BYTES THAT WILL MOVE AGAIN. The live
# file changed three times on 21 September alone. ON DEPLOY DAY THE PINS ARE
# RE-CUT: read the file, run the chain, and give each patcher the hash the
# PREVIOUS step printed with --accept-md5. That is not a blanket override —
# every anchor is still exact, and REQUIRED_MARKERS is untouched by it.
REQUIRED_MARKERS = [
    ("MCM_C14_SWITCH_POLICY_PARITY",
     "backend-patches/switch/c14-switch-policy-parity — it is what puts the "
     "`voicemail` key on the department record. Without it this patch installs "
     "a mailbox that can never switch on."),
]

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


def group_office_greetings(company_uuid, site_uuid):
    """The OFFICE rung of the greeting ladder. {} when there is no office.

    AUDIT D-5: the only call site used to pass None here, so the rung existed
    and could never fire. The office's voicemail settings live in the
    `voicemail_pin` office section -- the same section C10's office retention
    and PIN rungs read -- so the greetings hang off it rather than needing a
    store of their own. `site_policy_sections` holds 0 rows platform-wide
    today, so this returns {} and the ladder answers exactly as it does now.
    """
    if not company_uuid or not site_uuid:
        return {}
    try:
        section = site_policy_section(company_uuid, site_uuid, "voicemail_pin") or {}
        if not isinstance(section, dict):
            return {}
        return _as_object(section.get("greetings"))
    except Exception as e:
        # A greeting is never worth failing a call over. Fall to the company.
        log("error", "office greeting lookup failed, falling to the company one: %s" % e,
            company=str(company_uuid), site=str(site_uuid))
        return {}


def group_mailbox_actions(db_name, company_uuid, group):
    """The deposit into a group's own mailbox, or [] to leave today's route.

    [] is never "hang up": the caller falls through to the group's failover and
    then to the number's own no-answer rule, exactly as before this existed.

    The greeting ladder is the group's own recording, then its OFFICE's, then
    the company default, then the stock prompt. A PERSON's greeting is never
    consulted -- there is no call to person_record here, and that absence is
    the whole point.
    """
    if _c10_resolve_group_mailbox is None or not group:
        return []
    try:
        greetings = company_greetings(db_name) if db_name else {}
        office = group_office_greetings(company_uuid, (group or {}).get("site_uuid"))
        decision = _c10_resolve_group_mailbox(group, office, greetings)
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

# --------------------------------------------------------------------------
# Edit 3 - department_record reads the column that holds the office.
# AUDIT D-5. `site` is a text column holding {"label","value"}; the value is a
# central sites.uuid. Confirmed present in all 83 tenant schemas on 181.
# --------------------------------------------------------------------------

OLD_SELECT = '''                "SELECT name, extension, members, forward_call_actions "
                "FROM `%s`.ring_groups WHERE uuid = %%s LIMIT 1" % db_name,'''

NEW_SELECT = '''                # ''' + MARKER + ''': `site` as well, so a department has an
                # office identity and the office rung of the greeting ladder
                # has something to resolve against.
                "SELECT name, extension, members, site, forward_call_actions "
                "FROM `%s`.ring_groups WHERE uuid = %%s LIMIT 1" % db_name,'''


# --------------------------------------------------------------------------
# Edit 4 - and puts it on the record, as a bare uuid.
# --------------------------------------------------------------------------

OLD_RECORD = '''        "extension": str(row.get("extension") or ""),
        "extensions": extensions,'''

NEW_RECORD = '''        "extension": str(row.get("extension") or ""),
        # ''' + MARKER + ''': the department's own office, normalised out of the
        # {"label","value"} the Departments screen stores. "" means this
        # department states no office, and the office rung simply does not fire.
        "site_uuid": _c10_group_site_uuid(row.get("site")),
        "extensions": extensions,'''


# --------------------------------------------------------------------------
# Edit 5 - the normaliser the record uses. Beside department_record, so a
# reader meets it where it is used.
# --------------------------------------------------------------------------

OLD_RECORD_FN = '''def department_record(db_name, group_uuid):'''

NEW_RECORD_FN = '''def _c10_group_site_uuid(raw):
    """A department's office uuid out of `ring_groups.site`, or "".

    ''' + MARKER + '''. That column is TEXT and holds
    {"label": "<office name>", "value": "<sites.uuid>"} on every tenant that has
    a department (29 of 29 rows sampled on 181, 21 Sep 2026). A bare uuid string
    is accepted too. Anything else means no office was stated, and "" is the
    honest answer rather than a guess.
    """
    if raw in (None, ""):
        return ""
    if isinstance(raw, str):
        stripped = raw.strip()
        if not stripped:
            return ""
        if stripped[0] not in "{[":
            return stripped
    node = _as_object(raw)
    return str(node.get("value") or node.get("uuid") or node.get("site_uuid") or "").strip()


def department_record(db_name, group_uuid):'''

EDITS = [
    ("add group_mailbox_actions", OLD_HELPER_ANCHOR, NEW_HELPER),
    ("prefer the group's own mailbox", OLD_BRANCH, NEW_BRANCH),
    ("read the office column", OLD_SELECT, NEW_SELECT),
    ("put the office on the record", OLD_RECORD, NEW_RECORD),
    ("normalise the office uuid", OLD_RECORD_FN, NEW_RECORD_FN),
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


def accept_md5_values(argv):
    """Every --accept-md5 value named on the command line, lower-cased.

    rollback() now checks TWO independent facts -- is the backup the file
    this patcher replaced, and is the live file still what --apply left
    behind -- and --apply's own single-value `--accept-md5` (parsed by
    argparse above, untouched by this) cannot name two different hashes in
    one flag. Scanned from raw argv rather than adding a second argparse
    option, so main()'s existing --apply path is not touched by this."""
    values = []
    for index, arg in enumerate(argv):
        if arg == "--accept-md5" and index + 1 < len(argv):
            values.append(argv[index + 1].strip().lower())
        elif arg.startswith("--accept-md5="):
            values.append(arg.split("=", 1)[1].strip().lower())
    return tuple(values)


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", default=DEFAULT_ROOT, help="fs-xml-api install root")
    parser.add_argument("--apply", action="store_true",
                        help="write the change (default is --check)")
    parser.add_argument("--rollback", action="store_true", help="restore the newest backup")
    parser.add_argument("--accept-md5", default="", metavar="MD5",
                        help="accept this md5 instead of the pinned one. AUDIT D-11: "
                             "several packages patch this file and each pins the bytes "
                             "it was written against, so on deploy day every pin is "
                             "re-cut. Give the hash the PREVIOUS step in the chain "
                             "printed. Every anchor is still exact and the required "
                             "marker check is untouched by this.")
    args = parser.parse_args()

    router = os.path.join(args.root, ROUTER)
    module = os.path.join(args.root, MODULE)

    if not os.path.isfile(router):
        raise SystemExit("REFUSING: %s does not exist." % router)

    if args.rollback:
        # Every --accept-md5 occurrence, not just argparse's last one: phase
        # one (the backup) and CA-Q13's live-file check are two independent
        # questions and may need two different hashes named.
        return rollback(router, module, accept_md5_values(sys.argv[1:]))

    current = read(router)
    current_md5 = md5_of(router)
    already = MARKER in current

    print("file    %s" % router)
    print("md5     %s" % current_md5)
    print("marker  %s" % ("present — already patched" if already else "absent"))

    if already:
        print("\nNothing to do. A second run is a no-op, which is the point.")
        return 0

    accepted = (args.accept_md5 or "").strip().lower()
    if current_md5 != KNOWN_MD5 and current_md5 != accepted:
        """Exit 3, not 1: "this is not the file I was written for" is a
        different answer from "I broke", and a deploy script has to be able to
        tell them apart without reading English."""
        print(
            "REFUSING: this file's md5 is %s, not the %s this patcher was written\n"
            "for. If this is the output of an earlier step in the chain, re-run with\n"
            "  --accept-md5 %s\n"
            "after checking that hash is the one that step PRINTED. Otherwise read\n"
            "the live bytes again and re-cut the anchors rather than forcing a patch\n"
            "onto a file nobody has looked at."
            % (current_md5, KNOWN_MD5, current_md5)
        )
        return 3
    if accepted and current_md5 == accepted != KNOWN_MD5:
        print("accepted %s by --accept-md5 (the pinned hash is %s)" % (current_md5, KNOWN_MD5))

    """AUDIT D-12. The group mailbox reads a `voicemail` key that only
    c14-switch-policy-parity puts on the department record. Applying without it
    installs a mailbox that can never switch on, which looks like success."""
    for marker, why in REQUIRED_MARKERS:
        if marker not in current:
            print("REFUSING: %s is not in this file.\n"
                  "Apply %s first." % (marker, why))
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


def rollback(router, module, accepted=()):
    """accepted: every --accept-md5 value named on the command line (see
    accept_md5_values), not just one -- phase one (the backup) and CA-Q13's
    live-file check below are two independent questions and may each need
    their own hash named in the same invocation."""
    if isinstance(accepted, str):
        accepted = (accepted,) if accepted else ()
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
    if backup_md5 != KNOWN_MD5 and backup_md5 not in accepted:
        print(
            "REFUSING: that backup's md5 is %s, not the %s this patcher pins, so it\n"
            "may not be the file this patcher replaced. Restoring it would install\n"
            "bytes nobody checked. If this patch was applied part way down the chain\n"
            "with --accept-md5, roll back with the same --accept-md5 %s."
            % (backup_md5, KNOWN_MD5, backup_md5)
        )
        return 3
    """The backup must also be a file this patch had NOT yet been applied to,
    whatever its md5 — otherwise a rollback restores a patched file and prints
    success."""
    if MARKER in read(newest):
        print("REFUSING: that backup already carries %s, so it is not the "
              "pre-patch file." % MARKER)
        return 3

    # CA-Q13: the LIVE file must still be what this patcher left behind. A
    # foreign edit made after --apply is refused, never silently overwritten;
    # --accept-md5 naming the live md5 is the deliberate override.
    live_md5 = md5_of(router)
    if live_md5 == backup_md5:
        print("already rolled back: the live file is the backup (md5 %s). Nothing written." % live_md5)
        return 0
    try:
        expected_live = hashlib.md5(patched_text(read(newest)).encode("utf-8")).hexdigest()
    except SystemExit:
        expected_live = None
    if live_md5 != expected_live and live_md5 not in accepted:
        print("REFUSING: the live file is %s, not the %s this patch produced from that backup.\n"
              "Something else changed it after --apply; rolling back now would destroy that\n"
              "change. Read the file, then re-run with --accept-md5 %s if the difference is\n"
              "understood." % (live_md5, expected_live, live_md5))
        return 3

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
