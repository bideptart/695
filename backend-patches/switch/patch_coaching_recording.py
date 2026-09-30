#!/usr/bin/env python3
"""Coaching teams: a trainee's own calls are recorded when their team says so.

Target: /opt/fs-xml-api-1.2.5/dialplan_service.py

A coaching team (tenant table `coaching_teams`, made by tenant-api on first use)
carries `record_calls` off|all|inbound|outbound and `trainees` [{user_uuid,
extension, name}]. This adds `coaching_recording_mode(db_name, extension)` and
ORs it into the two places a person's own call decides on recording:
  * outbound, in build_user_dialplan (the caller's extension), and
  * inbound straight to a person, the EXTENSION branch of build_inbound_dialplan
    (the target's extension).
Group, queue and menu paths are untouched: the company policy alone decides
there, as today. The company policy is never weakened - the team rule can only
ADD recording. Missing table, no team, unreadable JSON, any error -> "off".
Cached per (db, extension) for CALLING_RULES_CACHE_SECONDS like the other rules.

    python3 patch_coaching_recording.py --check [DIALPLAN_PATH]
    python3 patch_coaching_recording.py [DIALPLAN_PATH]
"""
import py_compile, shutil, sys, time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
MARK = "def coaching_recording_mode("

HELPER_ANCHOR = "def should_record(mode, direction):\n"
HELPER_NEW = '''_coaching_cache = {}
_coaching_cache_time = {}


def coaching_recording_mode(db_name, extension):
    """What this person's coaching team says about recording their own calls:
    "off" (no team, team says off, table missing, anything unreadable),
    "all", "inbound" or "outbound". The strongest rule across their teams wins
    (all > a direction). Never raises."""
    ext = str(extension or "").strip()
    if not db_name or not ext:
        return "off"
    key = "%s:%s" % (db_name, ext)
    now = time.time()
    if key in _coaching_cache and (now - _coaching_cache_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        return _coaching_cache[key]
    mode = "off"
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("SELECT record_calls, trainees FROM `%s`.coaching_teams "
                        "WHERE record_calls <> 'off'" % db_name)
            rows = cur.fetchall() or []
        found = set()
        for row in rows:
            trainees = row.get("trainees")
            if isinstance(trainees, str):
                try:
                    trainees = json.loads(trainees)
                except Exception:
                    trainees = []
            if not isinstance(trainees, list):
                continue
            if any(isinstance(t, dict) and str(t.get("extension") or "").strip() == ext for t in trainees):
                found.add(str(row.get("record_calls") or "off").strip().lower())
        if "all" in found or ("inbound" in found and "outbound" in found):
            mode = "all"
        elif "inbound" in found:
            mode = "inbound"
        elif "outbound" in found:
            mode = "outbound"
    except Exception as e:
        # No table yet (tenant never made a team) is the common case; log at
        # debug so a healthy switch does not fill its log with it.
        log("debug", "coaching recording rule not read, using the company policy: %s" % str(e)[:120],
            db=db_name, extension=ext)
        mode = "off"
    _coaching_cache[key] = mode
    _coaching_cache_time[key] = now
    return mode


''' + HELPER_ANCHOR

OUT_ANCHOR = '''    ] + (recording_actions(company_uuid, "outbound")
         if should_record(outbound_recording_mode, "outbound") else []) + (ondemand_actions(company_uuid, "self") if company_on_demand_enabled(domain_to_dbname(domain)) else []) + [
'''
OUT_NEW = '''    ] + (recording_actions(company_uuid, "outbound")
         if (should_record(outbound_recording_mode, "outbound")
             or should_record(coaching_recording_mode(domain_to_dbname(domain), caller_ext), "outbound")) else []) + (ondemand_actions(company_uuid, "self") if company_on_demand_enabled(domain_to_dbname(domain)) else []) + [
'''

IN_ANCHOR = '''        ] + call_audio_actions(db_name, company_uuid, target_ext) + (recording_actions(company_uuid) if should_record(recording_mode, "inbound") else []) + (ondemand_actions(company_uuid, "peer") if company_on_demand_enabled(db_name) else []) + [
'''
IN_NEW = '''        ] + call_audio_actions(db_name, company_uuid, target_ext) + (recording_actions(company_uuid) if (should_record(recording_mode, "inbound") or should_record(coaching_recording_mode(db_name, target_ext), "inbound")) else []) + (ondemand_actions(company_uuid, "peer") if company_on_demand_enabled(db_name) else []) + [
'''

EDITS = (("helper before should_record", HELPER_ANCHOR, HELPER_NEW),
         ("outbound recording decision", OUT_ANCHOR, OUT_NEW),
         ("inbound EXTENSION recording decision", IN_ANCHOR, IN_NEW))


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    target = args[0] if args else DEFAULT_TARGET
    src = open(target, encoding="utf-8").read()
    if MARK in src:
        print("already applied:", target); return 0
    for name, anchor, _ in EDITS:
        n = src.count(anchor)
        if n != 1:
            raise SystemExit("ABORT: anchor '%s' found %d times (need exactly 1)" % (name, n))
        print("  [ ok ] %s" % name)
    out = src
    for _, anchor, new in EDITS:
        out = out.replace(anchor, new, 1)
    if check_only:
        print("CHECK OK: %d edits would apply, %+d bytes" % (len(EDITS), len(out) - len(src))); return 0
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-coaching-%s" % (target, stamp)
    shutil.copy2(target, backup)
    open(target, "w", encoding="utf-8").write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\n%s" % exc)
    print("applied; backup at", backup); return 0


if __name__ == "__main__":
    sys.exit(main())
