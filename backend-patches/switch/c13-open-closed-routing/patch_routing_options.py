#!/usr/bin/env python3
"""C13, generator half: make a real call take the closed configuration.

Target (the live router on 181):
    /opt/fs-xml-api-1.2.5/dialplan_service.py
    md5 390acb4386a1696ad8fb7ade24bd4449 at the time this was written

It also installs `routing_options.py` beside it, which is the already-tested
resolver in this same directory. `--rollback` removes that module again.

What it adds
------------
One decision, placed before every terminal route-type branch, so all five route
types a number can carry - EXTENSION, DEPARTMENT, QUEUE, IVR, PHONE - are
governed by the same rule rather than five copies of it:

* the object the call is heading into is found (a group, a queue, or the office
  that owns the number);
* its hours and holiday list decide `open` or `closed`, using
  `business_hours_state`, which already owns every clock rule in this file;
* the matching half of its `routing_options` supplies the first action, the
  operators and the fallback;
* one line is logged per decision:
  `routing-config resolved object=<type>:<id> state=open|closed reason=hours|holiday`.

A configuration whose first action rings several operators routes to a new
`OPERATORS` branch, which reuses `department_bridge_target` so the ring
strategy, the desk phones and the browser phones behave exactly as a group's do.

**A fallback is never silence.** When the configuration in force names no
fallback, the caller lands in that object's OWN mailbox - the group's extension,
the queue's extension, or the extension the number points at.

Backward compatibility, which is the whole point
------------------------------------------------
`read_routing_options()` returns None for anything absent, empty or malformed,
and this patch then changes nothing at all: `route_type` and `route_value` are
left exactly as the existing code set them, no log line is written, and the
generated XML is byte-identical. On 181 today that is every object on the
platform - 43 ring groups, 193 queues and 98 offices all have zero
`routing_options` - so applying this patch changes no call until an admin fills
one in.

AI-routed numbers are not covered: the `AI` branch returns before this decision.
One of 47 live numbers is AI-routed.

Usage
-----
    python3 patch_routing_options.py [DIALPLAN_PATH]            # --check, writes nothing
    python3 patch_routing_options.py [DIALPLAN_PATH] --apply
    python3 patch_routing_options.py [DIALPLAN_PATH] --rollback
"""
import hashlib
import io
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
BACKUP_TAG = "bak-c13routing"
APPLIED_MARKER = "MCM_C13_ROUTING_OPTIONS"
MODULE_NAME = "routing_options.py"

# --- edit 1: the resolver this file will use -------------------------------
OLD_1 = '''from queue_media import queue_audio_actions, queue_closed_route, fetch_greeting, safe_name'''
NEW_1 = '''from queue_media import queue_audio_actions, queue_closed_route, fetch_greeting, safe_name
# MCM_C13_ROUTING_OPTIONS: open and closed as two routing configurations.
from routing_options import read_routing_options, resolve_routing'''

# --- edit 2: the readers and the decision ----------------------------------
OLD_2 = '''def build_inbound_dialplan(params, did_row, domain, transfer=False):'''

