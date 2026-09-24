#!/usr/bin/env python3
"""C4, switch half: make the office level of opening hours actually decide.

Target (the live router on 181):
    /opt/fs-xml-api-1.2.5/dialplan_service.py
    md5 390acb4386a1696ad8fb7ade24bd4449 at the time this was written

What is wrong today
-------------------
1. `effective_operational_hours()` sits behind a staged-rollout gate that asks
   `site_policy_section(...) is None` first. `site_policy_sections` has 0 rows
   on 181, so that gate is taken on every call and the resolver has never run:
   `operational-hours policy resolved` is 0 over 282,749 journal lines while
   `voicemail light answered` in the same journal is 130,018.
2. Even once a row exists the office schedule cannot close a call, because
   `business_hours_state()` needs `regional.timezone.value` and the office
   policy contract in default-api deliberately refuses a `regional` key
   (policyRegistry.js: "the office clock belongs to sites.timezone"). A weekly
   office schedule therefore resolves to UNKNOWN for ever, and UNKNOWN never
   diverts. The schedule and the clock are stored in two places and nothing
   joined them.

What this changes
-----------------
* Adds `site_timezone()`, which reads `sites.timezone` (populated on 98 of 98
  live sites on 181) and caches it like every other call-path lookup.
* `effective_operational_hours()` fills in the office clock when the resolved
  node carries none, and can return its source.
* The gate becomes: resolve on EVERY call, so the decision is said out loud,
  but only let the resolved answer override the legacy one when it came from
  the OFFICE. A person's own hours keep their existing, working route through
  `person_call_plan` (35 live "personal hours closed" events), and a company
  with no office row keeps the exact legacy OR of company and location hours.

Blast radius, stated plainly: for the 98 offices that have no policy row the
open/closed decision is byte-identical to today. The only new outcome is for an
office whose admin has saved an `operational_hours` row AND turned "Apply the
office value" on. Today that is zero offices.

Usage
-----
    python3 patch_office_hours_resolved.py [DIALPLAN_PATH]            # --check, writes nothing
    python3 patch_office_hours_resolved.py [DIALPLAN_PATH] --apply
    python3 patch_office_hours_resolved.py [DIALPLAN_PATH] --rollback
"""
import hashlib
import io
import os
import py_compile
import shutil
import sys
import tempfile
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
BACKUP_TAG = "bak-officehours-c4"
APPLIED_MARKER = "MCM_C4_OFFICE_HOURS"

# D10. The bytes this patch may be applied to. C4 goes on FIRST, so the file it
# expects is an UNPATCHED live dialplan. Two are known, and both are named
# rather than one being quietly replaced:
#   390acb43...  the rescue manifest's copy (181, 20 Sep 06:08:29)
#   22be9170...  181 on 21 Sep 2026 at 14:02:59, 310,231 bytes -- the live bytes
#                after another session's transfer/voicemail-email patches. Read
#                read-only from 181 and replayed locally; C4 --apply produces
#                871cb888..., which is what C13 now expects.
# Anything else has drifted since and is refused (exit 3) rather than edited
# unread. RE-CUT THIS ON DEPLOY DAY: see scripts/recut-pins-for-deploy-day.md.
EXPECTED_MD5S = (
    "390acb4386a1696ad8fb7ade24bd4449",
    "22be917025c0fb7b5d84f815a3f76630",
)
EXIT_WRONG_TARGET = 3

# --- edit 1: the office clock reader, inserted above site_operational_hours ---
OLD_1 = '''# site_hours: a location's own opening hours (Company > Locations > management).
_site_hours_cache = {}
_site_hours_time = {}
'''

NEW_1 = '''# MCM_C4_OFFICE_HOURS: the office's own clock. The office policy contract in
# default-api refuses a `regional` key on purpose, so the schedule lives in
# site_policy_sections and the timezone lives on the sites row. Nothing joined
# them, which left every weekly office schedule permanently "unknown".
_site_tz_cache = {}
_site_tz_time = {}


def site_timezone(site_uuid):
    """The IANA zone saved on the location record, or "" if it has none."""
    site_uuid = str(site_uuid or "").strip()
    if not site_uuid:
        return ""
    now = time.time()
    if site_uuid in _site_tz_cache and (now - _site_tz_time.get(site_uuid, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _site_tz_cache[site_uuid]
    zone = ""
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("SELECT timezone FROM sites WHERE uuid = %s AND deleted_at IS NULL LIMIT 1",
                        (site_uuid,))
            row = cur.fetchone() or {}
        zone = str(row.get("timezone") or "").strip()
    except Exception as e:
        log("error", "office clock lookup failed, treating as unknown: %s" % e, site=site_uuid)
        return ""
    _site_tz_cache[site_uuid] = zone
    _site_tz_time[site_uuid] = now
    return zone


# site_hours: a location's own opening hours (Company > Locations > management).
_site_hours_cache = {}
_site_hours_time = {}
'''

