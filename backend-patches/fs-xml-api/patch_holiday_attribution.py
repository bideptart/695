#!/usr/bin/env python3
"""Say WHICH rule closed a caller out, so a holiday can be told from a timetable.

  docs/SHEET-LANE-D-ROUTING-2026-09-20.md is the evidence for all of this.

WHAT IS MISSING, IN ONE SENTENCE
  business_hours_state() decides "open"/"closed"/"unknown" for every inbound
  call and returns a bare string, so when it closes a day because the owner
  declared a HOLIDAY, nothing anywhere records that a holiday was the reason.

WHY THIS IS WORTH A PATCH AND NOT A SHRUG
  The diversion itself is already well instrumented. On 181, over the journal
  window 10 Sep 16:33 - 20 Sep 07:27 (282,746 lines), "outside opening hours"
  fires 141 times and each one already names the level that closed it:

      "closed_by": "company"    126
      "closed_by": "location"    15
      "closed_by": "number"       0

  What it cannot say is WHY that level was shut. `_holiday_dates()` is a
  careful piece of code - it handles ranges, yearly repeats and reduced
  holiday hours, and its own comments record a bug where `value` was misread
  as a date and "every holiday missed". None of that is observable. A holiday
  that silently stops working looks exactly like a holiday that worked, and
  the only witness is a customer complaining that nobody answered.

  Two of 82 tenants have holidays configured at all (10 entries between them;
  control: 23 tenants set 24_hours and 6 set a weekly timetable), so the
  chance of catching one in a journal window is low and the chance of
  noticing a regression is lower. That is the argument for a marker, not
  against one.

WHAT THIS CHANGES - ONE OPTIONAL PARAMETER, NO NEW BEHAVIOUR
  business_hours_state() grows a third parameter, `why=None`. When it is None
  - which is every call site that existed before this patch - the function is
  byte-for-byte the function it was. When a caller passes a dict, the holiday
  branch records what it decided into that dict. Nothing else reads it.

  The inbound closed-hours check then passes a dict and folds the answer into
  the log line it already writes:

      before:  "closed_by": "company"
      after:   "closed_by": "company (holiday)"

  A tenant closed by its ordinary timetable still logs exactly "company", so
  anything already grepping for that keeps matching.

WHAT IS DELIBERATELY UNCHANGED
  * The RETURN VALUE of business_hours_state() in every case. The tests prove
    this over a matrix of inputs, including all the holiday shapes.
  * Every existing caller. Seven of the eight call sites pass one or two
    positional arguments and are not edited at all.
  * `_holiday_dates()`, `closed_hour_action_route()`, the routing that follows
    a diversion, and the destination chosen. This patch cannot change where a
    call goes - only what the log says about why.
  * The office-resolved branch (`effective_operational_hours`). It has never
    run - "operational-hours policy resolved" is 0 in the same journal that
    carries 130,159 "voicemail light answered" - because site_policy_sections
    has 0 rows across all 82 tenants (controls: sites 111, users 4185). This
    patch does not make it run and is not a substitute for adopting it.
  * The person's own hours. They already work by a different route:
    person_call_plan() reads settings.operational_hours and honours
    closed_hour_action, and "personal hours closed" fires 35 times in the
    window - 7 of them on external calls. Nothing here touches that path.

USAGE - READ THIS BEFORE RUNNING IT
  patch_holiday_attribution.py [PATH]              dry run. THE DEFAULT.
  patch_holiday_attribution.py [PATH] --apply      writes, with a backup
  patch_holiday_attribution.py [PATH] --rollback   restores the backup

  PATH defaults to /opt/fs-xml-api-1.2.5/dialplan_service.py on 181.

  Doing nothing is the default because of board row P0-21: a script in this
  exact directory applied and restarted on its first invocation when a dry run
  was intended, and patched the live call path. Nothing here writes without
  --apply.

  This script NEVER restarts fs-xml-api. Writing the file is not deploying it;
  the running process keeps its old code in memory until somebody restarts it
  deliberately, with the owner's approval. That is a separate decision.
"""
import hashlib
import os
import py_compile
import shutil
import sys
import tempfile

DEFAULT_PATH = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
MARKER = "MCM_HOLIDAY_REASON"
BACKUP_SUFFIX = ".bak-holiday-attribution"

# The exact bytes on 181 as of 2026-09-20 06:08:29, md5 390acb4386a1696ad8fb7ade24bd4449,
# 6,755 lines. Process pid 3104258 started 06:10:37, i.e. after that write, so
# this is also the code that is running.
EXPECTED_MD5 = "390acb4386a1696ad8fb7ade24bd4449"

# 1. The signature. Adding an optional keyword cannot affect any existing caller.
ANCHOR_SIGNATURE = 'def business_hours_state(operational_hours, now_utc=None):\n'

REPLACE_SIGNATURE = (
    'def business_hours_state(operational_hours, now_utc=None, why=None):\n'
)