NEW_2 = '''_c13_cache = {}
_c13_cache_time = {}


def c13_group_options(db_name, group_uuid):
    """A group's own hours and its two configurations, or ({}, None).

    Read straight off `ring_groups.forward_call_actions` rather than through
    department_record, because that function deliberately returns only the four
    fields the ring itself needs and adding to it would change what every other
    caller sees."""
    if not db_name or not group_uuid:
        return {}, None
    key = ("group", str(db_name), str(group_uuid))
    now = time.time()
    if key in _c13_cache and (now - _c13_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _c13_cache[key]
    value = ({}, None)
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("SELECT forward_call_actions FROM `%s`.ring_groups WHERE uuid = %%s LIMIT 1"
                        % db_name, (group_uuid,))
            row = cur.fetchone() or {}
        settings = _as_object(row.get("forward_call_actions"))
        value = (_as_object(settings.get("operational_hours")),
                 read_routing_options(settings.get("routing_options")))
    except Exception as e:
        log("error", "group routing options lookup failed, routing as today: %s" % e,
            group=group_uuid)
        return {}, None
    _c13_cache[key] = value
    _c13_cache_time[key] = now
    return value


def c13_queue_options(queue_id):
    """A queue's own hours and its two configurations, or ({}, None).

    queue_record() selects a fixed projection that does not include
    routing_options, so this reads the one extra field itself."""
    key = ("queue", str(queue_id or ""))
    if not queue_id:
        return {}, None
    now = time.time()
    if key in _c13_cache and (now - _c13_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _c13_cache[key]
    value = ({}, None)
    try:
        from queue_media import _queues_collection
        from bson import ObjectId
        collection = _queues_collection()
        if collection is None:
            return {}, None
        record = collection.find_one(
            {"_id": ObjectId(str(queue_id))},
            {"settings.operational_hours": 1, "settings.routing_options": 1}) or {}
        settings = _as_object(record.get("settings"))
        value = (_as_object(settings.get("operational_hours")),
                 read_routing_options(settings.get("routing_options")))
    except Exception as e:
        log("error", "queue routing options lookup failed, routing as today: %s" % e,
            queue=queue_id)
        return {}, None
    _c13_cache[key] = value
    _c13_cache_time[key] = now
    return value


def c13_holiday_today(hours):
    """The holiday covering today on this object's own clock, or None."""
    settings = _as_object(hours)
    tz_name = str(_as_object(_as_object(settings.get("regional")).get("timezone")).get("value") or "").strip()
    tz = None
    if tz_name and ZoneInfo is not None:
        try:
            tz = ZoneInfo(tz_name)
        except Exception:
            tz = None
    today = datetime.datetime.now(datetime.timezone.utc).astimezone(
        tz or datetime.timezone.utc).date()
    exact, yearly, _hours_by_day = _holiday_dates(settings.get("holidays"))
    if today in exact or (today.month, today.day) in yearly:
        return {"date": today.isoformat()}
    return None


def c13_sites_default_column():
    """Which column on `sites` marks the company's default office, or "".

    Read from information_schema rather than assumed, because the column that
    carries this flag is being introduced by another lane. A column that is not
    there yet means "no default office", not an error."""
    key = ("sites-default-column",)
    now = time.time()
    if key in _c13_cache and (now - _c13_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _c13_cache[key]
    column = ""
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT column_name FROM information_schema.columns
                 WHERE table_schema = DATABASE() AND table_name = 'sites'
                   AND column_name IN ('is_default_office', 'default_office', 'is_default')
                 ORDER BY FIELD(column_name, 'is_default_office', 'default_office', 'is_default')
                 LIMIT 1
            """)
            row = cur.fetchone() or {}
        column = str(row.get("column_name") or row.get("COLUMN_NAME") or "").strip()
    except Exception as e:
        log("error", "default-office column lookup failed, treating as absent: %s" % e)
        return ""
    _c13_cache[key] = column
    _c13_cache_time[key] = now
    return column


def c13_default_site(company_uuid):
    """The company's default office, or "". Empty whenever anything is unclear."""
    if not company_uuid:
        return ""
    column = c13_sites_default_column()
    if not column:
        return ""
    key = ("default-site", str(company_uuid), column)
    now = time.time()
    if key in _c13_cache and (now - _c13_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _c13_cache[key]
    site = ""
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute(
                "SELECT uuid FROM sites WHERE company_uuid = %%s AND deleted_at IS NULL "
                "AND `%s` IN ('1', 1, 'true', 'TRUE', 'yes', 'YES') LIMIT 1" % column,
                (company_uuid,))
            row = cur.fetchone() or {}
        site = str(row.get("uuid") or "").strip()
    except Exception as e:
        log("error", "default office lookup failed, treating as none: %s" % e, company=company_uuid)
        return ""
    _c13_cache[key] = site
    _c13_cache_time[key] = now
    return site


def c13_office_options(db_name, company_uuid, site_uuid, extension=None):
    """One office's hours and its two configurations, or ({}, None)."""
    office = site_policy_section(company_uuid, site_uuid, "operational_hours")
    options = read_routing_options(_as_object(office).get("routing_options")) if office else None
    if options is None:
        return {}, None
    hours = effective_operational_hours(db_name, company_uuid, site_uuid, extension=extension)
    if isinstance(hours, tuple):
        hours = hours[0]
    return hours, options


def c13_unowned_office(db_name, company_uuid, site_uuid, dest):
    """For a number with no destination: its office, then the company's default
    office, then nothing at all.

    A number whose owner was removed keeps everything except the one slot that
    named them, and today both that and a missing record end at the same
    recorded "cannot be completed as dialed". The main line IS the office's
    routing configuration, so the office is the right place to land instead.
    Nothing configured anywhere leaves the call exactly as it is today."""
    hours, options = c13_office_options(db_name, company_uuid, site_uuid)
    if options:
        log("info", "unowned-number fallback", did=dest, resolved="office:%s" % (site_uuid or ""))
        return "office", (site_uuid or ""), hours, options
    fallback_site = c13_default_site(company_uuid)
    if fallback_site and fallback_site != site_uuid:
        hours, options = c13_office_options(db_name, company_uuid, fallback_site)
        if options:
            log("info", "unowned-number fallback", did=dest,
                resolved="default-office:%s" % fallback_site)
            return "office", fallback_site, hours, options
    log("info", "unowned-number fallback", did=dest, resolved="none")
    return "office", (site_uuid or ""), {}, None


def c13_object_for(db_name, company_uuid, route_type, route_value, site_uuid, extension,
                   dest=""):
    """Which object owns this call, and what it has saved.

    Returns (object_type, object_id, hours, options). options is None whenever
    the object has no routing_options, and the caller then leaves the call
    exactly as it is."""
    if route_type == "DEPARTMENT":
        hours, options = c13_group_options(db_name, route_value)
        return "department", route_value, hours, options
    if route_type == "QUEUE":
        hours, options = c13_queue_options(route_value)
        return "contact_centre", route_value, hours, options
    if not str(route_type or "").strip():
        return c13_unowned_office(db_name, company_uuid, site_uuid, dest)
    hours, options = c13_office_options(db_name, company_uuid, site_uuid, extension=extension)
    return "office", (site_uuid or ""), hours, options


def c13_reroute(config, own_extension):
    """Where a configuration sends the caller: (type, value, members, strategy).

    members is non-empty only for the OPERATORS branch. A configuration whose
    first action produces nothing falls to its fallback, and a configuration
    with no fallback at all falls to this object's own mailbox - never to
    silence."""
    if not isinstance(config, dict):
        return None
    fallback = config.get("fallback")
    if config.get("first_action") == "MENU":
        menu = config.get("menu")
        if menu:
            return (menu["type"], menu["value"], [], "")
    else:
        members = [m for m in (config.get("operators") or []) if str(m).strip()]
        if len(members) == 1:
            return ("EXTENSION", members[0], [], "")
        if members:
            return ("OPERATORS", ",".join(members), members,
                    str(config.get("ring_strategy") or "ring_all"))
    if fallback:
        return (fallback["type"], fallback["value"], [], "")
    own = str(own_extension or "").strip()
    return ("VOICEMAIL", own, [], "") if own else None


def build_inbound_dialplan(params, did_row, domain, transfer=False):'''