# --- edit 2: the resolver gains the office clock and can report its source ---
OLD_2 = '''    try:
        user = user_policy_record(company_uuid, user_uuid=user_uuid, extension=extension)
        resolved_site = site_uuid or (user.get("site_uuid") if user else None)
        user_node = _as_object(user.get("settings")).get("operational_hours") if user else None
        node, source, locked_by = effective_policy_node(
            db_name, company_uuid, resolved_site, "operational_hours", user_node)
        hours = dict(node) if isinstance(node, dict) else {}
        log("info", "operational-hours policy resolved", company=company_uuid,
            site=resolved_site, user=(user or {}).get("uuid"), source=source,
            locked_by=locked_by)
    except Exception as e:
        log("error", "effective opening hours failed, treating as unknown: %s" % e,
            company=company_uuid, site=site_uuid)
        return {}
    _effective_hours_cache[key] = hours
    _effective_hours_time[key] = now
    return hours'''

NEW_2 = '''    try:
        user = user_policy_record(company_uuid, user_uuid=user_uuid, extension=extension)
        resolved_site = site_uuid or (user.get("site_uuid") if user else None)
        user_node = _as_object(user.get("settings")).get("operational_hours") if user else None
        node, source, locked_by = effective_policy_node(
            db_name, company_uuid, resolved_site, "operational_hours", user_node)
        hours = dict(node) if isinstance(node, dict) else {}
        # MCM_C4_OFFICE_HOURS: join the schedule to the office clock. Without
        # this a weekly office schedule answers "unknown" for ever and never
        # diverts a single call.
        if hours and not _as_object(_as_object(hours.get("regional")).get("timezone")).get("value"):
            zone = site_timezone(resolved_site)
            if zone:
                hours["regional"] = {"timezone": {"value": zone, "label": zone}}
        log("info", "operational-hours policy resolved", company=company_uuid,
            site=resolved_site, user=(user or {}).get("uuid"), source=source,
            locked_by=locked_by)
    except Exception as e:
        log("error", "effective opening hours failed, treating as unknown: %s" % e,
            company=company_uuid, site=site_uuid)
        return ({}, "none") if with_source else {}
    _effective_hours_cache[key] = (hours, source)
    _effective_hours_time[key] = now
    return (hours, source) if with_source else hours'''

OLD_2B = '''def effective_operational_hours(db_name, company_uuid, site_uuid=None,
                                user_uuid=None, extension=None):'''
NEW_2B = '''def effective_operational_hours(db_name, company_uuid, site_uuid=None,
                                user_uuid=None, extension=None, with_source=False):'''

OLD_2C = '''    if key in _effective_hours_cache and (now - _effective_hours_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _effective_hours_cache[key]
    try:
        user = user_policy_record(company_uuid, user_uuid=user_uuid, extension=extension)
        resolved_site = site_uuid or (user.get("site_uuid") if user else None)'''
NEW_2C = '''    if key in _effective_hours_cache and (now - _effective_hours_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        cached_hours, cached_source = _effective_hours_cache[key]
        return (cached_hours, cached_source) if with_source else cached_hours
    try:
        user = user_policy_record(company_uuid, user_uuid=user_uuid, extension=extension)
        resolved_site = site_uuid or (user.get("site_uuid") if user else None)'''

# --- edit 3: the gate. Resolve every call; let only the office override. ---
OLD_3 = '''    try:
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
    except Exception as e:'''

NEW_3 = '''    try:
        # MCM_C4_OFFICE_HOURS: the legacy decision is computed first and stays
        # the answer for every office that has saved no policy row - which is
        # all 98 of them on 181 today - so this change is invisible until an
        # admin turns an office rule on.
        company_closed = business_hours_state(company_operational_hours(db_name)) == OPERATIONAL_HOURS_CLOSED
        site_closed = business_hours_state(
            site_operational_hours(db_name, did_row.get("site_uuid"))) == OPERATIONAL_HOURS_CLOSED
        policy_closed = company_closed or site_closed
        policy_closed_sources = [name for name, shut in (
            ("company", company_closed), ("location", site_closed)) if shut]
        # Resolve company -> office -> user on EVERY call, so the office level
        # is read and the decision is logged rather than skipped in silence.
        policy_hours, policy_source = effective_operational_hours(
            db_name, company_uuid, policy_site, extension=policy_extension,
            with_source=True)
        # Most specific wins, but only for the level this gate was holding shut.
        # A person's own hours already divert further down, in person_call_plan,
        # and taking them here as well would beat their own closed-hours answer
        # with the number's.
        if policy_source == "office":
            office_state = business_hours_state(policy_hours)
            if office_state != OPERATIONAL_HOURS_UNKNOWN:
                policy_closed = office_state == OPERATIONAL_HOURS_CLOSED
                policy_closed_sources = ["office"] if policy_closed else []
        log("info", "routing-config resolved", object="office:%s" % (policy_site or ""),
            state=("closed" if policy_closed else "open"),
            reason=("hours" if policy_source == "office" else "legacy"),
            did=dest, source=policy_source)
    except Exception as e:'''

