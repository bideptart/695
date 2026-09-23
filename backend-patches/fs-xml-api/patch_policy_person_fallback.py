#!/usr/bin/env python3
"""Let a person's own recording preference survive the office-policy gate.

  docs/AUDIT-POLICY-GATE-2026-09-20.md is the evidence for all of this.

THE DEFECT, IN ONE SENTENCE
  effective_recording_policy() fetches the person at line 3358, and then
  returns a company-only answer at 3367 without ever looking at what it
  fetched. The person's node is first read at 3368 - one line too late.

WHY IT NEVER SHOWS UP AS AN ERROR
  The gate is `site_policy_section(...) is None`, and that table has ZERO rows
  across all 82 tenants (control: did_numbers 70, sites 111, users 4185). So
  the early return is taken on every call, for every tenant, always. Proven
  behaviourally, not by reading: over 14 days and 282,499 journal lines on 181,
  the resolved branch's own log line "recording policy resolved" appears 0
  times, while in the same journal `"rule": "personal hours closed"` appears 35
  times, `display-number rule applied` 551 times and `voicemail light answered`
  130,018 times. Live positives, and three zeros.

WHO THIS AFFECTS TODAY
  131 of 149 live people have a saved recording preference.
    * 2 have it explicitly ON. In a company whose rule is off, they are not
      recorded. This is the complaint that started the audit.
    * 128 have it explicitly OFF. Classified by their own company's flags:
        94  company recording off      - nothing happens either way
        13  company applied AND locked - the override is legitimate, and this
                                         patch deliberately leaves it in place
        21  company on, NOT locked     - their opt-out is discarded on every
                                         call, across 8 tenants
  Those 21 are the reason this is worth shipping. Recording somebody who has
  switched recording off is a legal problem in most of the countries this
  platform sells into, not a product defect.

WHAT THIS CHANGES - ONE CONDITION, ONE REORDERED LINE
  The gate is not deleted. It is narrowed so it only fires when there is
  genuinely nothing below the company to resolve:

    before:  if <no office row>:                  -> company-only answer
    after:   if <no person node> and <no office row>:  -> company-only answer

  When the person HAS a saved node, the call now goes through
  effective_policy_node() -> resolve_policy_node(), which already existed,
  already handles a null office correctly, and already honours a company lock.

WHY NOT SIMPLY DELETE THE EARLY RETURN
  Because that would be a regression, and live data proves it. _rule_flags()
  defaults `apply` to False when a company node carries no apply/locked/override
  boolean. resolve_policy_node() ignores a company node whose apply is False.
  So for a person with NO saved preference, deleting the gate would resolve to
  None and this function would return "off" - silently switching recording off
  for companies that have it on. Tenant mcm_1787814329776 is exactly that shape
  ({"override": false, automatic.enabled: true}). Requiring `user_node is None`
  in the gate keeps those calls byte-identical to today.

WHAT IS DELIBERATELY UNCHANGED
  * A person with no saved recording node -> the same code, the same company
    answer, the same cache entry as today. This is most of the estate.
  * A company that has APPLIED and LOCKED recording -> still wins. The 13
    people above stay recorded, correctly.
  * The office-adopted branch (lines 3369-3374) -> untouched. It has never run
    and this patch does not make it run.
  * company_recording_policy(), _recording_mode(), resolve_policy_node(),
    effective_policy_node() -> not edited. No new function, no new query.
  * The opening-hours gate at line 5369 -> NOT TOUCHED, on purpose. An earlier
    draft of the audit had it as a second edit. That was wrong:
    person_call_plan() is invoked on the same DID path at line 5533 and reads
    the person's own operational_hours at 2889, so personal hours already work
    on number-routed calls - the 35 live "personal hours closed" events carry a
    real "did". Adding a second, earlier personal-hours check with a different
    destination rule could double-divert a live call. One edit, not two.

WHAT THIS DOES NOT FIX - SAY THIS OUT LOUD
  The OFFICE level stays completely dead. Office-level recording, business
  hours, display number, voicemail PIN, transcription and AI call monitoring
  all still resolve to nothing, because site_policy_sections still has no rows.
  The Office Policy screen that would create one is built, deployed and
  reachable at locations/:locationId/policies - and across 82 tenants and 98
  live locations it has never once been saved. This patch does not change that
  and is not a substitute for it.

USAGE - READ THIS BEFORE RUNNING IT
  patch_policy_person_fallback.py [PATH]              dry run. THE DEFAULT.
  patch_policy_person_fallback.py [PATH] --apply      writes, with a backup
  patch_policy_person_fallback.py [PATH] --rollback   restores the backup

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
MARKER = "MCM_POLICY_PERSON_FALLBACK"
BACKUP_SUFFIX = ".bak-policy-person-fallback"

# The exact bytes on 181 as of 2026-09-20 02:39:36, md5 f99be0d0c518395eea30f7d245d92d66.
ANCHOR = '''        # No office row means this tenant has not adopted the new layer yet.
        # Preserve the exact pre-central recording decision for every existing
        # customer; the resolver activates section-by-section on the first save.
        if site_policy_section(company_uuid, resolved_site, "recording") is None:
            mode = company_recording_policy(db_name)
            _effective_recording_cache[key] = mode
            _effective_recording_time[key] = now
            return mode
        user_node = _as_object(user.get("settings")).get("recording") if user else None
'''

REPLACEMENT = '''        # MCM_POLICY_PERSON_FALLBACK (20 Sep 2026)
        # Read the person FIRST. The office layer has never been adopted by any
        # tenant - site_policy_sections has 0 rows across all 82 - so the gate
        # below used to fire on every call and threw the person away unread.
        #
        # The gate still exists, and still preserves today's exact company-only
        # answer, but only when there is genuinely nothing underneath the
        # company to resolve. That condition matters: a company node with no
        # apply/locked/override boolean resolves as apply=False, so handing an
        # absent person node to the resolver would return None and record
        # nothing for a company that has recording switched on.
        #
        # When the person HAS saved a preference, resolve_policy_node() decides,
        # and it already honours a company lock - an applied-and-locked company
        # rule still overrides the person, which is what the admin screen
        # promises.
        user_node = _as_object(user.get("settings")).get("recording") if user else None
        if user_node is None and site_policy_section(company_uuid, resolved_site, "recording") is None:
            mode = company_recording_policy(db_name)
            _effective_recording_cache[key] = mode
            _effective_recording_time[key] = now
            return mode
'''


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
    args = [a for a in sys.argv[1:]]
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
    print("%s\n  file    %s\n  md5     %s" % (mode, path, md5(path)))

    source = read(path)

    # Idempotence, before anything else.
    if MARKER in source:
        print("  ALREADY APPLIED - marker %s found. Nothing written, md5 unchanged." % MARKER)
        return 0

    # Anchors: exactly once, or nothing happens.
    found = source.count(ANCHOR)
    if found != 1:
        print("  ABORT: expected the anchor exactly once, found %d." % found)
        print("  The live file has drifted from the version this patch was written")
        print("  against (md5 f99be0d0c518395eea30f7d245d92d66). Re-derive it; do not force.")
        return 1
    print("  anchor      found exactly once")

    patched = source.replace(ANCHOR, REPLACEMENT)

    # Assert the result, rather than trusting the replacement.
    if patched == source:
        print("  ABORT: replacement changed nothing.")
        return 1
    if MARKER not in patched:
        print("  ABORT: marker missing from the result.")
        return 1
    if patched.count("user_node = _as_object(user.get(\"settings\")).get(\"recording\")") != 1:
        print("  ABORT: the person's recording node is not read exactly once.")
        return 1
    if "if user_node is None and site_policy_section(" not in patched:
        print("  ABORT: the narrowed gate is not present in the result.")
        return 1
    print("  result      marker present, person read once, gate narrowed")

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