# --- edit 3: remember the object the number actually points at -------------
OLD_3 = '''    number_hours = number_operational_hours(forward_actions)
    try:
        number_closed = business_hours_state(number_hours) == OPERATIONAL_HOURS_CLOSED'''
NEW_3 = '''    # MCM_C13_ROUTING_OPTIONS: the object the NUMBER points at, before any
    # closed-hours rule below rewrites it. Its own two configurations, if it has
    # them, are judged against that object and not against wherever the legacy
    # rules happened to send the caller.
    c13_route_type, c13_route_value = route_type, route_value
    number_hours = number_operational_hours(forward_actions)
    try:
        number_closed = business_hours_state(number_hours) == OPERATIONAL_HOURS_CLOSED'''

# --- edit 4: the decision, before every terminal branch --------------------
OLD_4 = '''    if route_type == "QUEUE":
        queue_closed_type, queue_closed_value = queue_closed_route(
            route_value,'''

NEW_4 = '''    # MCM_C13_ROUTING_OPTIONS: open and closed are two configurations and the
    # hours pick one. This sits above every terminal branch, so all five route
    # types a number can carry are governed by one rule instead of five copies
    # of it. An object with no routing_options leaves everything below untouched
    # and generates byte-identical XML.
    c13_members, c13_strategy = [], ""
    if not transfer and not campaign_callback_headers:
        try:
            c13_type, c13_id, c13_hours, c13_options = c13_object_for(
                db_name, company_uuid, c13_route_type, c13_route_value,
                did_row.get("site_uuid"),
                c13_route_value if c13_route_type == "EXTENSION" else None,
                dest=dest)
            if c13_options:
                state, reason, config, _fields = resolve_routing(
                    c13_type, c13_id, c13_hours, c13_options,
                    lambda hours: ("closed"
                                   if business_hours_state(hours) == OPERATIONAL_HOURS_CLOSED
                                   else "open"),
                    holiday_of=c13_holiday_today)
                log("info", "routing-config resolved", object="%s:%s" % (c13_type, c13_id),
                    state=state, reason=reason, did=dest, configured=config is not None)
                own_mailbox = (c13_route_value if c13_route_type == "EXTENSION"
                               else str(biz_hours.get("extension") or ""))
                picked = c13_reroute(config, own_mailbox)
                if picked:
                    route_type, route_value, c13_members, c13_strategy = picked
                    log("info", "routing-config destination", object="%s:%s" % (c13_type, c13_id),
                        state=state, to_type=route_type, to_value=route_value, did=dest)
        except Exception as e:
            log("error", "routing configuration could not be judged, routing as today: %s" % e,
                did=dest)
            c13_members, c13_strategy = [], ""

    if route_type == "QUEUE":
        queue_closed_type, queue_closed_value = queue_closed_route(
            route_value,'''

