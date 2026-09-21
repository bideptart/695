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
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
BACKUP_TAG = "bak-officehours-c4"
APPLIED_MARKER = "MCM_C4_OFFICE_HOURS"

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


def newest_backup(target):
    folder = os.path.dirname(os.path.abspath(target)) or "."
    base = os.path.basename(target) + "." + BACKUP_TAG + "-"
    names = sorted(n for n in os.listdir(folder) if n.startswith(base))
    return os.path.join(folder, names[-1]) if names else None


def rollback(target):
    backup = newest_backup(target)
    if not backup:
        raise SystemExit("ABORT: no backup written by this patcher was found beside %s" % target)
    before = md5_of(target)
    shutil.copy2(backup, target)
    after = md5_of(target)
    with io.open(target, "r", encoding="utf-8") as fh:
        src = fh.read()
    if APPLIED_MARKER in src:
        raise SystemExit("ABORT: the restored file still carries the marker")
    if after != md5_of(backup):
        raise SystemExit("ABORT: the restored file does not match the backup")
    print("rolled back from %s" % backup)
    print("  md5 before %s -> after %s (backup %s)" % (before, after, md5_of(backup)))
    print("  marker absent, py_compile:", end=" ")
    py_compile.compile(target, doraise=True)
    print("ok")
    print("restart fs-xml-api so the running process picks it up.")


def main():
    argv = sys.argv[1:]
    apply_it = "--apply" in argv
    roll = "--rollback" in argv
    args = [a for a in argv if not a.startswith("--")]
    target = args[0] if args else DEFAULT_TARGET
    if not os.path.isfile(target):
        raise SystemExit("ABORT: not found: %s" % target)
    if roll:
        return rollback(target)

    with io.open(target, "r", encoding="utf-8") as fh:
        src = fh.read()

    # Refuse a file this patch was not written for.
    if "def effective_operational_hours(" not in src or "OPERATIONAL_HOURS_UNKNOWN" not in src:
        raise SystemExit("ABORT: %s is not the dialplan this patch was written for" % target)
    if APPLIED_MARKER in src:
        print("ALREADY APPLIED, no-op. md5 %s" % md5_of(target))
        return

    out = src
    for old, new in EDITS:
        found = out.count(old)
        if found != 1:
            raise SystemExit("ABORT: expected exactly one match for an anchor, found %d\n%s"
                             % (found, old.splitlines()[0]))
        out = out.replace(old, new, 1)
    if APPLIED_MARKER not in out:
        raise SystemExit("ABORT: result did not contain the expected marker")

    candidate = target + ".candidate-c4"
    with io.open(candidate, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(candidate, doraise=True)
    finally:
        os.remove(candidate)

    if not apply_it:
        print("CHECK OK (nothing written). 5 anchors matched, the result compiles.")
        print("  target md5 %s" % md5_of(target))
        print("  run again with --apply to write it.")
        return

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.%s-%s" % (target, BACKUP_TAG, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\\n%s" % exc)
    print("APPLIED. backup: %s (md5 %s)" % (backup, md5_of(backup)))
    print("  new md5 %s" % md5_of(target))
    print("restart fs-xml-api, then place the two calls in the README.")


if __name__ == "__main__":
    main()
