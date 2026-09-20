#!/usr/bin/env python3
"""Make the Location tier safe to switch on, and give it the clock it needs.

  docs/BUILD-LOCATION-TIER-2026-09-20.md is the evidence for all of this.

WHAT THIS IS NOT
  This is not a resolver. resolve_policy_node() at dialplan_service.py:1958
  already implements company -> office -> person correctly, including the
  office tier, and site_policy_section() already reads the office row. Proven
  live on 104.194.8.181 on 20 Sep 2026: one real row written to
  site_policy_sections for tenant e4f936d2-4219-4b45-8b00-76e57581b384, site
  4bbd4300-ae29-4291-a633-6df366431eab ("Test Location", 0 users, 0 numbers),
  read back through the switch's own SELECT verbatim, with two negative
  controls (wrong tenant, unsaved section) returning nothing, then removed.

  The office tier does not need writing. It needs two things fixed before it
  is allowed to carry its first rule.

DEFECT 1 - AN OFFICE SCHEDULE CANNOT CLOSE A CALL
  business_hours_state() (line 2203) reads its timezone from
  settings["regional"]["timezone"]["value"], INSIDE the hours node. For a
  `weekly` schedule, no timezone means `return OPERATIONAL_HOURS_UNKNOWN` at
  line 2265 - and unknown never diverts.

  An OFFICE hours node can never carry that key:
    * the deployed API contract OFFICE_POLICY_CONTRACTS["operational_hours"]
      (dist/services/policyRegistry.js) allows only type, value, holidays,
      closed_hour_action + apply/locked/override. `regional` is rejected 400.
    * the Office Policy screen strips it deliberately - office-policy.tsx:104,
      "the location record owns the timezone".
    * the registry says so too: definition("regional", ...) owns the office
      clock at `sites.timezone`, not in the section.

  So today a location's weekly business hours would resolve, log
  "operational-hours policy resolved", and then judge every call UNKNOWN. The
  owner's headline sentence - "each location owns its timezone and business
  hours" - is unreachable, and it fails silently rather than erroring.

  All 98 live locations on 181 have a valid IANA timezone in `sites.timezone`
  (91 Asia/Kolkata, 2 America/New_York, and 5 others). The switch already
  JOINs `sites` in this very query. It just never selects the column.

  FIX A: select s.timezone alongside p.settings, and for the
  operational_hours section only, fill in regional.timezone.value when the
  office node does not already carry one. Every other section ignores the key.

DEFECT 2 - THE FIRST OFFICE ROW WOULD CHANGE PEOPLE IT SAYS NOTHING ABOUT
  This is the trap, and it is the same class of regression that stopped P1-9
  from simply deleting its gate.

  _rule_flags() (line 398) defaults `apply` to False when a node carries no
  apply/locked/override boolean, and resolve_policy_node() ignores a node whose
  apply is False. The LEGACY readers do not consult `apply` at all:
  company_recording_policy() (3296) reads automatic.enabled directly, and the
  legacy hours branch ORs the company schedule with the legacy site_hours
  block.

  So the moment ANY office row exists for a location - including one created by
  ticking only "lock", which the live screen allows and saves - the decision
  for that location moves from the flag-blind legacy reader to the flag-strict
  resolver, and every company whose node has no `apply: true` loses its
  setting.

  Measured, not reasoned, against all 83 live tenants on 181 by running the
  REAL extracted functions: 8 tenants go from recording "all" to recording
  "off" on a lock-only office row - mcm_1785312032037, mcm_1787814329776,
  mcm_1788355756574, mcm_1789459816142, mcm_1789460911794, mcm_1789463982955,
  mcm_1789464230809, mcm_1789467766626. It is not only the people at that
  location: lines 5759, 5807 and 5849 call effective_recording_policy() with
  the DID's site and NO user at all, so every queue and IVR call arriving on
  that location's numbers flips too. Recording is where this has legal weight.

  FIX B: when the resolver claims nothing at all - value None for recording,
  {} for hours, which happens if and only if no tier said anything - use the
  exact pre-office answer instead of the resolver's empty one. An office rule
  then changes precisely the calls it speaks about, and nothing else.

WHY THIS PATCH CHANGES NOTHING TODAY, BY CONSTRUCTION
  site_policy_sections holds 0 rows (controls on 181: sites 105, did_numbers
  70, users 4185), so:
    * FIX A's query returns no row, so the injection never runs.
    * FIX B's recording branch is only reachable when node is None, and node is
      None if and only if source == "none", which after the P1-9 gate requires
      an office row to exist.
    * FIX B's hours branch keeps `site_policy_section(...) is None` as the
      condition that selects the legacy block, unchanged.
  Every call on the platform today takes byte-identical branches. This is a
  precondition patch, not a behaviour change. tests/office-tier-activation-test.py
  proves that by running the real functions before and after.

WHAT IS DELIBERATELY NOT TOUCHED
  * display_number_caller_id() (424). Its legacy branch already agrees with the
    resolver when nothing is claimed - both answer "the person's mask, or
    none" - so it needs no net and gets no edit. The test asserts this rather
    than assuming it, across the real company shapes on 181.
  * resolve_policy_node(), effective_policy_node(), _rule_flags(),
    company_recording_policy(), business_hours_state(). No signature changes,
    no new functions, no new queries.
  * The P1-9 narrowed gate at 3377. Untouched.
  * voicemail_pin, transcription and ai_call_monitoring. They are resolved
    outside the dialplan and this patch has nothing to say about them.

WHAT THIS STILL DOES NOT DO
  It does not save an office rule, and it must not. The tier activates on a
  real administrator's first save, from the screen, which is a deliberate act
  and not a migration. Until that happens the office level remains inert, and
  this patch keeps it safe to stop being inert.

USAGE - READ THIS BEFORE RUNNING IT
  patch_office_tier_safe_activation.py [PATH]             dry run. THE DEFAULT.
  patch_office_tier_safe_activation.py [PATH] --apply     writes, with a backup
  patch_office_tier_safe_activation.py [PATH] --rollback  restores the backup

  PATH defaults to /opt/fs-xml-api-1.2.5/dialplan_service.py on 181.

  Doing nothing is the default because of board row P0-21: five scripts in this
  exact directory apply on sight, and one of them restarted the live call path
  when a dry run was intended. Nothing here writes without --apply.

  This script NEVER restarts fs-xml-api. Writing the file is not deploying it.
  The running process keeps its old code in memory until somebody restarts it
  deliberately, with the owner's approval. That is a separate decision and it
  belongs to the owner's developer.
"""
import hashlib
import os
import py_compile
import shutil
import sys
import tempfile