# --- edit 5: the OPERATORS branch ------------------------------------------
OLD_5 = '''    if route_type == "VOICEMAIL":
        target_ext = route_value
        actions = [
            {"application": "set", "data": f"sip_h_X-Domain={domain}"},'''

NEW_5 = '''    if route_type == "OPERATORS":
        # MCM_C13_ROUTING_OPTIONS: ring the people this configuration names.
        # Reuses the group renderer, so the ring strategy, the desk phones and
        # the browser phones behave exactly as they do for a Group.
        operators = c13_members or [m for m in str(route_value or "").split(",") if m]
        if not operators:
            log("warn", "routing configuration named no operators, using voicemail", did=dest)
            route_type, route_value = "VOICEMAIL", str(did_row.get("owner_uuid") or dest)
        else:
            target = department_bridge_target(operators, domain, c13_strategy or "ring_all",
                                              company_uuid, group_key="c13-%s" % dest)
            recording_mode = effective_recording_policy(
                db_name, company_uuid, did_row.get("site_uuid"))
            log("info", "routing to the configured operators", did=dest,
                members=len(operators), strategy=c13_strategy or "ring_all")
            actions = [
                {"application": "set", "data": f"sip_h_X-Domain={domain}"},
                {"application": "set", "data": f"company_uuid={company_uuid}"},
                {"application": "set", "data": f"sip_h_X-Billing-Owner-UUID={company_uuid}"},
                {"application": "set", "data": f"sip_h_X-DID={dest}"},
                {"application": "set", "data": f"group_members={','.join(operators)}"},
                {"application": "set", "data": f"call_timeout={ring_seconds or company_ring_seconds(db_name, company_uuid)}"},
                {"application": "set", "data": "continue_on_fail=true"},
                {"application": "set", "data": "hangup_after_bridge=true"},
            ] + call_audio_actions(db_name, company_uuid, None, did_media=forward_actions.get("media")) + (
                recording_actions(company_uuid, caller_number=params.get("Caller-Caller-ID-Number") or params.get("Caller-ANI")) if should_record(recording_mode, "inbound") else []
            ) + [
                {"application": "bridge", "data": target},
            ] + (after_ring or [
                # Never silence: the first operator's mailbox takes the message.
                {"application": "set", "data": f"accountcode={company_uuid}"},
                {"application": "set", "data": f"vm_target_extension={operators[0]}"},
                {"application": "answer", "data": ""},
                {"application": "lua", "data": FS_SCRIPTS + "save-voicemail.lua"},
            ])
            return build_internal_xml("public", f"operators-{dest}", channel_guard + actions)

    if route_type == "VOICEMAIL":
        target_ext = route_value
        actions = [
            {"application": "set", "data": f"sip_h_X-Domain={domain}"},'''