# 2. The holiday branch. `reduced` is computed one step earlier so the note can
#    say whether the day was wholly closed or only closed outside reduced hours.
#    The three returns below it are untouched.
ANCHOR_HOLIDAY = (
    "    if today in exact_holidays or (today.month, today.day) in yearly_holidays:\n"
    "        # A holiday with reduced hours is open inside them and shut outside;\n"
    "        # one without any closes the day, as it always has. Judged on the\n"
    "        # schedule's own clock (UTC when it has none), like the date above.\n"
    "        reduced = holiday_hours.get(today) or holiday_hours.get((today.month, today.day))\n"
)

REPLACE_HOLIDAY = (
    "    if today in exact_holidays or (today.month, today.day) in yearly_holidays:\n"
    "        # A holiday with reduced hours is open inside them and shut outside;\n"
    "        # one without any closes the day, as it always has. Judged on the\n"
    "        # schedule's own clock (UTC when it has none), like the date above.\n"
    "        reduced = holiday_hours.get(today) or holiday_hours.get((today.month, today.day))\n"
    "        # MCM_HOLIDAY_REASON (20 Sep 2026)\n"
    "        # Why this day is a closed day, for the caller's log line. `why` is a\n"
    "        # dict the CALLER owns and passes in; when it is None - which is every\n"
    "        # call site that existed before this - not one byte below changes and\n"
    "        # the state returned is exactly the state returned before. This branch\n"
    "        # is the only one that is invisible from outside: a weekly timetable\n"
    "        # can be re-read from the settings, a declared holiday cannot, because\n"
    "        # it depends on today's date in the company's own timezone.\n"
    "        if why is not None:\n"
    "            why[\"rule\"] = \"holiday with reduced hours\" if reduced else \"holiday\"\n"
    "            why[\"date\"] = today.isoformat()\n"
)

# 3. The inbound closed-hours check. Two dicts in, and the names the log already
#    prints gain a parenthesised reason when there is one to give.
ANCHOR_CALLSITE = (
    "            company_closed = business_hours_state(company_operational_hours(db_name)) == OPERATIONAL_HOURS_CLOSED\n"
    "            site_closed = business_hours_state(\n"
    "                site_operational_hours(db_name, did_row.get(\"site_uuid\"))) == OPERATIONAL_HOURS_CLOSED\n"
    "            policy_closed = company_closed or site_closed\n"
    "            policy_closed_sources = [name for name, shut in (\n"
    "                (\"company\", company_closed), (\"location\", site_closed)) if shut]\n"
)

REPLACE_CALLSITE = (
    "            # MCM_HOLIDAY_REASON: ask each level to say why, and keep the\n"
    "            # existing names untouched when there is nothing extra to say, so\n"
    "            # a timetable closure still logs exactly \"company\" or \"location\".\n"
    "            company_why, site_why = {}, {}\n"
    "            company_closed = business_hours_state(\n"
    "                company_operational_hours(db_name), why=company_why) == OPERATIONAL_HOURS_CLOSED\n"
    "            site_closed = business_hours_state(\n"
    "                site_operational_hours(db_name, did_row.get(\"site_uuid\")),\n"
    "                why=site_why) == OPERATIONAL_HOURS_CLOSED\n"
    "            policy_closed = company_closed or site_closed\n"
    "            policy_closed_sources = [\n"
    "                (\"%s (%s)\" % (name, note[\"rule\"]) if note.get(\"rule\") else name)\n"
    "                for name, shut, note in (\n"
    "                    (\"company\", company_closed, company_why),\n"
    "                    (\"location\", site_closed, site_why)) if shut]\n"
)

EDITS = (
    ("signature", ANCHOR_SIGNATURE, REPLACE_SIGNATURE),
    ("holiday branch", ANCHOR_HOLIDAY, REPLACE_HOLIDAY),
    ("inbound call site", ANCHOR_CALLSITE, REPLACE_CALLSITE),
)


def md5(path):
    with open(path, "rb") as fh:
        return hashlib.md5(fh.read()).hexdigest()


def read(path):
    with open(path, "r", encoding="utf-8") as fh:
        return fh.read()


def compile_check(source, label):
    """Parse the candidate text before it is allowed near the real file."""
    fd, tmp = tempfile.mkstemp(suffix=".py")
    os.close(fd)
    try:
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write(source)
        py_compile.compile(tmp, cfile=tmp + "c", doraise=True)
        print("  py_compile  %s parses" % label)
        return True
    except py_compile.PyCompileError as e:
        print("  ABORT: %s does not parse: %s" % (label, e))
        return False
    finally:
        for f in (tmp, tmp + "c"):
            if os.path.exists(f):
                os.remove(f)