DEFAULT_PATH = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
MARKER = "MCM_OFFICE_TIER_SAFE_ACTIVATION"
BACKUP_SUFFIX = ".bak-office-tier-safe-activation"

# The file this patch was written against: 104.194.8.181,
# /opt/fs-xml-api-1.2.5/dialplan_service.py, mtime 2026-09-20 06:08:29,
# 6755 lines, md5 390acb4386a1696ad8fb7ade24bd4449 - the P1-9 build that is
# running as pid 3104258 since 2026-09-20 06:10:37 UTC.
EXPECTED_MD5 = "390acb4386a1696ad8fb7ade24bd4449"

# ---------------------------------------------------------------- FIX A ----

ANCHOR_CLOCK = '''            cur.execute("""
                SELECT p.settings
                FROM site_policy_sections p
                JOIN sites s ON s.uuid = p.site_uuid
                            AND s.company_uuid = p.company_uuid
                            AND s.deleted_at IS NULL
                WHERE p.company_uuid = %s AND p.site_uuid = %s AND p.section = %s
                LIMIT 1
            """, (company_uuid, site_uuid, section))
            row = cur.fetchone() or {}
        if row.get("settings") is not None:
            parsed = _as_object(row.get("settings"))
            value = parsed if isinstance(parsed, (dict, list)) else None
'''