# --- edit 6: a number whose whole routing record is gone -------------------
OLD_6 = '''    if not forward_actions:
        log("warn", "no forward_call_actions for DID", did=dest)
        return NOT_FOUND_TPL'''

NEW_6 = '''    if not forward_actions:
        log("warn", "no forward_call_actions for DID", did=dest)
        # MCM_C13_ROUTING_OPTIONS: a number whose record is missing entirely
        # returned here, before anything else was considered, and the caller
        # heard "cannot be completed as dialed". Give the office that owns the
        # number its chance first. An office with nothing configured returns the
        # same NOT_FOUND it always did, byte for byte.
        _c13_own, _c13_id, _c13_hrs, _c13_opts = c13_unowned_office(
            did_row.get("db_name", ""), did_row.get("company_uuid", ""),
            did_row.get("site_uuid"), dest)
        if not _c13_opts:
            return NOT_FOUND_TPL
        forward_actions = {"call_handling": {"business_hours": {"type": "", "value": ""}}}'''

EDITS = [(OLD_1, NEW_1), (OLD_2, NEW_2), (OLD_3, NEW_3), (OLD_4, NEW_4), (OLD_5, NEW_5),
         (OLD_6, NEW_6)]


def md5_of(path):
    with io.open(path, "rb") as fh:
        return hashlib.md5(fh.read()).hexdigest()


def newest_backup(target):
    folder = os.path.dirname(os.path.abspath(target)) or "."
    base = os.path.basename(target) + "." + BACKUP_TAG + "-"
    names = sorted(n for n in os.listdir(folder) if n.startswith(base))
    return os.path.join(folder, names[-1]) if names else None


def module_source():
    here = os.path.dirname(os.path.abspath(__file__))
    path = os.path.join(here, MODULE_NAME)
    if not os.path.isfile(path):
        raise SystemExit("ABORT: %s is missing from this package" % MODULE_NAME)
    return path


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
    py_compile.compile(target, doraise=True)
    installed = os.path.join(os.path.dirname(os.path.abspath(target)), MODULE_NAME)
    stamp_marker = installed + "." + BACKUP_TAG + ".installed"
    if os.path.isfile(stamp_marker):
        for path in (installed, stamp_marker):
            if os.path.isfile(path):
                os.remove(path)
        print("removed the %s this patcher installed" % MODULE_NAME)
    else:
        print("left %s in place: this patcher did not install it" % MODULE_NAME)
    print("rolled back from %s" % backup)
    print("  md5 before %s -> after %s (backup %s)" % (before, after, md5_of(backup)))
    print("  marker absent, py_compile ok")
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

    if "def build_inbound_dialplan(" not in src or "OPERATIONAL_HOURS_UNKNOWN" not in src:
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

    source = module_source()
    candidate = target + ".candidate-c13.py"
    with io.open(candidate, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(candidate, doraise=True)
        py_compile.compile(source, doraise=True)
    finally:
        os.remove(candidate)

    if not apply_it:
        print("CHECK OK (nothing written). 6 anchors matched, both files compile.")
        print("  target md5 %s" % md5_of(target))
        print("  would also install %s beside it" % MODULE_NAME)
        print("  run again with --apply to write it.")
        return

    folder = os.path.dirname(os.path.abspath(target))
    installed = os.path.join(folder, MODULE_NAME)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.%s-%s" % (target, BACKUP_TAG, stamp)
    shutil.copy2(target, backup)
    if not os.path.isfile(installed):
        shutil.copy2(source, installed)
        with io.open(installed + "." + BACKUP_TAG + ".installed", "w", encoding="utf-8") as fh:
            fh.write(stamp + "\n")
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\n%s" % exc)
    print("APPLIED. backup: %s (md5 %s)" % (backup, md5_of(backup)))
    print("  new md5 %s" % md5_of(target))
    print("  module: %s" % installed)
    print("restart fs-xml-api, then place the calls in the README.")


if __name__ == "__main__":
    main()