EDITS = [(OLD_2B, NEW_2B), (OLD_2C, NEW_2C), (OLD_1, NEW_1), (OLD_2, NEW_2), (OLD_3, NEW_3)]


def md5_of(path):
    with io.open(path, "rb") as fh:
        return hashlib.md5(fh.read()).hexdigest()


def md5_of_text(text):
    return hashlib.md5(text.encode("utf-8")).hexdigest()


def patched_text(original):
    """The patched source, or SystemExit naming the anchor that moved. Only
    used by rollback()'s CA-Q13 live-file check, to predict the md5 --apply
    would have produced from a given (backup) source -- the same 5 edits
    main() applies, factored out so rollback need not duplicate them."""
    out = original
    for old, new in EDITS:
        if out.count(old) != 1:
            raise SystemExit("REFUSING: anchor mismatch computing the expected live md5.")
        out = out.replace(old, new, 1)
    return out


def compile_quietly(path):
    """py_compile with the .pyc sent to a temp directory.

    D11. The default writes `__pycache__/<name>.pyc` next to the file, so a
    `--check` that reported "nothing written" was writing a 300 KB artefact
    into /opt/fs-xml-api-1.2.5 on the live switch host."""
    previous = os.environ.get("PYTHONDONTWRITEBYTECODE")
    os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
    try:
        with tempfile.TemporaryDirectory(prefix="c4-compile-") as scratch:
            py_compile.compile(path, cfile=os.path.join(scratch, "candidate.pyc"),
                               doraise=True)
    finally:
        if previous is None:
            os.environ.pop("PYTHONDONTWRITEBYTECODE", None)
        else:
            os.environ["PYTHONDONTWRITEBYTECODE"] = previous


def accepted_md5s(argv):
    """The md5s this run may write to. `--accept-md5 <hex>` lets an operator who
    has read a drifted file authorise it by naming its hash."""
    extra = []
    for index, arg in enumerate(argv):
        if arg == "--accept-md5" and index + 1 < len(argv):
            extra.append(argv[index + 1].strip().lower())
        elif arg.startswith("--accept-md5="):
            extra.append(arg.split("=", 1)[1].strip().lower())
    return tuple(EXPECTED_MD5S) + tuple(extra)


# Flags that take a separate value. Their value is NOT a positional argument.
VALUE_FLAGS = ("--accept-md5",)


def positional_args(argv):
    """The non-flag arguments, with every value-taking flag's value consumed.

    Stripping only the `--flags` made `--accept-md5 <hex> <file>` read the HEX
    as the target and abort with "not found". Flags may now come in any order.
    """
    out = []
    skip = False
    for index, arg in enumerate(argv):
        if skip:
            skip = False
            continue
        if arg in VALUE_FLAGS:
            skip = index + 1 < len(argv)
            continue
        if arg.startswith("--"):
            continue
        out.append(arg)
    return out


def require_known_target(target, argv):
    """D10. Refuse a file this patch was not written for, by its bytes."""
    actual = md5_of(target)
    allowed = accepted_md5s(argv)
    if actual in allowed:
        return actual
    sys.stderr.write(
        "ABORT: %s is not the file this patch was written for.\n"
        "  its md5   %s\n"
        "  expected  %s\n"
        "  The live dialplan has drifted since this patch was written. Read the\n"
        "  file, then re-run with --accept-md5 %s if the difference is understood.\n"
        % (target, actual, ", ".join(allowed), actual))
    raise SystemExit(EXIT_WRONG_TARGET)


def newest_backup(target):
    folder = os.path.dirname(os.path.abspath(target)) or "."
    base = os.path.basename(target) + "." + BACKUP_TAG + "-"
    names = sorted(n for n in os.listdir(folder) if n.startswith(base))
    return os.path.join(folder, names[-1]) if names else None