REPLACEMENT_CLOCK = '''            cur.execute("""
                SELECT p.settings, s.timezone
                FROM site_policy_sections p
                JOIN sites s ON s.uuid = p.site_uuid
                            AND s.company_uuid = p.company_uuid
                            AND s.deleted_at IS NULL
                WHERE p.company_uuid = %s AND p.site_uuid = %s AND p.section = %s
                LIMIT 1
            """, (company_uuid, site_uuid, section))
            row = cur.fetchone() or {}
        if row.get("settings") is not None:
            parsed = _as_object(row.get("settings"))
            value = parsed if isinstance(parsed, (dict, list)) else None
            # MCM_OFFICE_TIER_SAFE_ACTIVATION (20 Sep 2026) - the office clock.
            # business_hours_state() reads its timezone from inside the hours
            # node, and an office hours node can never carry one: the API
            # contract rejects `regional` and the screen strips it, because the
            # location record owns the clock. Without this, a location's weekly
            # schedule resolves and then judges every call "unknown", which
            # never diverts - the office hours would be saved, logged and
            # ignored. The timezone comes from the same `sites` row this query
            # already joins. A node that carries its own regional block keeps
            # it, and every other section ignores the key.
            if section == "operational_hours" and isinstance(value, dict):
                tz_name = str(row.get("timezone") or "").strip()
                existing = _as_object(_as_object(value.get("regional")).get("timezone")).get("value")
                if tz_name and not existing:
                    value = dict(value)
                    value["regional"] = {"timezone": {"value": tz_name}}
'''

# ---------------------------------------------------------------- FIX B1 ---

ANCHOR_RECORDING = '''        mode = _recording_mode(node) if node is not None else "off"
'''

REPLACEMENT_RECORDING = '''        # MCM_OFFICE_TIER_SAFE_ACTIVATION (20 Sep 2026) - no silent change.
        # node is None exactly when resolve_policy_node() found no tier willing
        # to claim a value: source == "none". After the P1-9 gate that can only
        # happen once an office row exists for this location. Answering "off"
        # there would let the FIRST office row - including a lock-only one,
        # which the live screen saves - stop recording for 8 of the 83 tenants
        # on this box, whose company node has automatic.enabled true and no
        # `apply` boolean. It would hit queue and IVR calls too, because lines
        # 5759/5807/5849 resolve with the DID's site and no user at all.
        # An office rule must change the calls it speaks about, and no others,
        # so when it says nothing the answer is the pre-office one.
        mode = _recording_mode(node) if node is not None else company_recording_policy(db_name)
'''

# ---------------------------------------------------------------- FIX B2 ---

ANCHOR_HOURS = '''    try:
        if site_policy_section(company_uuid, policy_site, "operational_hours") is None:
            # Exact pre-central behaviour for every office that has not saved
            # this new section yet: company and legacy location schedules each
            # close independently.
            company_closed = business_hours_state(company_operational_hours(db_name)) == OPERATIONAL_HOURS_CLOSED
            site_closed = business_hours_state(
                site_operational_hours(db_name, did_row.get("site_uuid"))) == OPERATIONAL_HOURS_CLOSED
            policy_closed = company_closed or site_closed
            policy_closed_sources = [name for name, shut in (
                ("company", company_closed), ("location", site_closed)) if shut]
        else:
            policy_hours = effective_operational_hours(
                db_name, company_uuid, policy_site, extension=policy_extension)
            policy_closed = business_hours_state(policy_hours) == OPERATIONAL_HOURS_CLOSED
            if policy_closed:
                policy_closed_sources = ["resolved company/office/user policy"]
'''

