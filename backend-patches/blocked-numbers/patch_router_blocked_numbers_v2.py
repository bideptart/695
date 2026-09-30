#!/usr/bin/env python3
"""Shared-line blocks on the switch: a block a supervisor or group admin set
for the lines they run applies only when one of those lines is dialled.

Applies on top of patch_router_blocked_numbers.py (refuses to run without it).
    python3 patch_router_blocked_numbers_v2.py --check [PATH]
    python3 patch_router_blocked_numbers_v2.py [PATH]
"""
import os, py_compile, shutil, sys, time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
V1 = "# --- blocked-numbers patch (Directory > Blocked) ---"
MARKER = "# shared-line blocks: keyed on the dialled number"

EDITS = [
    ('''            {"_id": 1, "kind": 1, "digits": 1, "tail": 1, "scope": 1, "treatment": 1,
             "line": 1, "user_uuid": 1, "number": 1},''',
     '''            {"_id": 1, "kind": 1, "digits": 1, "tail": 1, "scope": 1, "treatment": 1,
             "line": 1, "user_uuid": 1, "did_digits": 1, "number": 1},'''),
    ('''def block_entry_matches(entry, caller, did_user_uuid=None):
    """Whether one block-list entry stops this caller ringing this number."""
    scope = str(entry.get("scope") or "both")
    if scope not in ("calls", "both"):
        return False
    if str(entry.get("line") or "company") == "personal":
        if not did_user_uuid or str(entry.get("user_uuid") or "") != str(did_user_uuid):
            return False
''',
     '''def block_entry_matches(entry, caller, did_user_uuid=None, dest=None):
    """Whether one block-list entry stops this caller ringing this number."""
    scope = str(entry.get("scope") or "both")
    if scope not in ("calls", "both"):
        return False
    line = str(entry.get("line") or "company")
    if line == "personal":
        if not did_user_uuid or str(entry.get("user_uuid") or "") != str(did_user_uuid):
            return False
    ''' + MARKER + '''
    if line == "shared":
        dest_forms = set(_number_variants(dest)) if dest else set()
        lines = set(str(x) for x in (entry.get("did_digits") or []))
        if not dest_forms or not (dest_forms & lines):
            return False
'''),
    ('''def blocked_caller_rule(db_name, company_uuid, caller, did_user_uuid=None):''',
     '''def blocked_caller_rule(db_name, company_uuid, caller, did_user_uuid=None, dest=None):'''),
    ('''    key = (db_name, company_uuid, str(caller or "").strip().lower(), str(did_user_uuid or ""))''',
     '''    key = (db_name, company_uuid, str(caller or "").strip().lower(), str(did_user_uuid or ""), _caller_digits(dest))'''),
    ('''            if block_entry_matches(entry, caller, did_user_uuid):''',
     '''            if block_entry_matches(entry, caller, did_user_uuid, dest):'''),
    ('''        block_rule = blocked_caller_rule(db_name, company_uuid, caller_number, did_row.get("user_uuid"))''',
     '''        block_rule = blocked_caller_rule(db_name, company_uuid, caller_number, did_row.get("user_uuid"), dest)'''),
]


def patch_text(src):
    if V1 not in src:
        raise SystemExit("v1 patch not present")
    if MARKER in src:
        raise SystemExit("already applied")
    for old, new in EDITS:
        n = src.count(old)
        if n != 1:
            raise SystemExit("anchor found %d times: %r" % (n, old[:60]))
        src = src.replace(old, new)
    return src


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    target = args[0] if args else DEFAULT_TARGET
    src = open(target).read()
    out = patch_text(src)
    if "--check" in sys.argv:
        print("ok: would patch", target); return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-blocked-shared-%s" % (target, stamp)
    shutil.copy2(target, backup)
    open(target + ".tmp", "w").write(out)
    py_compile.compile(target + ".tmp", doraise=True)
    os.replace(target + ".tmp", target)
    print("patched %s (backup %s)" % (target, backup))


if __name__ == "__main__":
    main()