def rollback(path):
    backup = path + BACKUP_SUFFIX
    if not os.path.exists(backup):
        print("ABORT: no backup at %s - nothing to roll back to." % backup)
        return 1
    current, restored_from = md5(path), md5(backup)
    print("ROLLBACK")
    print("  current   %s  %s" % (current, path))
    print("  backup    %s  %s" % (restored_from, backup))
    if current == restored_from:
        print("  ALREADY ROLLED BACK - the file already matches the backup. Nothing written.")
        return 0
    if not compile_check(read(backup), "backup"):
        return 1
    shutil.copy2(backup, path)
    after = md5(path)
    if after != restored_from:
        print("  ABORT: restored file is %s, expected %s" % (after, restored_from))
        return 1
    if MARKER in read(path):
        print("  ABORT: the marker is still present after restoring. Backup was not clean.")
        return 1
    print("  RESTORED    %s now %s, marker absent - undo proven." % (path, after))
    print("  The running process still holds whichever code it started with.")
    return 0


def main():
    args = list(sys.argv[1:])
    apply_it = "--apply" in args
    roll = "--rollback" in args
    paths = [a for a in args if not a.startswith("--")]
    path = paths[0] if paths else DEFAULT_PATH

    if apply_it and roll:
        print("ABORT: --apply and --rollback are opposites. Pick one.")
        return 2
    if not os.path.exists(path):
        print("ABORT: %s does not exist." % path)
        return 2

    if roll:
        return rollback(path)

    mode = "APPLY" if apply_it else "CHECK (dry run - nothing will be written)"
    current_md5 = md5(path)
    print("%s\n  file    %s\n  md5     %s" % (mode, path, current_md5))
    if current_md5 != EXPECTED_MD5:
        print("  note        this is not the md5 this patch was written against")
        print("              (%s). The anchors below decide, not this line." % EXPECTED_MD5)

    source = read(path)

    # Idempotence, before anything else.
    if MARKER in source:
        print("  ALREADY APPLIED - marker %s found. Nothing written, md5 unchanged." % MARKER)
        return 0

    # Anchors: each exactly once, or nothing happens.
    for label, anchor, _ in EDITS:
        found = source.count(anchor)
        if found != 1:
            print("  ABORT: expected the %s anchor exactly once, found %d." % (label, found))
            print("  The live file has drifted from the version this patch was written")
            print("  against (md5 %s). Re-derive it; do not force." % EXPECTED_MD5)
            return 1
    print("  anchors     all three found exactly once")

    patched = source
    for _, anchor, replacement in EDITS:
        patched = patched.replace(anchor, replacement, 1)

    # Assert the result, rather than trusting the replacements.
    if patched == source:
        print("  ABORT: replacement changed nothing.")
        return 1
    if MARKER not in patched:
        print("  ABORT: marker missing from the result.")
        return 1
    if patched.count("def business_hours_state(operational_hours, now_utc=None, why=None):") != 1:
        print("  ABORT: the widened signature is not present exactly once.")
        return 1
    if "def business_hours_state(operational_hours, now_utc=None):" in patched:
        print("  ABORT: the old signature survived.")
        return 1
    if patched.count("why=company_why") != 1 or patched.count("why=site_why") != 1:
        print("  ABORT: the two inbound call sites do not each pass a why dict.")
        return 1
    # The routing below the diversion must be untouched: the same number of
    # returns, and the destination chooser still called exactly as before.
    for sentinel, expected in (
        ("return OPERATIONAL_HOURS_CLOSED", source.count("return OPERATIONAL_HOURS_CLOSED")),
        ("return OPERATIONAL_HOURS_OPEN", source.count("return OPERATIONAL_HOURS_OPEN")),
        ("return OPERATIONAL_HOURS_UNKNOWN", source.count("return OPERATIONAL_HOURS_UNKNOWN")),
        ("closed_hour_action_route(number_hours)", source.count("closed_hour_action_route(number_hours)")),
    ):
        if patched.count(sentinel) != expected:
            print("  ABORT: %r count changed (%d -> %d). This patch must not move a return."
                  % (sentinel, expected, patched.count(sentinel)))
            return 1
    print("  result      marker present, signature widened, 2 why dicts passed")
    print("  blast       every return in business_hours_state() still in place")

    if not compile_check(patched, "patched source"):
        return 1

    if not apply_it:
        print("\n  DRY RUN COMPLETE. Nothing was written. Re-run with --apply to write.")
        return 0

    backup = path + BACKUP_SUFFIX
    shutil.copy2(path, backup)          # backup in the same operation as the rewrite
    before = md5(backup)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(patched)
    after = md5(path)
    print("\n  backup      %s  (%s)" % (backup, before))
    print("  written     %s  (%s)" % (path, after))
    py_compile.compile(path, doraise=True)
    print("  py_compile  the file on disk parses")
    print("\n  APPLIED to the FILE. This is NOT deployed.")
    print("  fs-xml-api is still running its old code. A restart is a separate")
    print("  decision and needs the owner's approval.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