REPLACEMENT_HOURS = '''    try:
        # MCM_OFFICE_TIER_SAFE_ACTIVATION (20 Sep 2026) - no silent change.
        # An empty resolved policy means no tier - company, office or person -
        # claimed a schedule, and a company node with no apply/locked/override
        # boolean resolves that way. Without the fall-through below, the FIRST
        # office hours row saved for a location would drop that location's
        # company schedule AND its legacy site_hours block in the same instant,
        # and a company that shuts at night would start ringing empty desks.
        # The condition selecting the legacy block is unchanged for every
        # location that has no office row, which today is all 98 of them.
        policy_hours = {}
        if site_policy_section(company_uuid, policy_site, "operational_hours") is not None:
            policy_hours = effective_operational_hours(
                db_name, company_uuid, policy_site, extension=policy_extension)
        if not policy_hours:
            # Exact pre-central behaviour for every office that has not saved
            # this new section yet: company and legacy location schedules each
            # close independently.
            company_closed = business_hours_state(company_operational_hours(db_name)) == OPERATIONAL_HOURS_CLOSED
            site_closed = business_hours_state(
                site_operational_hours(db_name, did_row.get("site_uuid"))) == OPERATIONAL_HOURS_CLOSED
            policy_closed = company_closed or site_closed
            policy_closed_sources = [name for name, shut in (
                ("company", company_closed), ("location", site_closed)) if shut]
        else:
            policy_closed = business_hours_state(policy_hours) == OPERATIONAL_HOURS_CLOSED
            if policy_closed:
                policy_closed_sources = ["resolved company/office/user policy"]
'''

EDITS = [
    ("FIX A  office clock into the hours node", ANCHOR_CLOCK, REPLACEMENT_CLOCK),
    ("FIX B1 recording keeps its pre-office answer", ANCHOR_RECORDING, REPLACEMENT_RECORDING),
    ("FIX B2 hours keep their pre-office answer", ANCHOR_HOURS, REPLACEMENT_HOURS),
]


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

    source = read(path)

    # Idempotence, before anything else.
    if MARKER in source:
        print("  ALREADY APPLIED - marker %s found. Nothing written, md5 unchanged." % MARKER)
        return 0

    if current_md5 != EXPECTED_MD5:
        print("  NOTE: this file is not the md5 this patch was written against")
        print("        (%s). The anchors below decide, not this note." % EXPECTED_MD5)

    # Anchors: each exactly once, or nothing happens.
    patched = source
    for label, anchor, replacement in EDITS:
        found = patched.count(anchor)
        if found != 1:
            print("  ABORT: %s - expected its anchor exactly once, found %d." % (label, found))
            print("  The live file has drifted from the version this patch was written")
            print("  against (md5 %s). Re-derive it; do not force." % EXPECTED_MD5)
            return 1
        patched = patched.replace(anchor, replacement)
        print("  anchor      %s - found exactly once, replaced" % label)

    # Assert the result, rather than trusting the replacements.
    if patched == source:
        print("  ABORT: the replacements changed nothing.")
        return 1
    checks = [
        (patched.count(MARKER) == 3,
         "the marker appears exactly three times, once per edit"),
        ("SELECT p.settings, s.timezone" in patched,
         "the office query now selects the location's timezone"),
        (patched.count('value["regional"] = {"timezone": {"value": tz_name}}') == 1,
         "the office clock is injected exactly once"),
        ('mode = _recording_mode(node) if node is not None else company_recording_policy(db_name)' in patched,
         "recording falls back to its pre-office answer"),
        ('mode = _recording_mode(node) if node is not None else "off"' not in patched,
         "the silent recording-off answer is gone"),
        (patched.count('if site_policy_section(company_uuid, policy_site, "operational_hours") is not None:') == 1,
         "the hours gate is inverted exactly once"),
        ("if user_node is None and site_policy_section(" in patched,
         "the P1-9 narrowed recording gate is still intact"),
        (patched.count("def resolve_policy_node(company_node, office_node, user_node):") == 1,
         "resolve_policy_node is untouched"),
        (patched.count("def _rule_flags(node):") == 1,
         "_rule_flags is untouched"),
        (patched.count("def display_number_caller_id(") == 1
         and 'chosen = _masking_of(effective) if effective is not None else None' in patched,
         "display_number_caller_id is untouched"),
    ]
    for ok, what in checks:
        if not ok:
            print("  ABORT: %s - FAILED." % what)
            return 1
    print("  result      %d assertions on the patched text all hold" % len(checks))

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