def rollback(target, argv):
    backup = newest_backup(target)
    if not backup:
        raise SystemExit("ABORT: no backup written by this patcher was found beside %s" % target)
    allowed = accepted_md5s(argv)
    # D12. Check the BACKUP before trusting it. The old code only proved
    # "restored == newest backup", which holds even when the backup is itself a
    # wrong or already-patched file, and the README claimed more than that.
    backup_md5 = md5_of(backup)
    if backup_md5 not in allowed:
        sys.stderr.write(
            "ABORT: the backup is not the file this patch was written for.\n"
            "  backup    %s\n  its md5   %s\n  expected  %s\n"
            "  Restoring it would put bytes nobody has checked onto the switch.\n"
            % (backup, backup_md5, ", ".join(allowed)))
        raise SystemExit(EXIT_WRONG_TARGET)

    # CA-Q13: the LIVE file must still be what this patcher left behind. A
    # foreign edit made after --apply is refused, never silently overwritten;
    # --accept-md5 naming the live md5 is the deliberate override.
    live_md5 = md5_of(target)
    if live_md5 == backup_md5:
        print("already rolled back: the live file is the backup (md5 %s). Nothing written." % live_md5)
        return
    accept_extra = tuple(md5 for md5 in allowed if md5 not in EXPECTED_MD5S)
    try:
        with io.open(backup, "r", encoding="utf-8") as fh:
            expected_live = md5_of_text(patched_text(fh.read()))
    except SystemExit:
        expected_live = None
    if live_md5 != expected_live and live_md5 not in accept_extra:
        sys.stderr.write(
            "ABORT: the live file is %s, not the %s this patch produced from that backup.\n"
            "  Something else changed it after --apply; rolling back now would destroy that\n"
            "  change. Read the file, then re-run with --accept-md5 %s if the difference is\n"
            "  understood.\n" % (live_md5, expected_live, live_md5))
        raise SystemExit(EXIT_WRONG_TARGET)

    before = live_md5
    shutil.copy2(backup, target)
    after = md5_of(target)
    with io.open(target, "r", encoding="utf-8") as fh:
        src = fh.read()
    if APPLIED_MARKER in src:
        raise SystemExit("ABORT: the restored file still carries the marker")
    if after != backup_md5:
        raise SystemExit("ABORT: the restored file does not match the backup")
    if after not in allowed:
        raise SystemExit("ABORT: the restored file md5 %s is not a known-good one (%s)"
                         % (after, ", ".join(allowed)))
    print("rolled back from %s" % backup)
    print("  md5 before %s -> after %s" % (before, after))
    print("  the backup's own md5 %s is a known-good one" % backup_md5)
    print("  marker absent, py_compile:", end=" ")
    compile_quietly(target)
    print("ok")
    print("restart fs-xml-api so the running process picks it up.")


def main():
    argv = sys.argv[1:]
    apply_it = "--apply" in argv
    roll = "--rollback" in argv
    args = positional_args(argv)
    target = args[0] if args else DEFAULT_TARGET
    if not os.path.isfile(target):
        raise SystemExit("ABORT: not found: %s" % target)
    if roll:
        return rollback(target, argv)

    with io.open(target, "r", encoding="utf-8") as fh:
        src = fh.read()

    # Refuse a file this patch was not written for.
    if "def effective_operational_hours(" not in src or "OPERATIONAL_HOURS_UNKNOWN" not in src:
        raise SystemExit("ABORT: %s is not the dialplan this patch was written for" % target)
    if APPLIED_MARKER in src:
        print("ALREADY APPLIED, no-op. md5 %s" % md5_of(target))
        return

    require_known_target(target, argv)

    out = src
    for old, new in EDITS:
        found = out.count(old)
        if found != 1:
            raise SystemExit("ABORT: expected exactly one match for an anchor, found %d\n%s"
                             % (found, old.splitlines()[0]))
        out = out.replace(old, new, 1)
    if APPLIED_MARKER not in out:
        raise SystemExit("ABORT: result did not contain the expected marker")

    with tempfile.TemporaryDirectory(prefix="c4-candidate-") as scratch:
        candidate = os.path.join(scratch, "dialplan_candidate.py")
        with io.open(candidate, "w", encoding="utf-8") as fh:
            fh.write(out)
        compile_quietly(candidate)

    if not apply_it:
        print("CHECK OK (nothing written). 5 anchors matched, the result compiles.")
        print("  target md5 %s (a known-good one)" % md5_of(target))
        print("  run again with --apply to write it.")
        return

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.%s-%s" % (target, BACKUP_TAG, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        compile_quietly(target)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\\n%s" % exc)
    print("APPLIED. backup: %s (md5 %s)" % (backup, md5_of(backup)))
    print("  new md5 %s" % md5_of(target))
    print("restart fs-xml-api, then place the two calls in the README.")


if __name__ == "__main__":
    main()
